/**
 * Phase 3C.5 — Pure Full Score rhythmic grid snap and caret advancement.
 *
 * Rational arithmetic only. No React, store, DOM, history, EditRevision, or cache.
 */

import { addOffsetToPosition } from "@/lib/orchestralScore/position/normalizeScorePosition";
import {
  findMeasureById,
  getMeasureDuration,
  validatePositionWithinMeasure,
  type EffectiveMeterMap,
} from "@/lib/orchestralScore/position/measureDuration";
import {
  addRational,
  compareRational,
  isNegativeRational,
  normalizeRational,
  subtractRational,
  zeroOffset,
} from "@/lib/orchestralScore/position/rational";
import { isScoreEndPosition } from "@/types/canonicalPosition";
import type { MeasureId, SystemId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { FullScoreCaretState } from "@/lib/fullScoreInteraction/types";
import { createVisibleFullScoreCaret } from "@/lib/fullScoreInteraction/caretNavigation";
import {
  FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES,
  type FullScoreInputGridDiagnostic,
} from "./gridDiagnostics";
import { normalizeFullScoreInputDuration } from "./session";
import type {
  FullScoreEditSession,
  FullScoreInputDuration,
  FullScoreInputDurationBase,
  FullScoreInputGrid,
} from "./types";

const BASE_WHOLE_OFFSETS: Record<FullScoreInputDurationBase, Rational> = {
  whole: { numerator: 1, denominator: 1 },
  half: { numerator: 1, denominator: 2 },
  quarter: { numerator: 1, denominator: 4 },
  eighth: { numerator: 1, denominator: 8 },
  sixteenth: { numerator: 1, denominator: 16 },
  thirtySecond: { numerator: 1, denominator: 32 },
};

function gridDiag(
  code: FullScoreInputGridDiagnostic["code"],
  severity: FullScoreInputGridDiagnostic["severity"],
  message: string,
  entityId?: string
): FullScoreInputGridDiagnostic {
  return { code, severity, message, entityId };
}

function freezeRational(position: Rational): Rational {
  const n = normalizeRational(position);
  return Object.freeze({ numerator: n.numerator, denominator: n.denominator });
}

function multiplyRational(a: Rational, b: Rational): Rational {
  return normalizeRational({
    numerator: a.numerator * b.numerator,
    denominator: a.denominator * b.denominator,
  });
}

function dotMultiplier(dots: 0 | 1 | 2): Rational {
  if (dots === 0) return { numerator: 1, denominator: 1 };
  if (dots === 1) return { numerator: 3, denominator: 2 };
  return { numerator: 7, denominator: 4 };
}

/**
 * Written duration → whole-note offset within one measure capacity.
 */
export function fullScoreDurationToWholeNoteOffset(
  duration: FullScoreInputDuration
): Rational | null {
  const normalized = normalizeFullScoreInputDuration(duration);
  if (!normalized) return null;
  const base = BASE_WHOLE_OFFSETS[normalized.base];
  return multiplyRational(base, dotMultiplier(normalized.dots));
}

/** Exact capacity check for note/rest/chord input; never converts to floats. */
export function fullScoreDurationFitsWithinCapacity(input: {
  position: Rational;
  duration: FullScoreInputDuration;
  capacity: Rational;
}): boolean {
  const delta = fullScoreDurationToWholeNoteOffset(input.duration);
  if (!delta) return false;
  const position = normalizeRational(input.position);
  const capacity = normalizeRational(input.capacity);
  if (isNegativeRational(position) || compareRational(position, capacity) >= 0) {
    return false;
  }
  return compareRational(addRational(position, delta), capacity) <= 0;
}

/** Exact duration/capacity check against the effective meter map. */
export function fullScoreDurationFitsWithinMeasure(input: {
  measureId: MeasureId;
  position: Rational;
  duration: FullScoreInputDuration;
  meterMap: EffectiveMeterMap;
}): boolean {
  const capacity = measureDurationRational(input.measureId, input.meterMap);
  return capacity
    ? fullScoreDurationFitsWithinCapacity({
        position: input.position,
        duration: input.duration,
        capacity,
      })
    : false;
}

/**
 * Derive an initial input grid from the active written duration (undotted base).
 */
export function deriveFullScoreInputGridFromDuration(
  duration: FullScoreInputDuration,
  snapMode: FullScoreInputGrid["snapMode"] = "nearest"
): FullScoreInputGrid | null {
  const normalized = normalizeFullScoreInputDuration(duration);
  if (!normalized) return null;
  const subdivision = BASE_WHOLE_OFFSETS[normalized.base];
  return Object.freeze({
    subdivision: freezeRational(subdivision),
    snapMode,
  });
}

function measureDurationRational(
  measureId: MeasureId,
  meterMap: EffectiveMeterMap
): Rational | null {
  try {
    return normalizeRational(getMeasureDuration(measureId, meterMap));
  } catch {
    return null;
  }
}

function isOnGrid(
  position: Rational,
  subdivision: Rational,
  measureDuration: Rational
): boolean {
  const p = normalizeRational(position);
  const g = normalizeRational(subdivision);
  const d = normalizeRational(measureDuration);
  if (compareRational(p, d) >= 0 || isNegativeRational(p)) return false;
  const scaled = p.numerator * g.denominator;
  const step = g.numerator * p.denominator;
  if (step === 0) return false;
  return scaled % step === 0;
}

/**
 * Nearest grid slot with deterministic tie-breaking toward measure start.
 */
function nearestGridSlot(
  position: Rational,
  subdivision: Rational,
  measureDuration: Rational
): Rational {
  const p = normalizeRational(position);
  const g = normalizeRational(subdivision);
  const d = normalizeRational(measureDuration);

  const num = p.numerator * g.denominator;
  const step = g.numerator * p.denominator;
  if (step === 0) return zeroOffset();

  const slotIndex = Math.floor(num / step);
  const remainder = num - slotIndex * step;
  const twice = remainder * 2;
  let k = twice < step ? slotIndex : twice > step ? slotIndex + 1 : slotIndex;

  let snapped = normalizeRational({
    numerator: k * g.numerator,
    denominator: g.denominator,
  });

  const maxK = Math.floor(
    (d.numerator * g.denominator) / (d.denominator * g.numerator)
  );
  if (k > maxK) {
    k = maxK;
    snapped = normalizeRational({
      numerator: k * g.numerator,
      denominator: g.denominator,
    });
  }
  if (compareRational(snapped, d) >= 0 && k > 0) {
    k -= 1;
    snapped = normalizeRational({
      numerator: k * g.numerator,
      denominator: g.denominator,
    });
  }
  return snapped;
}

export type NormalizeFullScoreInputPositionInput = {
  measureId: MeasureId;
  position: Rational;
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
};

export type NormalizeFullScoreInputPositionResult =
  | {
      ok: true;
      measureId: MeasureId;
      position: Rational;
      measureDuration: Rational;
      diagnostics: FullScoreInputGridDiagnostic[];
    }
  | {
      ok: false;
      diagnostics: FullScoreInputGridDiagnostic[];
    };

/**
 * Validate and normalize a measure-local Rational onset.
 */
export function normalizeFullScoreInputPosition(
  input: NormalizeFullScoreInputPositionInput
): NormalizeFullScoreInputPositionResult {
  const diagnostics: FullScoreInputGridDiagnostic[] = [];
  const measure = findMeasureById(input.timeline, input.measureId);
  if (!measure) {
    return {
      ok: false,
      diagnostics: [
        gridDiag(
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_GRID_SNAP_FAILED,
          "error",
          `Measure "${input.measureId}" not found`,
          String(input.measureId)
        ),
      ],
    };
  }

  const measureDuration = measureDurationRational(input.measureId, input.meterMap);
  if (!measureDuration) {
    return {
      ok: false,
      diagnostics: [
        gridDiag(
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_GRID_MEASURE_CAPACITY_INVALID,
          "error",
          "Measure capacity is invalid",
          String(input.measureId)
        ),
      ],
    };
  }

  let position: Rational;
  try {
    position = normalizeRational(input.position);
  } catch {
    return {
      ok: false,
      diagnostics: [
        gridDiag(
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_GRID_SNAP_FAILED,
          "error",
          "Position is not a valid Rational",
          String(input.measureId)
        ),
      ],
    };
  }

  if (isNegativeRational(position)) {
    return {
      ok: false,
      diagnostics: [
        gridDiag(
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_CARET_ADVANCE_OUT_OF_RANGE,
          "error",
          "Negative onset is invalid",
          String(input.measureId)
        ),
      ],
    };
  }

  const validation = validatePositionWithinMeasure(
    { measureId: input.measureId, offset: position },
    input.timeline,
    input.meterMap
  );
  if (!validation.valid) {
    return {
      ok: false,
      diagnostics: [
        gridDiag(
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_GRID_MEASURE_CAPACITY_INVALID,
          "error",
          validation.reason === "NEGATIVE_OFFSET"
            ? "Negative onset is invalid"
            : "Onset is at or beyond measure end",
          String(input.measureId)
        ),
      ],
    };
  }

  return {
    ok: true,
    measureId: input.measureId,
    position: freezeRational(position),
    measureDuration,
    diagnostics,
  };
}

export type SnapFullScoreInputPositionInput = {
  measureId: MeasureId;
  position: Rational;
  grid: FullScoreInputGrid;
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
};

export type SnapFullScoreInputPositionResult =
  | {
      ok: true;
      measureId: MeasureId;
      position: Rational;
      snapped: boolean;
      diagnostics: FullScoreInputGridDiagnostic[];
    }
  | {
      ok: false;
      diagnostics: FullScoreInputGridDiagnostic[];
    };

/**
 * Snap a measure-local onset to the configured grid.
 */
export function snapFullScoreInputPosition(
  input: SnapFullScoreInputPositionInput
): SnapFullScoreInputPositionResult {
  const normalized = normalizeFullScoreInputPosition({
    measureId: input.measureId,
    position: input.position,
    timeline: input.timeline,
    meterMap: input.meterMap,
  });
  if (!normalized.ok) {
    return { ok: false, diagnostics: normalized.diagnostics };
  }

  const diagnostics = [...normalized.diagnostics];
  const subdivision = normalizeRational(input.grid.subdivision);
  const onGrid = isOnGrid(
    normalized.position,
    subdivision,
    normalized.measureDuration
  );

  if (input.grid.snapMode === "strict") {
    if (!onGrid) {
      diagnostics.push(
        gridDiag(
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_GRID_POSITION_OFF_GRID,
          "error",
          "Position is not on the configured grid subdivision",
          String(input.measureId)
        )
      );
      return { ok: false, diagnostics };
    }
    return {
      ok: true,
      measureId: normalized.measureId,
      position: normalized.position,
      snapped: false,
      diagnostics,
    };
  }

  const snappedPos = nearestGridSlot(
    normalized.position,
    subdivision,
    normalized.measureDuration
  );
  if (!isOnGrid(snappedPos, subdivision, normalized.measureDuration)) {
    diagnostics.push(
      gridDiag(
        FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_GRID_SNAP_FAILED,
        "error",
        "Could not snap position to grid within measure",
        String(input.measureId)
      )
    );
    return { ok: false, diagnostics };
  }

  return {
    ok: true,
    measureId: normalized.measureId,
    position: freezeRational(snappedPos),
    snapped: compareRational(snappedPos, normalized.position) !== 0,
    diagnostics,
  };
}

export type FullScoreMeasureCatalogEntry = {
  id: MeasureId;
  order: number;
  systemId: SystemId;
};

export type ResolveNextInputMeasurePositionInput = {
  measureId: MeasureId;
  position: Rational;
  duration: FullScoreInputDuration;
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
  measures: readonly FullScoreMeasureCatalogEntry[];
};

export type ResolveNextInputMeasurePositionResult =
  | {
      ok: true;
      measureId: MeasureId;
      position: Rational;
      systemId: SystemId;
      crossedMeasure: boolean;
      diagnostics: FullScoreInputGridDiagnostic[];
    }
  | {
      ok: false;
      atScoreEnd: boolean;
      diagnostics: FullScoreInputGridDiagnostic[];
    };

function catalogEntry(
  measures: readonly FullScoreMeasureCatalogEntry[],
  measureId: MeasureId
): FullScoreMeasureCatalogEntry | undefined {
  return measures.find((m) => String(m.id) === String(measureId));
}

function lastMeasureEntry(
  measures: readonly FullScoreMeasureCatalogEntry[]
): FullScoreMeasureCatalogEntry | undefined {
  if (measures.length === 0) return undefined;
  return [...measures].sort((a, b) => a.order - b.order)[measures.length - 1];
}

/**
 * Advance one written duration from a snapped onset; may cross into the next measure.
 */
export function resolveNextInputMeasurePosition(
  input: ResolveNextInputMeasurePositionInput
): ResolveNextInputMeasurePositionResult {
  const diagnostics: FullScoreInputGridDiagnostic[] = [];
  const delta = fullScoreDurationToWholeNoteOffset(input.duration);
  if (!delta) {
    return {
      ok: false,
      atScoreEnd: false,
      diagnostics: [
        gridDiag(
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_GRID_SNAP_FAILED,
          "error",
          "Duration is invalid"
        ),
      ],
    };
  }

  const current = catalogEntry(input.measures, input.measureId);
  if (!current) {
    return {
      ok: false,
      atScoreEnd: false,
      diagnostics: [
        gridDiag(
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_CARET_NEXT_MEASURE_MISSING,
          "error",
          `Measure "${input.measureId}" is not in the catalog`,
          String(input.measureId)
        ),
      ],
    };
  }

  const canonical = addOffsetToPosition(
    { measureId: input.measureId, offset: input.position },
    delta,
    input.timeline,
    input.meterMap
  );

  if (isScoreEndPosition(canonical)) {
    diagnostics.push(
      gridDiag(
        FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_CARET_SCORE_END_REACHED,
        "info",
        "Advance reached score end",
        String(input.measureId)
      )
    );
    return { ok: false, atScoreEnd: true, diagnostics };
  }

  const nextEntry = catalogEntry(input.measures, canonical.measureId);
  if (!nextEntry) {
    return {
      ok: false,
      atScoreEnd: false,
      diagnostics: [
        gridDiag(
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_CARET_NEXT_MEASURE_MISSING,
          "error",
          `Next measure "${canonical.measureId}" is not in the catalog`,
          String(canonical.measureId)
        ),
      ],
    };
  }

  return {
    ok: true,
    measureId: canonical.measureId,
    position: freezeRational(canonical.offset),
    systemId: nextEntry.systemId,
    crossedMeasure: String(canonical.measureId) !== String(input.measureId),
    diagnostics,
  };
}

export type AdvanceFullScoreCaretAfterInputInput = {
  caret: FullScoreCaretState;
  session: FullScoreEditSession;
  duration: FullScoreInputDuration;
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
  measures: readonly FullScoreMeasureCatalogEntry[];
  /** When false, caret/session are returned unchanged (rejected / no-op insert). */
  insertApplied: boolean;
};

export type AdvanceFullScoreCaretAfterInputResult = {
  status: "advanced" | "unchanged" | "scoreEnd";
  caret: FullScoreCaretState;
  session: FullScoreEditSession;
  diagnostics: FullScoreInputGridDiagnostic[];
};

function clampCaretAtScoreEnd(input: {
  caret: FullScoreCaretState;
  session: FullScoreEditSession;
  measures: readonly FullScoreMeasureCatalogEntry[];
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
  grid: FullScoreInputGrid;
}): FullScoreCaretState {
  const last = lastMeasureEntry(input.measures);
  if (!last) return input.caret;

  const duration = measureDurationRational(last.id, input.meterMap);
  if (!duration) return input.caret;

  const subdivision = normalizeRational(input.grid.subdivision);
  let offset = subtractRational(duration, subdivision);
  if (isNegativeRational(offset)) offset = zeroOffset();
  const snapped = nearestGridSlot(offset, subdivision, duration);

  return createVisibleFullScoreCaret({
    instrumentId: input.caret.instrumentId,
    staffId: input.caret.staffId,
    measureId: last.id,
    systemId: last.systemId,
    position: snapped,
    affinity: "after",
  });
}

function syncSessionToCaret(
  session: FullScoreEditSession,
  caret: FullScoreCaretState
): FullScoreEditSession {
  return Object.freeze({
    ...session,
    active: caret.visible,
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: caret.measureId,
    position: freezeRational(caret.position),
    voiceId: session.voiceId,
    revision: session.revision + 1,
  });
}

/**
 * Advance caret once after a successful note/chord insert.
 * Preserves physical staff and active voice; chord advances once by shared duration.
 */
export function advanceFullScoreCaretAfterInput(
  input: AdvanceFullScoreCaretAfterInputInput
): AdvanceFullScoreCaretAfterInputResult {
  if (!input.insertApplied) {
    return {
      status: "unchanged",
      caret: input.caret,
      session: input.session,
      diagnostics: [],
    };
  }

  const snap = snapFullScoreInputPosition({
    measureId: input.caret.measureId,
    position: input.caret.position,
    grid: input.session.grid,
    timeline: input.timeline,
    meterMap: input.meterMap,
  });
  if (!snap.ok) {
    return {
      status: "unchanged",
      caret: input.caret,
      session: input.session,
      diagnostics: snap.diagnostics,
    };
  }

  const next = resolveNextInputMeasurePosition({
    measureId: snap.measureId,
    position: snap.position,
    duration: input.duration,
    timeline: input.timeline,
    meterMap: input.meterMap,
    measures: input.measures,
  });

  if (!next.ok) {
    if (next.atScoreEnd) {
      const clamped = clampCaretAtScoreEnd({
        caret: input.caret,
        session: input.session,
        measures: input.measures,
        timeline: input.timeline,
        meterMap: input.meterMap,
        grid: input.session.grid,
      });
      return {
        status: "scoreEnd",
        caret: clamped,
        session: syncSessionToCaret(input.session, clamped),
        diagnostics: next.diagnostics,
      };
    }
    return {
      status: "unchanged",
      caret: input.caret,
      session: input.session,
      diagnostics: next.diagnostics,
    };
  }

  const postSnap = snapFullScoreInputPosition({
    measureId: next.measureId,
    position: next.position,
    grid: input.session.grid,
    timeline: input.timeline,
    meterMap: input.meterMap,
  });
  if (!postSnap.ok) {
    return {
      status: "unchanged",
      caret: input.caret,
      session: input.session,
      diagnostics: postSnap.diagnostics,
    };
  }

  const advanced = createVisibleFullScoreCaret({
    instrumentId: input.caret.instrumentId,
    staffId: input.caret.staffId,
    measureId: postSnap.measureId,
    systemId: next.systemId,
    position: postSnap.position,
    affinity: "before",
  });

  const diagnostics = [
    ...snap.diagnostics,
    ...next.diagnostics,
    ...postSnap.diagnostics,
  ];

  return {
    status: "advanced",
    caret: advanced,
    session: syncSessionToCaret(input.session, advanced),
    diagnostics,
  };
}

/**
 * True when a duration advance from `position` lands exactly on the measure end.
 */
export function isExactMeasureEndAdvance(input: {
  measureId: MeasureId;
  position: Rational;
  duration: FullScoreInputDuration;
  meterMap: EffectiveMeterMap;
}): boolean {
  const delta = fullScoreDurationToWholeNoteOffset(input.duration);
  const capacity = measureDurationRational(input.measureId, input.meterMap);
  if (!delta || !capacity) return false;
  const end = addRational(input.position, delta);
  return compareRational(end, capacity) === 0;
}
