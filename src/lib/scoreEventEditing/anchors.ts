/**
 * Phase 3I.1 — Pure score-event anchor compare / sort / validate helpers.
 */

import {
  compareRational,
  isNegativeRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { MeasureId, ScoreEventId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { ScoreEvent } from "@/types/scoreEventsScoped";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { CanonicalScoreEventBase } from "./types";

export type ScoreEventAnchor = {
  measureId: MeasureId;
  position: Rational;
};

/** Family precedence for co-located events (lower sorts first). */
const FAMILY_PRECEDENCE: Readonly<Record<string, number>> = Object.freeze({
  timeSignature: 0,
  keySignature: 1,
  tempo: 2,
  tempoTransition: 3,
  clef: 4,
  staffMeterContext: 5,
  rehearsalMark: 6,
  navigationMark: 7,
  scoreAnnotation: 8,
});

export function eventAnchorFromScoreEvent(event: ScoreEvent): ScoreEventAnchor {
  return {
    measureId: event.position.measureId,
    position: event.position.offset,
  };
}

export function compareScoreEventAnchors(
  a: ScoreEventAnchor,
  b: ScoreEventAnchor,
  measureOrder?: ReadonlyMap<string, number>
): number {
  const aOrd = measureOrder?.get(String(a.measureId));
  const bOrd = measureOrder?.get(String(b.measureId));
  if (aOrd !== undefined && bOrd !== undefined && aOrd !== bOrd) {
    return aOrd < bOrd ? -1 : 1;
  }
  const byMeasure = String(a.measureId).localeCompare(String(b.measureId));
  if (byMeasure !== 0) return byMeasure;
  return compareRational(a.position, b.position);
}

/**
 * Deterministic event order:
 * MeasureId order → Rational position → family precedence → stable event id.
 */
export function sortScoreEventsDeterministically(
  events: readonly ScoreEvent[],
  measureOrder?: ReadonlyMap<string, number>
): ScoreEvent[] {
  return [...events].sort((left, right) => {
    const byAnchor = compareScoreEventAnchors(
      eventAnchorFromScoreEvent(left),
      eventAnchorFromScoreEvent(right),
      measureOrder
    );
    if (byAnchor !== 0) return byAnchor;
    const leftFamily = FAMILY_PRECEDENCE[left.type] ?? 100;
    const rightFamily = FAMILY_PRECEDENCE[right.type] ?? 100;
    if (leftFamily !== rightFamily) return leftFamily - rightFamily;
    return String(left.id).localeCompare(String(right.id));
  });
}

export type ValidateScoreEventAnchorInput = {
  measureId: MeasureId;
  position: Rational;
  availableMeasureIds: ReadonlySet<string> | readonly MeasureId[];
  /** Optional measure duration in whole-note units; when set, position must be < duration. */
  measureDuration?: Rational;
};

export type ValidateScoreEventAnchorResult = {
  ok: boolean;
  diagnostics: readonly ScoreEventDiagnostic[];
};

export function validateScoreEventAnchor(
  input: ValidateScoreEventAnchorInput
): ValidateScoreEventAnchorResult {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const measureIds = input.availableMeasureIds;
  const available =
    measureIds instanceof Set
      ? new Set(measureIds)
      : new Set((measureIds as readonly MeasureId[]).map(String));

  if (!available.has(String(input.measureId))) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        `Measure "${String(input.measureId)}" not found`,
        [String(input.measureId)]
      )
    );
  }

  try {
    const normalized = normalizeRational(input.position);
    if (isNegativeRational(normalized)) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
          "error",
          "Event position must be non-negative",
          [String(input.measureId)]
        )
      );
    }
    if (
      input.measureDuration &&
      compareRational(normalized, normalizeRational(input.measureDuration)) >= 0
    ) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
          "error",
          "Event position must be strictly within the measure duration",
          [String(input.measureId)]
        )
      );
    }
    if (
      !Number.isFinite(input.position.numerator) ||
      !Number.isFinite(input.position.denominator) ||
      input.position.denominator === 0
    ) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
          "error",
          "Event position Rational is invalid",
          [String(input.measureId)]
        )
      );
    }
  } catch {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
        "error",
        "Event position Rational is invalid",
        [String(input.measureId)]
      )
    );
  }

  return Object.freeze({
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics: Object.freeze(diagnostics),
  });
}

export function toCanonicalScoreEventBase(
  event: ScoreEvent
): CanonicalScoreEventBase {
  return {
    id: event.id,
    measureId: event.position.measureId,
    position: {
      numerator: event.position.offset.numerator,
      denominator: event.position.offset.denominator,
    },
  };
}

export function collectDuplicateScoreEventIds(
  events: readonly { id: ScoreEventId }[]
): readonly ScoreEventId[] {
  const seen = new Set<string>();
  const dupes: ScoreEventId[] = [];
  for (const event of events) {
    const key = String(event.id);
    if (seen.has(key)) {
      dupes.push(event.id);
    } else {
      seen.add(key);
    }
  }
  return Object.freeze(dupes);
}
