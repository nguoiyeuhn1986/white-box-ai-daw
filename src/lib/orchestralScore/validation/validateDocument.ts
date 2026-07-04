import type { OrchestralScoreDocument } from "@/types/orchestralScore";

export type DocumentValidationResult =
  | { valid: true }
  | { valid: false; errors: string[] };

export function validateOrchestralDocumentStructure(
  document: OrchestralScoreDocument
): DocumentValidationResult {
  const errors: string[] = [];

  if (document.schemaVersion !== 1) {
    errors.push(`Unsupported schemaVersion: ${document.schemaVersion}`);
  }

  if (!document.id) errors.push("Missing project id");
  if (!document.timeline?.measures?.length) {
    errors.push("Timeline must contain at least one measure");
  }

  const orders = document.timeline.measures.map((m) => m.order);
  if (new Set(orders).size !== orders.length) {
    errors.push("Duplicate measure orders in timeline");
  }

  for (const staff of document.staves) {
    if (!document.instruments.some((i) => i.id === staff.instrumentId)) {
      errors.push(`Staff ${staff.id} references missing instrument`);
    }
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

export function validateOrchestralDocument(
  document: OrchestralScoreDocument
): DocumentValidationResult {
  const structural = validateOrchestralDocumentStructure(document);
  if (!structural.valid) {
    return structural;
  }

  if (document.layoutSettings.useOrchestralScoreRenderer !== false) {
    return {
      valid: false,
      errors: ["Phase 1 persistence requires useOrchestralScoreRenderer=false"],
    };
  }

  return { valid: true };
}
