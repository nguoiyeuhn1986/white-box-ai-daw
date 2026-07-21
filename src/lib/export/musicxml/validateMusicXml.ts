/**
 * Phase 7.2 — MusicXML output validation (well-formed; schema when unavailable).
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";

export function isWellFormedXml(xml: string): boolean {
  if (!xml.startsWith("<?xml")) return false;
  const tokens = xml.match(/<\/?[^>!?][^>]*>/g) ?? [];
  const stack: string[] = [];
  for (const token of tokens) {
    if (token.startsWith("</")) {
      const name = token.slice(2, -1).trim();
      if (stack.pop() !== name) return false;
      continue;
    }
    if (token.endsWith("/>")) continue;
    const raw = token.slice(1, -1).trim();
    const name = raw.split(/\s/)[0] ?? "";
    if (!name) return false;
    stack.push(name);
  }
  return stack.length === 0;
}

export function validateMusicXmlOutput(xml: string): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  if (!isWellFormedXml(xml)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MUSICXML_SERIALIZATION_FAILED,
        "error",
        "Generated MusicXML is not well-formed",
        []
      )
    );
    return diagnostics;
  }

  diagnostics.push(
    exportDiagnostic(
      EXPORT_DIAGNOSTIC_CODES.MUSICXML_SCHEMA_VALIDATION_FAILED,
      "info",
      "Local MusicXML schema unavailable; skipped network schema validation",
      []
    )
  );
  return diagnostics;
}

export function validateMusicXmlSchema(xml: string): readonly ExportDiagnostic[] {
  void xml;
  return [
    exportDiagnostic(
      EXPORT_DIAGNOSTIC_CODES.MUSICXML_SCHEMA_VALIDATION_FAILED,
      "info",
      "Local MusicXML schema unavailable; skipped network schema validation",
      []
    ),
  ];
}
