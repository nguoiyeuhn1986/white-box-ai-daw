/**
 * Phase 2F.6B — Instrument eligibility for explicit pedal notation.
 * Capability comes from InstrumentDefinition.supportsPedalNotation.
 * Legacy documents without the field treat piano templateKey/id as eligible.
 */

import type {
  InstrumentDefinition,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";

export function instrumentSupportsPedalNotation(
  instrument: Pick<
    InstrumentDefinition,
    "id" | "templateKey" | "supportsPedalNotation"
  > | null | undefined
): boolean {
  if (!instrument) return false;
  if (instrument.supportsPedalNotation === true) return true;
  if (instrument.supportsPedalNotation === false) return false;
  // Pre-2F.6B documents: piano is the only legacy pedal-capable instrument.
  return (
    instrument.templateKey === "piano" || String(instrument.id) === "piano"
  );
}

export function documentInstrumentSupportsPedalNotation(
  document:
    | Pick<OrchestralScoreDocument, "instruments">
    | null
    | undefined,
  instrumentId: string
): boolean {
  const key = String(instrumentId);
  const instrument = document?.instruments.find(
    (entry) =>
      String(entry.id) === key ||
      entry.templateKey === key ||
      entry.legacyTrackId === key
  );
  return instrumentSupportsPedalNotation(instrument);
}

/** Resolve legacy template/track keys to the document's InstrumentId. */
export function resolveDocumentPedalInstrumentId(
  document:
    | Pick<OrchestralScoreDocument, "instruments">
    | null
    | undefined,
  instrumentId: string
): string | null {
  const key = String(instrumentId);
  if (!key) return null;
  const instrument = document?.instruments.find(
    (entry) =>
      String(entry.id) === key ||
      entry.templateKey === key ||
      entry.legacyTrackId === key
  );
  return instrument ? String(instrument.id) : key;
}
