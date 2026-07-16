/**
 * Phase 3F.2 — Pure planner for atomic single-measure insertion.
 * Does not mutate state. Rejected plans return diagnostics only.
 *
 * ID minting happens only when building an executable plan (execute path).
 * Validation-only checks never touch EditingIdFactory.
 */

import {
  legacyMeasureBeats,
  measureDurationFromTimeSignature,
  type EffectiveMeterMap,
} from "@/lib/orchestralScore/position/measureDuration";
import {
  isNegativeRational,
  isZeroRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type {
  InstrumentId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import type { Rational, TimeSignature } from "@/types/scorePosition";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import {
  STRUCTURAL_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { createStructuralMeasureIdFactory } from "./measureIdentity";
import { resolveMeasureDuration } from "./measureDurationPolicy";
import {
  findTopologyMeasure,
  snapshotMeasureTopology,
  validateMeasureTopology,
  validateStructuralInsertionPoint,
} from "./measureTopology";
import {
  normalizeStructuralEditChangeSet,
  structuralChangeSetFromPlan,
} from "./structuralChangeSet";
import { normalizeStructuralEditPlan } from "./structuralPlan";
import type {
  MeasureDurationSpec,
  MeasureTopologySnapshot,
  StructuralEditChangeSet,
  StructuralEditPlan,
  StructuralInsertionPoint,
  StructuralTimelineRemapEntry,
} from "./types";

export type InsertMeasureMeterPolicy =
  | "inheritPrevious"
  | "inheritNext"
  | "explicit";

export type InsertMeasureCommandPayloadV1 = {
  insertionPoint: StructuralInsertionPoint;
  durationSpec: MeasureDurationSpec;
  meterPolicy: InsertMeasureMeterPolicy;
  explicitMeter?: { numerator: number; denominator: number };
};

export type PlannedMeterEvent = {
  /** Contiguous order index after insertion (legacy mN target). */
  order: number;
  numerator: number;
  denominator: number;
  /** Deterministic id minted during planning when idFactory is supplied. */
  eventId: string;
  role: "inserted" | "restore";
};

export type InsertMeasurePlanDetails = {
  insertOrder: number;
  createdMeasureId: MeasureId;
  newMeasure: MeasureDefinition;
  resolvedDuration: Rational;
  resolvedTimeSignature: TimeSignature | null;
  pickup: boolean;
  durationBeats: number;
  meterEventsToCreate: readonly PlannedMeterEvent[];
  meterTopologyChanged: boolean;
  previousOrdersByMeasureId: Readonly<Record<string, number>>;
  nextOrdersByMeasureId: Readonly<Record<string, number>>;
  instrumentIds: readonly InstrumentId[];
  staffIds: readonly StaffId[];
};

export type StructuralEditPlanResult =
  | {
      ok: true;
      plan: StructuralEditPlan;
      changeSet: StructuralEditChangeSet;
      details: InsertMeasurePlanDetails;
      diagnostics: readonly StructuralEditDiagnostic[];
    }
  | {
      ok: false;
      plan: null;
      changeSet: null;
      details: null;
      diagnostics: readonly StructuralEditDiagnostic[];
    };

type ResolvedInsertContext = {
  diagnostics: StructuralEditDiagnostic[];
  topology: MeasureTopologySnapshot;
  insertOrder: number;
  previousId?: MeasureId;
  nextId?: MeasureId;
  inheritedMeter: TimeSignature;
  duration: Rational;
  resolvedTimeSignature: TimeSignature;
  pickup: boolean;
  prevEffective: TimeSignature;
  followingEffective: TimeSignature | null;
};

function isPositiveInt(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n > 0;
}

function rationalToQuarterBeats(duration: Rational): number {
  const n = normalizeRational(duration);
  return (n.numerator * 4) / n.denominator;
}

function metersEqual(
  a: TimeSignature | null | undefined,
  b: TimeSignature | null | undefined
): boolean {
  if (!a || !b) return false;
  return a.numerator === b.numerator && a.denominator === b.denominator;
}

function resolveInsertOrder(
  point: StructuralInsertionPoint,
  topology: MeasureTopologySnapshot
): number | null {
  const sorted = [...topology.measures].sort((a, b) => a.order - b.order);
  if (point.position === "start") return 0;
  if (point.position === "end") {
    return sorted.length === 0 ? 0 : sorted[sorted.length - 1]!.order + 1;
  }
  if (point.position === "before" || point.position === "after") {
    const target = findTopologyMeasure(topology, point.measureId);
    if (!target) return null;
    return point.position === "before" ? target.order : target.order + 1;
  }
  return null;
}

function neighborIds(
  topology: MeasureTopologySnapshot,
  insertOrder: number
): { previousId?: MeasureId; nextId?: MeasureId } {
  const sorted = [...topology.measures].sort((a, b) => a.order - b.order);
  let previousId: MeasureId | undefined;
  let nextId: MeasureId | undefined;
  for (const m of sorted) {
    if (m.order < insertOrder) previousId = m.measureId;
    if (m.order >= insertOrder && nextId === undefined) nextId = m.measureId;
  }
  return { previousId, nextId };
}

function effectiveMeterForMeasure(
  measureId: MeasureId | undefined,
  topology: MeasureTopologySnapshot,
  meterMap: EffectiveMeterMap | undefined,
  fallback: TimeSignature
): TimeSignature {
  if (!measureId) return fallback;
  if (meterMap?.has(measureId)) return meterMap.get(measureId)!;
  const entry = findTopologyMeasure(topology, measureId);
  if (entry?.timeSignature) return entry.timeSignature;
  return fallback;
}

function resolveInheritedMeter(input: {
  policy: InsertMeasureMeterPolicy;
  explicitMeter?: { numerator: number; denominator: number };
  previousId?: MeasureId;
  nextId?: MeasureId;
  topology: MeasureTopologySnapshot;
  meterMap?: EffectiveMeterMap;
  fallback: TimeSignature;
  diagnostics: StructuralEditDiagnostic[];
}): TimeSignature | null {
  if (input.policy === "explicit") {
    const m = input.explicitMeter;
    if (
      !m ||
      !isPositiveInt(m.numerator) ||
      !isPositiveInt(m.denominator)
    ) {
      input.diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_METER_INVALID,
          "error",
          "explicit meterPolicy requires positive integer explicitMeter"
        )
      );
      return null;
    }
    return { numerator: m.numerator, denominator: m.denominator };
  }

  if (input.policy === "inheritPrevious") {
    return effectiveMeterForMeasure(
      input.previousId,
      input.topology,
      input.meterMap,
      input.fallback
    );
  }

  return effectiveMeterForMeasure(
    input.nextId,
    input.topology,
    input.meterMap,
    input.fallback
  );
}

function resolveInsertContext(input: {
  state: {
    timeline?: { measures: readonly MeasureDefinition[] };
    retiredMeasureIds?: readonly MeasureId[];
  };
  command: {
    payload: InsertMeasureCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    meterMap?: EffectiveMeterMap;
    defaultTimeSignature?: TimeSignature;
  };
}):
  | ResolvedInsertContext
  | { ok: false; diagnostics: StructuralEditDiagnostic[] } {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const fallbackTs = input.context.defaultTimeSignature ?? {
    numerator: 4,
    denominator: 4,
  };

  if (
    input.command.expectedRevision !== undefined &&
    input.command.expectedRevision !== input.context.currentRevision
  ) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_REVISION_CONFLICT,
        "error",
        `expectedRevision ${String(input.command.expectedRevision)} does not match current revision ${String(input.context.currentRevision)}`
      )
    );
    return { ok: false, diagnostics };
  }

  const measures = (input.state.timeline?.measures ?? []).map((m) => ({
    measureId: m.id,
    order: m.order,
    implicit: m.implicit,
    timeSignature: m.timeSignature,
  }));
  const topology = snapshotMeasureTopology(
    measures,
    input.state.retiredMeasureIds ?? []
  );

  const topologyValidation = validateMeasureTopology(topology);
  diagnostics.push(...topologyValidation.diagnostics);
  if (!topologyValidation.ok) {
    return { ok: false, diagnostics };
  }

  const pointValidation = validateStructuralInsertionPoint(
    input.command.payload.insertionPoint,
    topology
  );
  diagnostics.push(...pointValidation.diagnostics);
  if (!pointValidation.ok) {
    return { ok: false, diagnostics };
  }

  const insertOrder = resolveInsertOrder(
    input.command.payload.insertionPoint,
    topology
  );
  if (insertOrder === null) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_INSERTION_POINT_INVALID,
        "error",
        "Could not resolve insertion order"
      )
    );
    return { ok: false, diagnostics };
  }

  const { previousId, nextId } = neighborIds(topology, insertOrder);
  const payload = input.command.payload;

  const inheritedMeter = resolveInheritedMeter({
    policy: payload.meterPolicy,
    explicitMeter: payload.explicitMeter,
    previousId,
    nextId,
    topology,
    meterMap: input.context.meterMap,
    fallback: fallbackTs,
    diagnostics,
  });
  if (!inheritedMeter) {
    return { ok: false, diagnostics };
  }

  let durationSpec: MeasureDurationSpec = payload.durationSpec;
  if (durationSpec.type === "inherit") {
    durationSpec = {
      type: "meter",
      numerator: inheritedMeter.numerator,
      denominator: inheritedMeter.denominator,
    };
  }

  if (
    payload.durationSpec.type === "explicit" &&
    payload.durationSpec.pickup === true
  ) {
    // ok — pickup requires explicit duration (already present)
  }

  const referenceId =
    payload.meterPolicy === "inheritNext" ? nextId : previousId;
  const durationResult = resolveMeasureDuration({
    spec: durationSpec,
    referenceMeasureId: referenceId,
    topology,
    meterMap: input.context.meterMap,
    defaultTimeSignature: inheritedMeter,
  });
  diagnostics.push(...durationResult.diagnostics);
  if (!durationResult.ok || !durationResult.duration) {
    return { ok: false, diagnostics };
  }

  if (
    isNegativeRational(durationResult.duration) ||
    isZeroRational(durationResult.duration)
  ) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_DURATION_INVALID,
        "error",
        "Resolved measure duration must be strictly positive"
      )
    );
    return { ok: false, diagnostics };
  }

  const resolvedTimeSignature =
    durationResult.timeSignature ?? inheritedMeter;

  const prevEffective = effectiveMeterForMeasure(
    previousId,
    topology,
    input.context.meterMap,
    fallbackTs
  );
  const followingEffective = nextId
    ? effectiveMeterForMeasure(
        nextId,
        topology,
        input.context.meterMap,
        fallbackTs
      )
    : null;

  return {
    diagnostics,
    topology,
    insertOrder,
    previousId,
    nextId,
    inheritedMeter,
    duration: durationResult.duration,
    resolvedTimeSignature,
    pickup: durationResult.pickup,
    prevEffective,
    followingEffective,
  };
}

/**
 * Validation-only insert checks. Does not mint IDs or call idFactory.
 */
export function validateInsertMeasurePlan(input: {
  state: {
    timeline?: { measures: readonly MeasureDefinition[] };
    retiredMeasureIds?: readonly MeasureId[];
  };
  command: {
    payload: InsertMeasureCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    meterMap?: EffectiveMeterMap;
    defaultTimeSignature?: TimeSignature;
  };
}): { ok: boolean; diagnostics: readonly StructuralEditDiagnostic[] } {
  const resolved = resolveInsertContext(input);
  if ("ok" in resolved) {
    return { ok: false, diagnostics: resolved.diagnostics };
  }
  return {
    ok: !resolved.diagnostics.some((d) => d.severity === "error"),
    diagnostics: resolved.diagnostics,
  };
}

/**
 * Plan a single empty measure insertion. Pure — does not mutate inputs.
 * Mints MeasureId / meter event IDs via context.idFactory (execute path only).
 */
export function planInsertMeasure(input: {
  state: {
    timeline?: { measures: readonly MeasureDefinition[] };
    retiredMeasureIds?: readonly MeasureId[];
  };
  command: {
    payload: InsertMeasureCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory: EditingIdFactory;
    currentRevision: number;
    instrumentIds?: readonly InstrumentId[];
    staffIds?: readonly StaffId[];
    meterMap?: EffectiveMeterMap;
    defaultTimeSignature?: TimeSignature;
  };
}): StructuralEditPlanResult {
  const resolved = resolveInsertContext(input);
  if ("ok" in resolved) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics: resolved.diagnostics,
    };
  }

  const {
    diagnostics,
    topology,
    insertOrder,
    resolvedTimeSignature,
    duration,
    pickup,
    prevEffective,
    followingEffective,
  } = resolved;

  const measureIdFactory = createStructuralMeasureIdFactory(
    input.context.idFactory
  );
  const createdMeasureId = measureIdFactory.nextMeasureId();

  const liveIds = new Set(topology.measures.map((m) => String(m.measureId)));
  if (liveIds.has(String(createdMeasureId))) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_ID_DUPLICATE,
        "error",
        `Generated measure ID "${createdMeasureId}" already exists`,
        [String(createdMeasureId)]
      )
    );
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics,
    };
  }

  const newMeasure: MeasureDefinition = {
    id: createdMeasureId,
    order: insertOrder,
    implicit: pickup,
    timeSignature: {
      numerator: resolvedTimeSignature.numerator,
      denominator: resolvedTimeSignature.denominator,
    },
  };

  const previousOrdersByMeasureId: Record<string, number> = {};
  const nextOrdersByMeasureId: Record<string, number> = {};
  const reordered: MeasureId[] = [];
  for (const m of topology.measures) {
    previousOrdersByMeasureId[String(m.measureId)] = m.order;
    const nextOrder = m.order >= insertOrder ? m.order + 1 : m.order;
    nextOrdersByMeasureId[String(m.measureId)] = nextOrder;
    if (nextOrder !== m.order) reordered.push(m.measureId);
  }
  nextOrdersByMeasureId[String(createdMeasureId)] = insertOrder;

  const meterEventsToCreate: PlannedMeterEvent[] = [];
  let meterTopologyChanged = false;

  if (!metersEqual(resolvedTimeSignature, prevEffective)) {
    meterEventsToCreate.push({
      order: insertOrder,
      numerator: resolvedTimeSignature.numerator,
      denominator: resolvedTimeSignature.denominator,
      eventId: `meter-${String(input.context.idFactory.nextCommandId())}`,
      role: "inserted",
    });
    meterTopologyChanged = true;
  }

  // When the inserted meter would leak into the following measure that
  // previously shared the preceding effective meter, restore it.
  if (
    followingEffective &&
    !metersEqual(resolvedTimeSignature, followingEffective) &&
    metersEqual(followingEffective, prevEffective)
  ) {
    meterEventsToCreate.push({
      order: insertOrder + 1,
      numerator: followingEffective.numerator,
      denominator: followingEffective.denominator,
      eventId: `meter-${String(input.context.idFactory.nextCommandId())}`,
      role: "restore",
    });
    meterTopologyChanged = true;
  }

  const timelineRemap: StructuralTimelineRemapEntry[] = topology.measures.map(
    (m) => ({
      entityType: "measure",
      entityId: String(m.measureId),
      sourceMeasureId: m.measureId,
      sourcePosition: normalizeRational({ numerator: 0, denominator: 1 }),
      destinationMeasureId: m.measureId,
      destinationPosition: normalizeRational({ numerator: 0, denominator: 1 }),
      action: "preserve" as const,
    })
  );

  const normalized = normalizeStructuralEditPlan({
    kind: "insertMeasure",
    affectedMeasureIds: [
      ...topology.measures.map((m) => m.measureId),
      createdMeasureId,
    ],
    createdMeasureIds: [createdMeasureId],
    removedMeasureIds: [],
    measureIdMap: Object.fromEntries(
      topology.measures.map((m) => [String(m.measureId), m.measureId])
    ),
    timelineRemap,
    diagnostics,
  });

  if (!normalized.ok || !normalized.plan) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics: normalized.diagnostics,
    };
  }

  const instrumentIds = input.context.instrumentIds ?? [];
  const staffIds = input.context.staffIds ?? [];

  const changeSet = normalizeStructuralEditChangeSet({
    ...structuralChangeSetFromPlan(normalized.plan, {
      meterTopologyChanged,
      relationSpanRemapRequired: false,
    }),
    instrumentIds,
    staffIds,
    reorderedMeasureIds: reordered,
    createdMeasureIds: [createdMeasureId],
    affectedMeasureRange: [createdMeasureId, ...reordered],
    timelineTopologyChanged: true,
    meterTopologyChanged,
    relationSpanRemapRequired: false,
    systemTopologyInvalidationRequired: true,
  });

  const details: InsertMeasurePlanDetails = Object.freeze({
    insertOrder,
    createdMeasureId,
    newMeasure: Object.freeze({ ...newMeasure }),
    resolvedDuration: duration,
    resolvedTimeSignature: Object.freeze({ ...resolvedTimeSignature }),
    pickup,
    durationBeats: rationalToQuarterBeats(duration),
    meterEventsToCreate: Object.freeze(
      meterEventsToCreate.map((e) => Object.freeze({ ...e }))
    ),
    meterTopologyChanged,
    previousOrdersByMeasureId: Object.freeze({ ...previousOrdersByMeasureId }),
    nextOrdersByMeasureId: Object.freeze({ ...nextOrdersByMeasureId }),
    instrumentIds: Object.freeze([...instrumentIds]),
    staffIds: Object.freeze([...staffIds]),
  });

  return {
    ok: true,
    plan: normalized.plan,
    changeSet,
    details,
    diagnostics: Object.freeze([...normalized.diagnostics]),
  };
}

/** Exported for tests — beat length of a time signature. */
export function insertMeasureDurationBeats(ts: TimeSignature): number {
  return legacyMeasureBeats(ts);
}

/** Exported for tests — whole-note duration helper. */
export function insertMeasureWholeNoteDuration(ts: TimeSignature): Rational {
  return measureDurationFromTimeSignature(ts);
}
