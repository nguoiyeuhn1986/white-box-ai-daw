/**
 * Phase 7.4 — Minimal PDF parser for gate validation.
 */

export type ParsedPdfDocument = {
  readonly header: string;
  readonly pageCount: number;
  readonly pageDimensions: readonly { width: number; height: number }[];
  readonly hasFont: boolean;
  readonly title?: string;
  readonly creator?: string;
};

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  return new TextDecoder().decode(bytes.subarray(start, start + length));
}

export function parsePdf(bytes: Uint8Array): ParsedPdfDocument {
  const header = readAscii(bytes, 0, Math.min(8, bytes.length));
  const text = new TextDecoder().decode(bytes);
  const pageMatches = [...text.matchAll(/\/Type\s*\/Page\b/g)];
  const mediaBoxes = [...text.matchAll(/\/MediaBox\s*\[\s*([0-9.\-]+)\s+([0-9.\-]+)\s+([0-9.\-]+)\s+([0-9.\-]+)\s*\]/g)].map(
    (match) => ({
      width: Number(match[3]),
      height: Number(match[4]),
    })
  );
  const titleMatch = text.match(/\/Title\s*\(([^)]*)\)/);
  const creatorMatch = text.match(/\/Creator\s*\(([^)]*)\)/);
  return Object.freeze({
    header,
    pageCount: pageMatches.length,
    pageDimensions: Object.freeze(mediaBoxes),
    hasFont: /\/Type\s*\/Font/.test(text),
    title: titleMatch?.[1],
    creator: creatorMatch?.[1],
  });
}

export function isValidPdf(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  const parsed = parsePdf(bytes);
  return parsed.header.startsWith("%PDF-") && parsed.pageCount > 0;
}
