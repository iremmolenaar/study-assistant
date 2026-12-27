import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase";
import { embedQuestion, generateGroundedAnswer } from "@/lib/gemini";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_QUESTION_LENGTH = 1_000;
const MAX_MATCHES = 5;
const NOT_FOUND_ANSWER = "Bu bilgi seçilen PDF notlarında bulunamadı.";

function errorDetails(error: unknown) {
  const value = error as { message?: unknown; status?: unknown; code?: unknown } | null;
  const status = typeof value?.status === "number"
    ? value.status
    : typeof value?.code === "number"
      ? value.code
      : undefined;
  return {
    message: typeof value?.message === "string" ? value.message : "Unknown error",
    status,
  };
}

export async function POST(request: Request) {
  try {
    const payload = await request.json() as { documentId?: unknown; question?: unknown };
    const documentId = typeof payload.documentId === "string" ? payload.documentId : "";
    const question = typeof payload.question === "string" ? payload.question.trim() : "";

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(documentId)) {
      return NextResponse.json({ error: "Seçili PDF geçerli değil. PDF’yi yeniden yükleyin." }, { status: 400 });
    }
    if (!question) {
      return NextResponse.json({ error: "Lütfen bir soru yazın." }, { status: 400 });
    }
    if (question.length > MAX_QUESTION_LENGTH) {
      return NextResponse.json({ error: `Soru en fazla ${MAX_QUESTION_LENGTH} karakter olabilir.` }, { status: 400 });
    }

    const queryEmbedding = await embedQuestion(question);
    const supabase = createSupabaseAdmin();
    const { data: matches, error: matchError } = await supabase.rpc("match_pdf_chunks", {
      p_document_id: documentId,
      p_query_embedding: queryEmbedding,
      p_match_count: MAX_MATCHES,
    });
    if (matchError) {
      console.error("PDF chunk search failed:", errorDetails(matchError));
      return NextResponse.json({ error: "PDF notları aranamadı. Veritabanı migration’ını çalıştırıp yeniden deneyin." }, { status: 502 });
    }

    const matchedRows = (matches ?? []) as Array<{ page_number: number; content: string }>;
    const sources = matchedRows.map((match) => ({
      pageNumber: match.page_number as number,
      content: match.content as string,
    }));
    if (sources.length === 0) {
      return NextResponse.json({ answer: NOT_FOUND_ANSWER, sourcePages: [] });
    }

    const answer = await generateGroundedAnswer(question, sources);
    const sourcePages = [...new Set(sources.map((source) => source.pageNumber))].sort((a, b) => a - b);
    return NextResponse.json({ answer, sourcePages });
  } catch (error) {
    const details = errorDetails(error);
    console.error("PDF question answering failed:", details);
    if (details.status === 429) {
      return NextResponse.json({
        error: "Gemini kullanım sınırına ulaşıldı. Lütfen biraz bekleyip tekrar deneyin.",
      }, { status: 429 });
    }
    return NextResponse.json({ error: "Cevap hazırlanamadı. Lütfen yeniden deneyin." }, { status: 500 });
  }
}
