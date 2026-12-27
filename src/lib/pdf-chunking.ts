import "server-only";

export type PdfChunk = {
  chunkIndex: number;
  pageNumber: number;
  content: string;
};

const TARGET_CHARS = 2_200;
const OVERLAP_CHARS = 320;

function findBoundary(text: string, start: number, targetEnd: number) {
  const minimumEnd = start + Math.floor((targetEnd - start) * 0.65);
  const candidates = ["\n\n", "\n", ". ", " "];

  for (const separator of candidates) {
    const boundary = text.lastIndexOf(separator, targetEnd);
    if (boundary >= minimumEnd) return boundary + separator.length;
  }

  return targetEnd;
}

export function chunkPdfPages(pages: string[]): PdfChunk[] {
  const chunks: PdfChunk[] = [];

  pages.forEach((pageText, pageIndex) => {
    const text = pageText.replace(/\s+/g, " ").trim();
    if (!text) return;

    let start = 0;
    while (start < text.length) {
      const targetEnd = Math.min(start + TARGET_CHARS, text.length);
      const end = targetEnd < text.length ? findBoundary(text, start, targetEnd) : targetEnd;
      const content = text.slice(start, end).trim();

      if (content) {
        chunks.push({
          chunkIndex: chunks.length,
          pageNumber: pageIndex + 1,
          content,
        });
      }

      if (end >= text.length) break;
      start = Math.max(start + 1, end - OVERLAP_CHARS);
    }
  });

  return chunks;
}
