/**
 * Phase 3F.4 — Pure meter-aware timeline remapping utilities.
 *
 * No state mutation. No pixels. No floating-point results.
 * Absolute Rational is derived only.
 */

import {
  addRational,
  compareRational,
  isNegativeRational,
  isZeroRational,
  normalizeRational,
  subtractRational,
  zeroOffset,
} from "@/lib/orchestralScore/position/rational";
import {
  measureDurationFromTimeSignature,
  type EffectiveMeterMap,
} from "@/lib/orchestralScore/position/measureDuration";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational, TimeSignature } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { StaffPositionAnchor } from "@/types/expressiveMarks";
import {
  TIMELINE_DIAGNOSTIC_CODES,
  timelineDiagnostic,
  type TimelineDiagnostic,
} from "./timelineDiagnostics";
import type {
  AbsoluteRational,
  GlobalRationalPosition,
  TimelineAbsoluteResult,
  TimelineDistanceResult,
  TimelineDurationTopology,
  TimelineFitResult,
  TimelineMeasureDurationEntry,
  TimelineOverflowPolicy,
  TimelineShiftResult,
} from "./timelineTypes";

function isExactIntegerRational(r: Rational): boolean {
  return (
    typeof r.numerator === "number" &&
    typeof r.denominator === "number" &&
    Number.isInteger(r.numerator) &&
    Number.isInteger(r.denominator) &&
    r.denominator !== 0 &&
    Number.isFinite(r.numerator) &&
    Number.isFinite(r.denominator)
  );
}

function assertExactRational(
  r: Rational,
  label: string,
  diagnostics: TimelineDiagnostic[]
): Rational | null {
  if (!isExactIntegerRational(r)) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_ROUNDING_FORBIDDEN,
        "error",
        `${label} must be an exact integer Rational (no floats)`
      )
    );
    return null;
  }
  try {
    return normalizeRational(r);
  } catch {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_POSITION_INVALID,
        "error",
        `${label} has an invalid Rational shape`
      )
    );
    return null;
  }
}

function sortedMeasures(
  topology: TimelineDurationTopology
): TimelineMeasureDurationEntry[] {
  return [...topology.measures].sort((a, b) => a.order - b.order);
}

function findEntry(
  topology: TimelineDurationTopology,
  measureId: MeasureId
): TimelineMeasureDurationEntry | undefined {
  return topology.measures.find(
    (m) => String(m.measureId) === String(measureId)
  );
}

function failShift(
  diagnostics: TimelineDiagnostic[]
): TimelineShiftResult {
  return { ok: false, position: null, diagnostics: Object.freeze([...diagnostics]) };
}

function okShift(
  position: GlobalRationalPosition,
  diagnostics: TimelineDiagnostic[] = []
): TimelineShiftResult {
  return {
    ok: true,
    position: Object.freeze({
      measureId: position.measureId,
      position: Object.freeze({ ...position.position }),
    }),
    diagnostics: Object.freeze([...diagnostics]),
  };
}

/**
 * Build a duration topology from a score timeline + effective meters.
 * Optional pickupDurations override meter-derived length for anacrusis bars.
 */
export function buildTimelineDurationTopology(input: {
  timeline: ScoreTimeline;
  meterMap?: EffectiveMeterMap;
  pickupDurations?: ReadonlyMap<MeasureId, Rational> | Readonly<Record<string, Rational>>;
  defaultTimeSignature?: TimeSignature;
}):
  | { ok: true; topology: TimelineDurationTopology; diagnostics: readonly TimelineDiagnostic[] }
  | { ok: false; topology: null; diagnostics: readonly TimelineDiagnostic[] } {
  const diagnostics: TimelineDiagnostic[] = [];
  const fallback = input.defaultTimeSignature ?? {
    numerator: 4,
    denominator: 4,
  };
  const pickupLookup = (id: MeasureId): Rational | undefined => {
    if (!input.pickupDurations) return undefined;
    if (input.pickupDurations instanceof Map) {
      return input.pickupDurations.get(id);
    }
    const record = input.pickupDurations as Readonly<Record<string, Rational>>;
    return record[String(id)];
  };

  const measures: TimelineMeasureDurationEntry[] = [];
  for (const m of input.timeline.measures) {
    const pickup = pickupLookup(m.id);
    let duration: Rational;
    if (pickup) {
      const exact = assertExactRational(pickup, "pickup duration", diagnostics);
      if (!exact || isNegativeRational(exact) || isZeroRational(exact)) {
        diagnostics.push(
          timelineDiagnostic(
            TIMELINE_DIAGNOSTIC_CODES.TIMELINE_METER_RESOLUTION_FAILED,
            "error",
            `Pickup duration for "${m.id}" is invalid`,
            [String(m.id)]
          )
        );
        continue;
      }
      duration = exact;
    } else {
      const ts =
        input.meterMap?.get(m.id) ??
        m.timeSignature ??
        fallback;
      if (
        !Number.isInteger(ts.numerator) ||
        !Number.isInteger(ts.denominator) ||
        ts.numerator <= 0 ||
        ts.denominator <= 0
      ) {
        diagnostics.push(
          timelineDiagnostic(
            TIMELINE_DIAGNOSTIC_CODES.TIMELINE_METER_RESOLUTION_FAILED,
            "error",
            `Meter resolution failed for measure "${m.id}"`,
            [String(m.id)]
          )
        );
        continue;
      }
      duration = measureDurationFromTimeSignature(ts);
    }
    measures.push(
      Object.freeze({
        measureId: m.id,
        order: m.order,
        duration: Object.freeze({ ...duration }),
        pickup: pickup !== undefined || m.implicit === true,
      })
    );
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, topology: null, diagnostics: Object.freeze(diagnostics) };
  }

  return {
    ok: true,
    topology: Object.freeze({
      measures: Object.freeze(measures),
    }),
    diagnostics: Object.freeze(diagnostics),
  };
}

/**
 * Compare two global positions under a duration topology.
 */
export function compareGlobalPositions(
  a: GlobalRationalPosition,
  b: GlobalRationalPosition,
  topology: TimelineDurationTopology
): TimelineShiftResult & { cmp?: -1 | 0 | 1 } {
  const diagnostics: TimelineDiagnostic[] = [];
  const absA = convertGlobalPositionToAbsoluteRational(a, topology);
  const absB = convertGlobalPositionToAbsoluteRational(b, topology);
  diagnostics.push(...absA.diagnostics, ...absB.diagnostics);
  if (!absA.ok || !absB.ok || !absA.absolute || !absB.absolute) {
    return { ok: false, position: null, diagnostics: Object.freeze(diagnostics) };
  }
  const cmp = compareRational(absA.absolute.absolute, absB.absolute.absolute);
  return {
    ok: true,
    position: Object.freeze({
      measureId: a.measureId,
      position: Object.freeze({ ...normalizeRational(a.position) }),
    }),
    diagnostics: Object.freeze(diagnostics),
    cmp,
  };
}

/**
 * Convert global position → derived absolute Rational from score start.
 */
export function convertGlobalPositionToAbsoluteRational(
  position: GlobalRationalPosition,
  topology: TimelineDurationTopology
): TimelineAbsoluteResult {
  const diagnostics: TimelineDiagnostic[] = [];
  const offset = assertExactRational(
    position.position,
    "position",
    diagnostics
  );
  if (!offset) {
    return { ok: false, absolute: null, diagnostics: Object.freeze(diagnostics) };
  }
  if (isNegativeRational(offset)) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_POSITION_INVALID,
        "error",
        "Position offset cannot be negative"
      )
    );
    return { ok: false, absolute: null, diagnostics: Object.freeze(diagnostics) };
  }

  const entry = findEntry(topology, position.measureId);
  if (!entry) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_MEASURE_NOT_FOUND,
        "error",
        `Measure "${position.measureId}" not found in topology`,
        [String(position.measureId)]
      )
    );
    return { ok: false, absolute: null, diagnostics: Object.freeze(diagnostics) };
  }

  if (compareRational(offset, entry.duration) >= 0) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_POSITION_INVALID,
        "error",
        "Position is at or beyond measure end"
      )
    );
    return { ok: false, absolute: null, diagnostics: Object.freeze(diagnostics) };
  }

  let absolute = zeroOffset();
  for (const m of sortedMeasures(topology)) {
    if (m.order < entry.order) {
      absolute = addRational(absolute, m.duration);
    }
  }
  absolute = addRational(absolute, offset);

  return {
    ok: true,
    absolute: Object.freeze({
      absolute: Object.freeze({ ...absolute }),
    }),
    diagnostics: Object.freeze(diagnostics),
  };
}

/**
 * Convert derived absolute Rational → global position.
 */
export function convertAbsoluteRationalToGlobalPosition(
  absolute: AbsoluteRational | Rational,
  topology: TimelineDurationTopology
): TimelineShiftResult {
  const diagnostics: TimelineDiagnostic[] = [];
  const raw =
    "absolute" in absolute && typeof absolute === "object"
      ? (absolute as AbsoluteRational).absolute
      : (absolute as Rational);
  const abs = assertExactRational(raw, "absolute", diagnostics);
  if (!abs) return failShift(diagnostics);
  if (isNegativeRational(abs)) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_DESTINATION_OUT_OF_RANGE,
        "error",
        "Absolute position is before score start"
      )
    );
    return failShift(diagnostics);
  }

  const measures = sortedMeasures(topology);
  if (measures.length === 0) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_MEASURE_NOT_FOUND,
        "error",
        "Topology has no measures"
      )
    );
    return failShift(diagnostics);
  }

  let remaining = abs;
  for (const m of measures) {
    const cmp = compareRational(remaining, m.duration);
    if (cmp < 0) {
      return okShift(
        {
          measureId: m.measureId,
          position: remaining.numerator === 0 ? zeroOffset() : remaining,
        },
        diagnostics
      );
    }
    if (cmp === 0) {
      // Exactly at measure end → downbeat of next, or reject at score end.
      const next = measures.find((x) => x.order === m.order + 1);
      if (!next) {
        diagnostics.push(
          timelineDiagnostic(
            TIMELINE_DIAGNOSTIC_CODES.TIMELINE_DESTINATION_OUT_OF_RANGE,
            "error",
            "Absolute position is at or beyond score end"
          )
        );
        return failShift(diagnostics);
      }
      return okShift(
        { measureId: next.measureId, position: zeroOffset() },
        diagnostics
      );
    }
    remaining = subtractRational(remaining, m.duration);
  }

  diagnostics.push(
    timelineDiagnostic(
      TIMELINE_DIAGNOSTIC_CODES.TIMELINE_DESTINATION_OUT_OF_RANGE,
      "error",
      "Absolute position is beyond score end"
    )
  );
  return failShift(diagnostics);
}

/**
 * Musical distance from `from` to `to` (to − from) as Rational whole notes.
 */
export function measureDistance(
  from: GlobalRationalPosition,
  to: GlobalRationalPosition,
  topology: TimelineDurationTopology
): TimelineDistanceResult {
  const diagnostics: TimelineDiagnostic[] = [];
  const a = convertGlobalPositionToAbsoluteRational(from, topology);
  const b = convertGlobalPositionToAbsoluteRational(to, topology);
  diagnostics.push(...a.diagnostics, ...b.diagnostics);
  if (!a.ok || !b.ok || !a.absolute || !b.absolute) {
    return { ok: false, distance: null, diagnostics: Object.freeze(diagnostics) };
  }
  const distance = subtractRational(b.absolute.absolute, a.absolute.absolute);
  return {
    ok: true,
    distance: Object.freeze({ ...distance }),
    diagnostics: Object.freeze(diagnostics),
  };
}

/**
 * Add a positive duration to a global position.
 */
export function addDurationAcrossMeasures(
  start: GlobalRationalPosition,
  duration: Rational,
  topology: TimelineDurationTopology,
  policy: TimelineOverflowPolicy
): TimelineShiftResult {
  const diagnostics: TimelineDiagnostic[] = [];
  const delta = assertExactRational(duration, "duration", diagnostics);
  if (!delta) return failShift(diagnostics);
  if (isNegativeRational(delta)) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_POSITION_INVALID,
        "error",
        "addDurationAcrossMeasures requires a non-negative duration"
      )
    );
    return failShift(diagnostics);
  }
  if (isZeroRational(delta)) {
    const offset = assertExactRational(start.position, "position", diagnostics);
    if (!offset) return failShift(diagnostics);
    if (!findEntry(topology, start.measureId)) {
      diagnostics.push(
        timelineDiagnostic(
          TIMELINE_DIAGNOSTIC_CODES.TIMELINE_MEASURE_NOT_FOUND,
          "error",
          `Measure "${start.measureId}" not found`,
          [String(start.measureId)]
        )
      );
      return failShift(diagnostics);
    }
    return okShift({ measureId: start.measureId, position: offset }, diagnostics);
  }

  return resolveDestinationFromRelativeOffset(start, delta, topology, policy);
}

/**
 * Subtract a positive duration from a global position (move earlier).
 */
export function subtractDurationAcrossMeasures(
  start: GlobalRationalPosition,
  duration: Rational,
  topology: TimelineDurationTopology,
  policy: TimelineOverflowPolicy
): TimelineShiftResult {
  const diagnostics: TimelineDiagnostic[] = [];
  const delta = assertExactRational(duration, "duration", diagnostics);
  if (!delta) return failShift(diagnostics);
  if (isNegativeRational(delta)) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_POSITION_INVALID,
        "error",
        "subtractDurationAcrossMeasures requires a non-negative duration"
      )
    );
    return failShift(diagnostics);
  }
  const neg = normalizeRational({
    numerator: -delta.numerator,
    denominator: delta.denominator,
  });
  return resolveDestinationFromRelativeOffset(start, neg, topology, policy);
}

/**
 * Resolve destination from a signed relative whole-note offset.
 */
export function resolveDestinationFromRelativeOffset(
  start: GlobalRationalPosition,
  relativeOffset: Rational,
  topology: TimelineDurationTopology,
  policy: TimelineOverflowPolicy
): TimelineShiftResult {
  const diagnostics: TimelineDiagnostic[] = [];
  const delta = assertExactRational(
    relativeOffset,
    "relativeOffset",
    diagnostics
  );
  if (!delta) return failShift(diagnostics);

  const startAbs = convertGlobalPositionToAbsoluteRational(start, topology);
  diagnostics.push(...startAbs.diagnostics);
  if (!startAbs.ok || !startAbs.absolute) return failShift(diagnostics);

  const entry = findEntry(topology, start.measureId);
  if (!entry) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_MEASURE_NOT_FOUND,
        "error",
        `Measure "${start.measureId}" not found`,
        [String(start.measureId)]
      )
    );
    return failShift(diagnostics);
  }

  if (policy === "reject") {
    const nextOffset = addRational(startAbs.absolute.absolute, delta);
    // Recompute within-measure only: start.position + delta must stay in measure.
    const local = addRational(
      normalizeRational(start.position),
      delta
    );
    if (isNegativeRational(local) || compareRational(local, entry.duration) >= 0) {
      diagnostics.push(
        timelineDiagnostic(
          TIMELINE_DIAGNOSTIC_CODES.TIMELINE_DURATION_OVERFLOW,
          "error",
          "Relative offset overflows the current measure under reject policy"
        )
      );
      return failShift(diagnostics);
    }
    // nextOffset unused except for consistency — destination stays in measure.
    void nextOffset;
    return okShift(
      {
        measureId: start.measureId,
        position: local.numerator === 0 ? zeroOffset() : local,
      },
      diagnostics
    );
  }

  // continueAcrossMeasures
  const destinationAbs = addRational(startAbs.absolute.absolute, delta);
  if (isNegativeRational(destinationAbs)) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_DESTINATION_OUT_OF_RANGE,
        "error",
        "Destination is before the beginning of the score"
      )
    );
    return failShift(diagnostics);
  }

  const converted = convertAbsoluteRationalToGlobalPosition(
    { absolute: destinationAbs },
    topology
  );
  diagnostics.push(...converted.diagnostics);
  if (!converted.ok || !converted.position) {
    if (
      !diagnostics.some(
        (d) =>
          d.code ===
          TIMELINE_DIAGNOSTIC_CODES.TIMELINE_DESTINATION_OUT_OF_RANGE
      )
    ) {
      diagnostics.push(
        timelineDiagnostic(
          TIMELINE_DIAGNOSTIC_CODES.TIMELINE_DESTINATION_OUT_OF_RANGE,
          "error",
          "Destination is beyond the end of the score"
        )
      );
    }
    return failShift(diagnostics);
  }
  return okShift(converted.position, diagnostics);
}

/**
 * Shift a staff/time anchor (or any GlobalRationalPosition-like value).
 */
export function shiftAnchorAcrossTopology(
  anchor: GlobalRationalPosition | Pick<StaffPositionAnchor, "measureId" | "position">,
  delta: Rational,
  topology: TimelineDurationTopology,
  policy: TimelineOverflowPolicy
): TimelineShiftResult {
  const start: GlobalRationalPosition = {
    measureId: anchor.measureId,
    position: "position" in anchor ? anchor.position : zeroOffset(),
  };
  return resolveDestinationFromRelativeOffset(start, delta, topology, policy);
}

/**
 * Validate that an entity with onset + duration fits inside its onset measure
 * (reject overflow into later measures). Used for note-end validation.
 */
export function validateEntityFitsMeasure(
  onset: GlobalRationalPosition,
  entityDuration: Rational,
  topology: TimelineDurationTopology
): TimelineFitResult {
  const diagnostics: TimelineDiagnostic[] = [];
  const dur = assertExactRational(entityDuration, "entityDuration", diagnostics);
  const pos = assertExactRational(onset.position, "onset.position", diagnostics);
  if (!dur || !pos) {
    return {
      ok: false,
      fitsInMeasure: false,
      overflow: null,
      diagnostics: Object.freeze(diagnostics),
    };
  }
  if (isNegativeRational(dur) || isNegativeRational(pos)) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_POSITION_INVALID,
        "error",
        "Onset/duration cannot be negative"
      )
    );
    return {
      ok: false,
      fitsInMeasure: false,
      overflow: null,
      diagnostics: Object.freeze(diagnostics),
    };
  }

  const entry = findEntry(topology, onset.measureId);
  if (!entry) {
    diagnostics.push(
      timelineDiagnostic(
        TIMELINE_DIAGNOSTIC_CODES.TIMELINE_MEASURE_NOT_FOUND,
        "error",
        `Measure "${onset.measureId}" not found`,
        [String(onset.measureId)]
      )
    );
    return {
      ok: false,
      fitsInMeasure: false,
      overflow: null,
      diagnostics: Object.freeze(diagnostics),
    };
  }

  const end = addRational(pos, dur);
  const cmp = compareRational(end, entry.duration);
  if (cmp <= 0) {
    // End exactly at measure boundary is allowed (entity fills to barline).
    return {
      ok: true,
      fitsInMeasure: true,
      overflow: null,
      diagnostics: Object.freeze(diagnostics),
    };
  }

  const overflow = subtractRational(end, entry.duration);
  diagnostics.push(
    timelineDiagnostic(
      TIMELINE_DIAGNOSTIC_CODES.TIMELINE_ENTITY_DOES_NOT_FIT,
      "error",
      "Entity duration does not fit in the onset measure",
      [String(onset.measureId)]
    )
  );
  return {
    ok: false,
    fitsInMeasure: false,
    overflow: Object.freeze({ ...overflow }),
    diagnostics: Object.freeze(diagnostics),
  };
}

/**
 * True when a Rational (or nested result) uses only integer num/den —
 * used by tests to assert no float leakage in canonical outputs.
 */
export function isCanonicalExactRational(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const r = value as Rational;
  return isExactIntegerRational(r);
}
