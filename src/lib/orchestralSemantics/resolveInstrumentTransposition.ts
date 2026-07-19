/**
 * Phase 4.1 — Pure transposition resolution for orchestral semantics.
 */

import type { Transposition } from "@/types/orchestralScore";
import {
  BB_CLARINET_TRANSPOSITION,
  CONCERT_TRANSPOSITION,
  CONTRABASS_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
  transpositionForTemplateKey,
} from "@/lib/orchestralScore/transposition/presets";
import type { InstrumentTransposition } from "./types";

/**
 * Clarinet in Eb (soprano) — written C sounds Eb (+3).
 * Descriptor only; not yet a registry catalog entry requirement.
 */
export const EB_CLARINET_TRANSPOSITION: Transposition = Object.freeze({
  direction: "writtenToConcert",
  chromaticSemitones: 3,
  diatonicSteps: 2,
  displayName: "Clarinet in Eb",
  keySignatureFifthsOffset: -3,
});

export function transpositionToSemantics(
  source: Readonly<Transposition>
): InstrumentTransposition {
  const octaveDisplacement =
    source.displayOctaveShift ??
    (Math.abs(source.chromaticSemitones) >= 12
      ? Math.trunc(source.chromaticSemitones / 12)
      : 0);
  const isConcert =
    source.chromaticSemitones === 0 &&
    source.diatonicSteps === 0 &&
    (source.displayOctaveShift ?? 0) === 0;
  return Object.freeze({
    chromaticSemitones: source.chromaticSemitones,
    diatonicSteps: source.diatonicSteps,
    octaveDisplacement,
    keySignaturePolicy: isConcert
      ? ("concert" as const)
      : ("transpose" as const),
    displayName: source.displayName,
    source,
  });
}

export function resolveInstrumentTransposition(input: {
  templateKey: string;
  explicit?: Readonly<Transposition> | null;
}): InstrumentTransposition {
  if (input.explicit) {
    return transpositionToSemantics(input.explicit);
  }
  const fromPreset = transpositionForTemplateKey(input.templateKey);
  if (fromPreset) {
    return transpositionToSemantics(fromPreset);
  }
  return transpositionToSemantics(CONCERT_TRANSPOSITION);
}

export function isOctaveTransposing(
  transposition: Readonly<InstrumentTransposition>
): boolean {
  return (
    Math.abs(transposition.octaveDisplacement) >= 1 ||
    Math.abs(transposition.chromaticSemitones) >= 12
  );
}

export function isChromaticTransposing(
  transposition: Readonly<InstrumentTransposition>
): boolean {
  return (
    transposition.chromaticSemitones !== 0 &&
    Math.abs(transposition.chromaticSemitones) % 12 !== 0
  );
}

/** Well-known descriptors for contract tests / documentation. */
export const KNOWN_TRANSPOSITION_DESCRIPTORS = Object.freeze({
  concert: transpositionToSemantics(CONCERT_TRANSPOSITION),
  bFlatClarinet: transpositionToSemantics(BB_CLARINET_TRANSPOSITION),
  eFlatClarinet: transpositionToSemantics(EB_CLARINET_TRANSPOSITION),
  hornInF: transpositionToSemantics(HORN_IN_F_TRANSPOSITION),
  piccolo: transpositionToSemantics(PICCOLO_TRANSPOSITION),
  doubleBass: transpositionToSemantics(CONTRABASS_TRANSPOSITION),
});
