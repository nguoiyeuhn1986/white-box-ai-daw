/**
 * Phase 3I.8 — Mixed-meter sequence validation (pure).
 * Exact Rational measure durations; no divergent staff measure grids.
 */

import { measureDurationFromTimeSignature } from "@/lib/orchestralScore/position/measureDuration";
import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { MeterDefinition } from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import { validateCanonicalMeter } from "./meterValidation";

export type MixedMeterStep = {
  measureId: MeasureId;
  meter: MeterDefinition;
  /** When true, measure may be shorter than displayed meter (pickup). */
  implicitPickup?: boolean;
  pickupDuration?: Rational;
};

export type MixedMeterSequenceValidation = {
  ok: boolean;
  diagnostics: readonly ScoreEventDiagnostic[];
  /** Exact whole-note durations per step (pickup overrides when set). */
  durations: readonly Rational[];
  noDivergentPlaybackTimeline: true;
  noStaffLocalMeasureIdCollection: true;
};

/**
 * Validate a sequential mixed-meter chain (e.g. 4/4 → 3/4 → 5/8).
 * Additive grouping must sum to numerator; durations are exact Rationals.
 */
export function validateMixedMeterSequence(
  steps: readonly MixedMeterStep[]
): MixedMeterSequenceValidation {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const durations: Rational[] = [];

  if (steps.length === 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.MIXED_METER_SEQUENCE_INVALID,
        "error",
        "Mixed-meter sequence requires at least one step"
      )
    );
    return freeze(diagnostics, durations);
  }

  const seen = new Set<string>();
  for (const step of steps) {
    const id = String(step.measureId);
    if (seen.has(id)) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.MIXED_METER_SEQUENCE_INVALID,
          "error",
          `Duplicate measure in mixed-meter sequence: ${id}`,
          [id]
        )
      );
    }
    seen.add(id);

    const meterResult = validateCanonicalMeter({
      numerator: step.meter.numerator,
      denominator: step.meter.denominator,
      additiveGrouping: step.meter.additiveGrouping,
      beatGrouping: step.meter.beatGrouping,
    });
    diagnostics.push(...meterResult.diagnostics);
    if (!meterResult.ok) continue;

    let duration = measureDurationFromTimeSignature({
      numerator: step.meter.numerator,
      denominator: step.meter.denominator,
    });

    if (step.implicitPickup) {
      if (!step.pickupDuration) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.MIXED_METER_SEQUENCE_INVALID,
            "error",
            `Pickup measure "${id}" requires an explicit Rational duration`,
            [id]
          )
        );
        continue;
      }
      try {
        duration = normalizeRational(step.pickupDuration);
      } catch {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.MIXED_METER_SEQUENCE_INVALID,
            "error",
            `Pickup duration for "${id}" is not a valid Rational`,
            [id]
          )
        );
        continue;
      }
      if (
        compareRational(
          duration,
          measureDurationFromTimeSignature({
            numerator: step.meter.numerator,
            denominator: step.meter.denominator,
          })
        ) >= 0
      ) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.MIXED_METER_SEQUENCE_INVALID,
            "error",
            `Pickup duration for "${id}" must be shorter than full meter`,
            [id]
          )
        );
      }
    }

    durations.push(duration);
  }

  return freeze(diagnostics, durations);
}

function freeze(
  diagnostics: ScoreEventDiagnostic[],
  durations: Rational[]
): MixedMeterSequenceValidation {
  return Object.freeze({
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics: Object.freeze([...diagnostics]),
    durations: Object.freeze([...durations]),
    noDivergentPlaybackTimeline: true as const,
    noStaffLocalMeasureIdCollection: true as const,
  });
}
