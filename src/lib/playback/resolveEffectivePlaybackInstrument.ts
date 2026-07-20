/**
 * Phase 6.1 — Effective playback instrument resolution at a score position.
 */

import type {
  InstrumentDefinition,
  InstrumentId,
  MeasureId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { InstrumentChangeEvent } from "@/lib/instrumentTopology/doublingChangeTypes";
import {
  resolveEffectiveInstrumentAtPosition,
  resolveInstrumentChangeSequence,
} from "@/lib/instrumentTopology/resolveEffectiveInstrumentChange";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";

export type EffectivePlaybackInstrument = {
  projectInstrumentId: InstrumentId;
  registryInstrumentId: string;
  displayLabel: string;
};

export function resolveEffectivePlaybackInstrument(input: {
  instrument: InstrumentDefinition;
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  position: Rational;
  measureOrder?: ReadonlyMap<string, number>;
}): {
  effective: EffectivePlaybackInstrument;
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const sequence = resolveInstrumentChangeSequence({
    projectInstrumentId: String(input.instrument.id),
    changes: input.changes,
    measureOrder: input.measureOrder,
  });

  for (const change of sequence) {
    if (
      String(change.projectInstrumentId) !== String(input.instrument.id)
    ) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INSTRUMENT_CHANGE_INVALID,
          "warning",
          `Instrument change "${String(change.id)}" targets mismatched player`,
          [String(change.id), String(input.instrument.id)]
        )
      );
    }
  }

  const resolved = resolveEffectiveInstrumentAtPosition({
    instrument: input.instrument,
    changes: input.changes,
    measureId: input.measureId,
    position: input.position,
    measureOrder: input.measureOrder,
  });

  return {
    effective: Object.freeze({
      projectInstrumentId: input.instrument.id,
      registryInstrumentId: String(resolved.registryInstrumentId),
      displayLabel: resolved.displayLabel,
    }),
    diagnostics,
  };
}
