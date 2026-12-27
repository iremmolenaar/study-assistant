import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import pdf from "pdf-parse";
import { createSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILE_SIZE = 20 * 1024 * 1024;

export async function POST(request: Request) {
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
    let parsed: Awaited<ReturnType<typeof pdf>>;
    try {
      parsed = await pdf(bytes);
    } catch {
      return NextResponse.json({ error: "PDF okunamadı. Dosyanın bozuk veya parola korumalı olmadığını kontrol edin." }, { status: 422 });
    }

    const text = parsed.text.trim();
    if (!text) {
      return NextResponse.json({ error: "PDF içinde çıkarılabilir metin bulunamadı. Taranmış PDF’ler için OCR gerekir." }, { status: 422 });
    }

    const bucket = process.env.SUPABASE_STORAGE_BUCKET || "pdf-uploads";
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "document.pdf";
    const storagePath = `${randomUUID()}-${safeName}`;
    const supabase = createSupabaseAdmin();
    const { error: uploadError } = await supabase.storage.from(bucket).upload(storagePath, bytes, {
      contentType: "application/pdf",
      upsert: false,
    });

    if (uploadError) {
      console.error("Supabase Storage upload failed:", {
        message: uploadError.message,
        status: uploadError.status,
      });
      return NextResponse.json({ error: "Dosya Supabase Storage’a kaydedilemedi. Bucket ve anahtar ayarlarını kontrol edin." }, { status: 502 });
    }

    return NextResponse.json({ fileName: file.name, storagePath, pageCount: parsed.numpages, text });
  } catch (error) {
    console.error("PDF upload failed:", error);
    return NextResponse.json({ error: "İşlem tamamlanamadı. Supabase ayarlarınızı kontrol edip yeniden deneyin." }, { status: 500 });
  }
}
