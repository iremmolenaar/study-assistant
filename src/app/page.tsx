"use client";

import { ChangeEvent, FormEvent, useState } from "react";

type UploadResult = {
  fileName: string;
  storagePath: string;
  pageCount: number;
  chunkCount: number;
  contentSha256: string;
  text: string;
  alreadyProcessed: boolean;
};

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null);
    setResult(null);
    setError("");
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError("");
    setResult(null);

    try {
      const data = new FormData();
      data.append("file", file);
      const response = await fetch("/api/upload", { method: "POST", body: data });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Yükleme başarısız oldu.");
      setResult(payload as UploadResult);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Bir hata oluştu.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="topbar"><span className="brand-mark">P</span><span>PDF Metin</span><span className="topbar-note">YÜKLE · ÇIKAR</span></header>
      <section className="intro">
        <p className="eyebrow">PDF ARAÇLARI / 01</p>
        <h1>Belgenizi ekleyin.<br /><em>Metnini alın.</em></h1>
        <p className="lede">PDF dosyanızı yükleyin, metnini sayfalara göre parçalayıp embedding’lerini hazırlayın.</p>
      </section>

      <section className="workspace" aria-label="PDF yükleme ve metin çıkarma">
        <form className="upload-card" onSubmit={upload}>
          <label className="dropzone" htmlFor="pdf-file">
            <span className="file-icon" aria-hidden="true">↑</span>
            <span className="drop-title">{file ? file.name : "PDF dosyanızı seçin"}</span>
            <span className="drop-hint">Tıklayarak göz atın · en fazla 20 MB</span>
            <input id="pdf-file" type="file" accept="application/pdf,.pdf" onChange={selectFile} />
          </label>
          <div className="upload-footer">
            <span className="privacy"><span className="status-dot" /> Supabase Storage’a kaydedilir</span>
            <button type="submit" disabled={!file || busy}>{busy ? "PDF işleniyor…" : "Yükle ve işle"}<span aria-hidden="true">↗</span></button>
          </div>
          {error && <p className="message error" role="alert">{error}</p>}
        </form>

        {result && <section className="result-card" aria-live="polite">
          <div className="result-heading"><div><p className="eyebrow">{result.alreadyProcessed ? "PDF ÖNCEDEN İŞLENMİŞ" : "METİN VE EMBEDDINGLER HAZIR"}</p><h2>{result.fileName}</h2><p className="meta">{result.pageCount} sayfa <span>·</span> {result.chunkCount} parça <span>·</span> Storage yolu: {result.storagePath}</p></div>
            <button className="copy-button" type="button" onClick={() => navigator.clipboard.writeText(result.text)}>Metni kopyala</button></div>
          <pre className="extracted-text">{result.text}</pre>
        </section>}
      </section>
      <footer className="page-footer"><span>PDF METİN ÇIKARMA</span><span>İLK SÜRÜM · OCR YOK</span></footer>
    </main>
  );
}
