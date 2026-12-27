"use client";

import { ChangeEvent, FormEvent, useState } from "react";

type UploadResult = {
  documentId: string;
  fileName: string;
  storagePath: string;
  pageCount: number;
  chunkCount: number;
  contentSha256: string;
  text: string;
  alreadyProcessed: boolean;
};

type AnswerResult = {
  answer: string;
  sourcePages: number[];
};

const MAX_QUESTION_LENGTH = 1_000;

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AnswerResult | null>(null);
  const [askError, setAskError] = useState("");
  const [asking, setAsking] = useState(false);

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null);
    setResult(null);
    setError("");
    setQuestion("");
    setAnswer(null);
    setAskError("");
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError("");
    setResult(null);
    setAnswer(null);
    setAskError("");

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

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!result || !question.trim()) return;
    setAsking(true);
    setAskError("");
    setAnswer(null);

    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId: result.documentId, question: question.trim() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Cevap hazırlanamadı.");
      setAnswer(payload as AnswerResult);
    } catch (cause) {
      setAskError(cause instanceof Error ? cause.message : "Bir hata oluştu.");
    } finally {
      setAsking(false);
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
          <section className="qa-section" aria-label="PDF hakkında soru sor">
            <p className="eyebrow">PDF’YE SOR</p>
            <form className="qa-form" onSubmit={ask}>
              <label htmlFor="pdf-question">Sorunuz</label>
              <textarea
                id="pdf-question"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                maxLength={MAX_QUESTION_LENGTH}
                placeholder="Bu notlarda hangi konular açıklanıyor?"
                rows={3}
              />
              <div className="qa-form-footer">
                <span className="meta">{question.length}/{MAX_QUESTION_LENGTH}</span>
                <button type="submit" disabled={!question.trim() || asking}>
                  {asking ? "Notlar aranıyor…" : "Soruyu yanıtla"}
                </button>
              </div>
            </form>
            {askError && <p className="message error" role="alert">{askError}</p>}
            {answer && <div className="qa-answer" aria-live="polite">
              <p className="eyebrow">CEVAP</p>
              <p>{answer.answer}</p>
              {answer.sourcePages.length > 0 && (
                <p className="meta">Kaynak sayfalar: {answer.sourcePages.join(", ")}</p>
              )}
            </div>}
          </section>
        </section>}
      </section>
      <footer className="page-footer"><span>PDF METİN ÇIKARMA</span><span>İLK SÜRÜM · OCR YOK</span></footer>
    </main>
  );
}
