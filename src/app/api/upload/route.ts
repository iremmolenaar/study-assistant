import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import pdf from "pdf-parse";
import { createSupabaseAdmin } from "@/lib/supabase";
import { chunkPdfPages } from "@/lib/pdf-chunking";
import { EMBEDDING_DIMENSIONS, embedTexts } from "@/lib/gemini";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_PAGES = 25;
const MAX_CHUNKS = 60;

function errorDetails(error: unknown) {
  const value = error as { message?: unknown; status?: unknown; code?: unknown } | null;
  return {
    message: typeof value?.message === "string" ? value.message : "Unknown error",
    status: typeof value?.status === "number" ? value.status : value?.code,
  };
}

export async function POST(request: Request) {
  let supabase: ReturnType<typeof createSupabaseAdmin> | undefined;
  let documentId: string | undefined;
  let ownsProcessing = false;

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Yüklenecek PDF dosyası bulunamadı." }, { status: 400 });
    }
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json({ error: "Lütfen bir PDF dosyası seçin." }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: "Dosya boş olamaz ve 20 MB sınırını aşamaz." }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const pageTexts: string[] = [];
    let parsed: Awaited<ReturnType<typeof pdf>>;
    try {
      parsed = await pdf(bytes, {
        max: MAX_PAGES + 1,
        pagerender: async (pageData: {
          getTextContent: (options: { normalizeWhitespace: boolean; disableCombineTextItems: boolean }) => Promise<{
            items: Array<{ str?: string; transform?: number[] }>;
          }>;
        }) => {
          const textContent = await pageData.getTextContent({
            normalizeWhitespace: false,
            disableCombineTextItems: false,
          });
          let lastY: number | undefined;
          let text = "";
          for (const item of textContent.items) {
            if (typeof item.str !== "string") continue;
            const y = item.transform?.[5];
            text += lastY === y || lastY === undefined ? item.str : `\n${item.str}`;
            lastY = y;
          }
          pageTexts.push(text);
          return text;
        },
      });
    } catch (error) {
      console.error("PDF parse failed:", errorDetails(error));
      return NextResponse.json({ error: "PDF okunamadı. Dosyanın bozuk veya parola korumalı olmadığını kontrol edin." }, { status: 422 });
    }

    if (parsed.numpages > MAX_PAGES) {
      return NextResponse.json({ error: `Bu aşamada en fazla ${MAX_PAGES} sayfalı PDF yükleyebilirsiniz.` }, { status: 413 });
    }

    const text = pageTexts.map((pageText) => pageText.trim()).join("\n\n");
    if (!text.trim()) {
      return NextResponse.json({ error: "PDF içinde çıkarılabilir metin bulunamadı. Taranmış PDF’ler için OCR gerekir." }, { status: 422 });
    }

    const chunks = chunkPdfPages(pageTexts);
    if (chunks.length > MAX_CHUNKS) {
      return NextResponse.json({ error: `Bu PDF ${MAX_CHUNKS} parçadan fazla içeriyor. Bu aşamada daha kısa bir PDF yükleyin.` }, { status: 413 });
    }

    const contentSha256 = createHash("sha256").update(bytes).digest("hex");
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || "pdf-uploads";
    const storagePath = `${contentSha256}.pdf`;
    supabase = createSupabaseAdmin();

    const { data: claimRows, error: claimError } = await supabase.rpc("claim_pdf_document", {
      p_content_sha256: contentSha256,
      p_original_filename: file.name,
      p_storage_path: storagePath,
      p_page_count: parsed.numpages,
      p_raw_text: text,
      p_expected_chunk_count: chunks.length,
    });
    if (claimError) {
      console.error("PDF document claim failed:", errorDetails(claimError));
      return NextResponse.json({ error: "Belge kaydı başlatılamadı. Veritabanı migration’ını çalıştırıp yeniden deneyin." }, { status: 502 });
    }

    const claim = claimRows?.[0] as { document_id: string; status: string; claimed: boolean } | undefined;
    if (!claim) {
      throw new Error("PDF belge claim RPC boş yanıt döndürdü.");
    }
    documentId = claim.document_id;

    if (!claim.claimed && claim.status === "completed") {
      return NextResponse.json({
        documentId: claim.document_id,
        fileName: file.name,
        storagePath,
        pageCount: parsed.numpages,
        chunkCount: chunks.length,
        contentSha256,
        text,
        alreadyProcessed: true,
      });
    }
    if (!claim.claimed) {
      return NextResponse.json({ error: "Bu PDF şu anda işleniyor. Biraz sonra tekrar deneyin." }, { status: 409 });
    }
    ownsProcessing = true;

    const { error: uploadError } = await supabase.storage.from(bucket).upload(storagePath, bytes, {
      contentType: "application/pdf",
      upsert: true,
    });
    if (uploadError) {
      console.error("Supabase Storage upload failed:", errorDetails(uploadError));
      throw new Error("PDF Supabase Storage’a kaydedilemedi.");
    }

    const { data: savedChunks, error: savedChunksError } = await supabase
      .from("pdf_chunks")
      .select("chunk_index, embedding")
      .eq("document_id", documentId);
    if (savedChunksError) {
      console.error("Saved PDF chunks read failed:", errorDetails(savedChunksError));
      throw new Error("Önceki PDF parçaları okunamadı.");
    }
    const completedChunkIndexes = new Set(
      (savedChunks ?? [])
        .filter((row) => row.embedding !== null)
        .map((row) => row.chunk_index as number),
    );

    const missingChunks = chunks.filter((chunk) => !completedChunkIndexes.has(chunk.chunkIndex));
    const embeddingDeadline = Date.now() + 40_000;
    for (let offset = 0; offset < missingChunks.length; offset += 10) {
      const batch = missingChunks.slice(offset, offset + 10);
      const embeddings = await embedTexts(file.name || "none", batch.map((chunk) => chunk.content), embeddingDeadline);
      if (embeddings.length !== batch.length) {
        throw new Error("Gemini embedding yanıtındaki parça sayısı istekle eşleşmiyor.");
      }

      const rows = batch.map((chunk, index) => ({
        document_id: documentId,
        chunk_index: chunk.chunkIndex,
        page_number: chunk.pageNumber,
        content: chunk.content,
        embedding: embeddings[index],
      }));
      const { error: chunksUpsertError } = await supabase.from("pdf_chunks").upsert(rows, {
        onConflict: "document_id,chunk_index",
      });
      if (chunksUpsertError) {
        console.error("PDF chunk save failed:", errorDetails(chunksUpsertError));
        throw new Error("PDF parçaları veritabanına kaydedilemedi.");
      }

      const { error: updatedAtError } = await supabase
        .from("pdf_documents")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", documentId);
      if (updatedAtError) {
        console.error("PDF document timestamp update failed:", errorDetails(updatedAtError));
        throw new Error("PDF işlem zamanı güncellenemedi.");
      }
    }

    const { error: completeError } = await supabase
      .from("pdf_documents")
      .update({ status: "completed", last_error: null, updated_at: new Date().toISOString() })
      .eq("id", documentId);
    if (completeError) {
      console.error("PDF document completion failed:", errorDetails(completeError));
      throw new Error("PDF işleme durumu tamamlandı olarak kaydedilemedi.");
    }
    ownsProcessing = false;

    return NextResponse.json({
      documentId,
      fileName: file.name,
      storagePath,
      pageCount: parsed.numpages,
      chunkCount: chunks.length,
      contentSha256,
      text,
      alreadyProcessed: false,
      embeddingDimensions: EMBEDDING_DIMENSIONS,
    });
  } catch (error) {
    console.error("PDF upload and embedding failed:", errorDetails(error));
    if (supabase && documentId && ownsProcessing) {
      const { error: statusError } = await supabase
        .from("pdf_documents")
        .update({ status: "failed", last_error: "Processing failed; safe to retry.", updated_at: new Date().toISOString() })
        .eq("id", documentId);
      if (statusError) console.error("PDF document failure status update failed:", errorDetails(statusError));
    }
    return NextResponse.json({ error: "İşlem tamamlanamadı. Lütfen yeniden deneyin." }, { status: 500 });
  }
}
