import type { InstrumentDefinition, Transposition } from "@/types/orchestralScore";

export const DEFAULT_UNISON_TRANSPOSITION: Transposition = {
  direction: "writtenToConcert",
  chromaticSemitones: 0,
  diatonicSteps: 0,
  keySignatureFifthsOffset: 0,
  displayName: "Concert Pitch",
};

export type InstrumentTranspositionSource = "explicit" | "defaultConcert";

export function resolveInstrumentTranspositionSource(
  instrument: InstrumentDefinition
): InstrumentTranspositionSource {
  return instrument.transposition === undefined ? "defaultConcert" : "explicit";
}

export function isValidTranspositionMetadata(
  transposition: Transposition
): boolean {
  if (transposition.direction !== "writtenToConcert") {
    return false;
  }
  if (!Number.isFinite(transposition.chromaticSemitones)) {
    return false;
  }
  if (!Number.isFinite(transposition.diatonicSteps)) {
    return false;
  }
  if (!Number.isFinite(transposition.keySignatureFifthsOffset)) {
    return false;
  }
  if (typeof transposition.displayName !== "string" || transposition.displayName.length === 0) {
    return false;
  }
  return true;
}

export function resolveInstrumentTransposition(
  instrument: InstrumentDefinition
): Transposition {
  if (instrument.transposition === undefined) {
    return DEFAULT_UNISON_TRANSPOSITION;
  }
  return instrument.transposition;
}

export function isExplicitTransposingInstrument(
  instrument: InstrumentDefinition
): boolean {
  const transposition = resolveInstrumentTransposition(instrument);
  return (
    resolveInstrumentTranspositionSource(instrument) === "explicit" &&
    (transposition.chromaticSemitones !== 0 || transposition.diatonicSteps !== 0)
  );
}

export function isImplicitConcertPitchInstrument(
  instrument: InstrumentDefinition
): boolean {
  return resolveInstrumentTranspositionSource(instrument) === "defaultConcert";
}
