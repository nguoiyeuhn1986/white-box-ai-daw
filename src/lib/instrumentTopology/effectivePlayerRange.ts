/**
 * Phase 4.3 — Approximate playable range from the effective registry instrument.
 * Isolated from instrument-change command modules (no playback engine).
 */

import type { InstrumentDefinition, MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import { pitchToMidi } from "@/lib/pitchUtils";
import type { InstrumentRange } from "@/lib/orchestralSemantics/types";
import type {
  InstrumentChangeEvent,
  InstrumentDoublingDefinition,
} from "./doublingChangeTypes";
import { resolveEffectiveInstrumentAtPosition } from "./resolveEffectiveInstrumentChange";

/** Approximate playable range from registry preview pitch (± octave). */
export function resolveEffectiveRangeAtPosition(input: {
  instrument: InstrumentDefinition;
  doubling?: InstrumentDoublingDefinition | null;
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  position: Rational;
  measureOrder?: ReadonlyMap<string, number>;
}): InstrumentRange {
  const effective = resolveEffectiveInstrumentAtPosition(input);
  const catalog = getCanonicalInstrument(String(effective.registryInstrumentId));
  const preview = catalog?.previewPitch ?? "C4";
  const center = pitchToMidi(preview);
  return {
    lowMidi: Math.max(12, center - 24),
    highMidi: Math.min(108, center + 24),
  };
}
