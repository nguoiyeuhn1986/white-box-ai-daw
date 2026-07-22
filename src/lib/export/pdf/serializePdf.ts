/**
 * Phase 7.4 — Deterministic vector PDF serialization backend.
 */

import type { ExportSerializedArtifact } from "@/lib/export/types";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
} from "@/lib/export/diagnostics";
import type { PdfEngravingProjection, PdfRenderContext, PdfVectorBackend, VectorDrawingCommand } from "./types";

const PDF_MIME_TYPE = "application/pdf";
const PDF_FILE_EXTENSION = ".pdf";

function escapePdfText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\x7E]/g, (ch) => {
      const code = ch.codePointAt(0) ?? 63;
      return code <= 0xff ? `\\${code.toString(8).padStart(3, "0")}` : "?";
    });
}

function hexToPdfRgb(hex: string): string {
  const normalized = hex.replace("#", "");
  if (normalized.length !== 6) return "0 0 0";
  const r = parseInt(normalized.slice(0, 2), 16) / 255;
  const g = parseInt(normalized.slice(2, 4), 16) / 255;
  const b = parseInt(normalized.slice(4, 6), 16) / 255;
  return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
}

function commandToPdfOperators(
  command: VectorDrawingCommand,
  pageHeight: number
): string[] {
  const flipY = (y: number) => pageHeight - y;
  switch (command.kind) {
    case "line":
      return [
        `${command.x1.toFixed(2)} ${flipY(command.y1).toFixed(2)} m`,
        `${command.x2.toFixed(2)} ${flipY(command.y2).toFixed(2)} l`,
        `${command.strokeWidth.toFixed(2)} w`,
        `${hexToPdfRgb(command.strokeColor)} RG`,
        "S",
      ];
    case "rectangle": {
      const y = flipY(command.y + command.height);
      const ops = [
        `${command.x.toFixed(2)} ${y.toFixed(2)} ${command.width.toFixed(2)} ${command.height.toFixed(2)} re`,
      ];
      if (command.fillColor) {
        ops.push(`${hexToPdfRgb(command.fillColor)} rg`, "f");
      } else {
        ops.push(`${hexToPdfRgb(command.strokeColor ?? "#000000")} RG`, `${(command.strokeWidth ?? 1).toFixed(2)} w`, "S");
      }
      return ops;
    }
    case "curve":
      return [
        `${command.x1.toFixed(2)} ${flipY(command.y1).toFixed(2)} m`,
        `${command.cx1.toFixed(2)} ${flipY(command.cy1).toFixed(2)} ${command.cx2.toFixed(2)} ${flipY(command.cy2).toFixed(2)} ${command.x2.toFixed(2)} ${flipY(command.y2).toFixed(2)} c`,
        `${command.strokeWidth.toFixed(2)} w`,
        `${hexToPdfRgb(command.strokeColor)} RG`,
        "S",
      ];
    case "path": {
      const stroke = `${hexToPdfRgb(command.strokeColor ?? "#000000")} RG ${(command.strokeWidth ?? 1).toFixed(2)} w S`;
      const fill = command.fillColor ? `${hexToPdfRgb(command.fillColor)} rg f` : stroke;
      return [command.d, fill];
    }
    case "text": {
      const alignOffset =
        command.textAlign === "center" ? -command.text.length * command.fontSize * 0.25 : 0;
      return [
        "BT",
        `/F1 ${command.fontSize.toFixed(2)} Tf`,
        `${(command.x + alignOffset).toFixed(2)} ${flipY(command.y).toFixed(2)} Td`,
        `(${escapePdfText(command.text)}) Tj`,
        "ET",
      ];
    }
    case "glyph":
      return [
        "BT",
        `/F1 ${command.fontSize.toFixed(2)} Tf`,
        `${command.x.toFixed(2)} ${flipY(command.y).toFixed(2)} Td`,
        `(${escapePdfText(command.glyphId)}) Tj`,
        "ET",
      ];
    case "clippingRegion":
      return [
        `${command.x.toFixed(2)} ${flipY(command.y + command.height).toFixed(2)} ${command.width.toFixed(2)} ${command.height.toFixed(2)} re W n`,
        ...command.commands.flatMap((nested) => commandToPdfOperators(nested, pageHeight)),
      ];
    case "transform":
      return [
        `${command.a} ${command.b} ${command.c} ${command.d} ${command.e} ${command.f} cm`,
        ...command.commands.flatMap((nested) => commandToPdfOperators(nested, pageHeight)),
      ];
    default:
      return [];
  }
}

function buildPageContentStream(page: PdfEngravingProjection["pages"][number]): string {
  const ops = page.drawingCommands.flatMap((command) =>
    commandToPdfOperators(command, page.heightPoints)
  );
  return ops.join("\n");
}

function pdfObject(id: number, body: string): string {
  return `${id} 0 obj\n${body}\nendobj\n`;
}

export function serializePdfBytes(
  projection: PdfEngravingProjection,
  context: PdfRenderContext
): Uint8Array {
  if (projection.pages.length === 0) {
    throw new Error(EXPORT_DIAGNOSTIC_CODES.PDF_SERIALIZATION_FAILED);
  }

  const objects: string[] = [];
  let objectId = 1;
  const catalogId = objectId++;
  const pagesId = objectId++;
  const fontId = objectId++;
  const infoId = objectId++;

  const pageObjectIds: number[] = [];
  const contentObjectIds: number[] = [];

  for (const page of projection.pages) {
    const pageId = objectId++;
    const contentId = objectId++;
    pageObjectIds.push(pageId);
    contentObjectIds.push(contentId);
    const stream = buildPageContentStream(page);
    objects.push(
      pdfObject(
        contentId,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
      )
    );
    objects.push(
      pdfObject(
        pageId,
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${page.widthPoints.toFixed(2)} ${page.heightPoints.toFixed(2)}] /CropBox [0 0 ${page.widthPoints.toFixed(2)} ${page.heightPoints.toFixed(2)}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`
      )
    );
  }

  objects.unshift(
    pdfObject(
      pagesId,
      `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjectIds.length} >>`
    )
  );
  objects.unshift(
    pdfObject(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`)
  );
  objects.push(
    pdfObject(fontId, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`)
  );
  const infoFields = [
    `/Title (${escapePdfText(projection.metadata.title)})`,
    projection.metadata.composer
      ? `/Author (${escapePdfText(projection.metadata.composer)})`
      : undefined,
    projection.metadata.subtitle
      ? `/Subject (${escapePdfText(projection.metadata.subtitle)})`
      : undefined,
    projection.metadata.copyright
      ? `/Keywords (${escapePdfText(projection.metadata.copyright)})`
      : undefined,
    `/Creator (white-box-ai-daw pdf-export)`,
    `/Producer (Phase 7.4 vector backend)`,
    `/CreationDate (D:${escapePdfText(context.deterministicDate ?? "20260101000000")})`,
  ].filter(Boolean);
  objects.push(
    pdfObject(infoId, `<< ${infoFields.join(" ")} >>`)
  );

  const body = `%PDF-1.4\n${objects.join("\n")}`;
  const xrefOffset = body.length;
  const xrefEntries = ["xref", `0 ${objectId + 1}`, "0000000000 65535 f "];
  let cursor = "%PDF-1.4\n".length;
  for (const obj of objects) {
    xrefEntries.push(`${String(cursor).padStart(10, "0")} 00000 n `);
    cursor += obj.length;
  }
  const trailer = `trailer\n<< /Size ${objectId + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new TextEncoder().encode(body + xrefEntries.join("\n") + "\n" + trailer);
}

export const defaultPdfVectorBackend: PdfVectorBackend = {
  async render(projection, context) {
    try {
      const bytes = serializePdfBytes(projection, context);
      return Object.freeze({
        format: "pdf",
        mimeType: PDF_MIME_TYPE,
        bytes,
        filenameHint: `${projection.metadata.title || "score"}${PDF_FILE_EXTENSION}`,
      });
    } catch (error) {
      throw new Error(
        error instanceof Error ? error.message : EXPORT_DIAGNOSTIC_CODES.PDF_SERIALIZATION_FAILED
      );
    }
  },
};

export async function serializePdf(
  projection: PdfEngravingProjection,
  context: PdfRenderContext
): Promise<ExportSerializedArtifact> {
  return defaultPdfVectorBackend.render(projection, context);
}
