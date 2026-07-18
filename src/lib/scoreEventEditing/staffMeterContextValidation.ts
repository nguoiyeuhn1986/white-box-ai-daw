/**
 * Phase 3I.8 — Constrained staff-local meter context validation (pure).
 * Same global measure boundaries and absolute Rational timeline only.
 */

import { measureDurationFromTimeSignature } from "@/lib/orchestralScore/position/measureDuration";
import { compareRational } from "@/lib/orchestralScore/position/rational";
import type { InstrumentId, MeasureId, StaffId } from "@/types/orchestralScore";
import type {
  MeterDefinition,
  StaffMeterDurationCompatibility,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import { validateCanonicalMeter } from "./meterValidation";

export type StaffMeterCompatibilityInput = {
  measureId: MeasureId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  globalMeter: MeterDefinition;
  displayedMeter: MeterDefinition;
  beatGrouping?: readonly number[];
  durationCompatibility: StaffMeterDurationCompatibility;
  /**
   * When true, caller requested an independent staff-local measure grid —
   * always rejected in Phase 3I.
   */
  requestIndependentMeasureGrid?: boolean;
  /** Forbidden: staff-local MeasureId collections. */
  staffLocalMeasureIds?: readonly MeasureId[];
};

export type StaffMeterCompatibilityResult = {
  ok: boolean;
  diagnostics: readonly ScoreEventDiagnostic[];
  globalDuration: ReturnType<typeof measureDurationFromTimeSignature>;
  displayedDuration: ReturnType<typeof measureDurationFromTimeSignature>;
  noteRemappingRequired: false;
  noStaffLocalMeasureIdCollection: true;
  noDivergentPlaybackTimeline: true;
};

/**
 * Local displayed duration must equal global measure duration when
 * `mustEqualGlobalMeasure`. `displayGroupingOnly` still requires equal duration
 * (3/4 over 6/8 OK; 2/4 over 3/4 rejected).
 */
export function validateStaffMeterCompatibility(
  input: StaffMeterCompatibilityInput
): StaffMeterCompatibilityResult {
  const diagnostics: ScoreEventDiagnostic[] = [];

  if (input.requestIndependentMeasureGrid === true) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_TOPOLOGY_DIVERGENCE_UNSUPPORTED,
        "error",
        "Independent staff-local measure grids are unsupported in Phase 3I",
        [String(input.staffId)]
      )
    );
  }

  if (input.staffLocalMeasureIds && input.staffLocalMeasureIds.length > 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_TOPOLOGY_DIVERGENCE_UNSUPPORTED,
        "error",
        "Staff-local MeasureId collections are unsupported; use global MeasureIds",
        input.staffLocalMeasureIds.map(String)
      )
    );
  }

  const globalMeterOk = validateCanonicalMeter({
    numerator: input.globalMeter.numerator,
    denominator: input.globalMeter.denominator,
    additiveGrouping: input.globalMeter.additiveGrouping,
    beatGrouping: input.globalMeter.beatGrouping,
  });
  diagnostics.push(...globalMeterOk.diagnostics);

  const displayedOk = validateCanonicalMeter({
    numerator: input.displayedMeter.numerator,
    denominator: input.displayedMeter.denominator,
    additiveGrouping: input.displayedMeter.additiveGrouping,
    beatGrouping:
      input.beatGrouping ?? input.displayedMeter.beatGrouping,
  });
  diagnostics.push(...displayedOk.diagnostics);

  const globalDuration = measureDurationFromTimeSignature({
    numerator: input.globalMeter.numerator,
    denominator: input.globalMeter.denominator,
  });
  const displayedDuration = measureDurationFromTimeSignature({
    numerator: input.displayedMeter.numerator,
    denominator: input.displayedMeter.denominator,
  });

  if (compareRational(globalDuration, displayedDuration) !== 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_DURATION_MISMATCH,
        "error",
        `Staff displayed meter duration ${input.displayedMeter.numerator}/${input.displayedMeter.denominator} does not equal global ${input.globalMeter.numerator}/${input.globalMeter.denominator}`,
        [String(input.staffId), String(input.measureId)]
      )
    );
  }

  if (input.beatGrouping !== undefined) {
    const sum = input.beatGrouping.reduce((a, b) => a + b, 0);
    if (sum !== input.displayedMeter.numerator) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID,
          "error",
          `Beat grouping must sum to displayed numerator ${input.displayedMeter.numerator}`,
          [String(input.staffId)]
        )
      );
    }
  }

  return Object.freeze({
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics: Object.freeze([...diagnostics]),
    globalDuration,
    displayedDuration,
    noteRemappingRequired: false as const,
    noStaffLocalMeasureIdCollection: true as const,
    noDivergentPlaybackTimeline: true as const,
  });
}
