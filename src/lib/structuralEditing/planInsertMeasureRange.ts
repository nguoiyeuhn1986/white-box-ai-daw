/**
 * Phase 3F.6 — Pure planner for atomic multi-measure insertion.
 * One transaction regardless of count. No canonical rests.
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
import type { TimeSignature } from "@/types/scorePosition";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import {
  STRUCTURAL_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { MEASURE_RANGE_DIAGNOSTIC_CODES } from "./measureRangeDiagnostics";
import { createStructuralMeasureIdFactory } from "./measureIdentity";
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
  MeasureTopologySnapshot,
  StructuralEditChangeSet,
  StructuralEditPlan,
  StructuralInsertionPoint,
  StructuralTimelineRemapEntry,
} from "./types";
import type { PlannedMeterEvent } from "./planInsertMeasure";

/** Conservative safety cap per INSERT_MEASURE_RANGE_V1 command. */
export const MAX_INSERT_MEASURE_RANGE_COUNT = 64;

export type InsertMeasureRangeMeterTemplate =
  | { type: "inherit" }
  | {
      type: "explicit";
      meters: readonly { numerator: number; denominator: number }[];
    };

export type InsertMeasureRangeCommandPayloadV1 = {
  insertionPoint: StructuralInsertionPoint;
  count: number;
  meterTemplate: InsertMeasureRangeMeterTemplate;
};

export type InsertedMeasurePlan = {
  measureId: MeasureId;
  order: number;
  timeSignature: TimeSignature;
  durationBeats: number;
  newMeasure: MeasureDefinition;
};

export type InsertMeasureRangePlanDetails = {
  insertOrder: number;
  count: number;
  createdMeasureIds: readonly MeasureId[];
  inserted: readonly InsertedMeasurePlan[];
  totalDurationBeats: number;
  meterEventsToCreate: readonly PlannedMeterEvent[];
  meterTopologyChanged: boolean;
  previousOrdersByMeasureId: Readonly<Record<string, number>>;
  nextOrdersByMeasureId: Readonly<Record<string, number>>;
  instrumentIds: readonly InstrumentId[];
  staffIds: readonly StaffId[];
};

export type InsertMeasureRangePlanResult =
  | {
      ok: true;
      plan: StructuralEditPlan;
      changeSet: StructuralEditChangeSet;
      details: InsertMeasureRangePlanDetails;
      diagnostics: readonly StructuralEditDiagnostic[];
    }
  | {
      ok: false;
      plan: null;
      changeSet: null;
      details: null;
      diagnostics: readonly StructuralEditDiagnostic[];
    };

function isPositiveInt(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n > 0;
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

function resolveMetersForRange(input: {
  template: InsertMeasureRangeMeterTemplate;
  count: number;
  previousId?: MeasureId;
  nextId?: MeasureId;
  topology: MeasureTopologySnapshot;
  meterMap?: EffectiveMeterMap;
  fallback: TimeSignature;
  diagnostics: StructuralEditDiagnostic[];
}): TimeSignature[] | null {
  if (input.template.type === "inherit") {
    const inherited = effectiveMeterForMeasure(
      input.previousId ?? input.nextId,
      input.topology,
      input.meterMap,
      input.fallback
    );
    return Array.from({ length: input.count }, () => ({ ...inherited }));
  }

  const meters = input.template.meters;
  if (!Array.isArray(meters) || meters.length !== input.count) {
    input.diagnostics.push(
      structuralDiagnostic(
        MEASURE_RANGE_DIAGNOSTIC_CODES.INSERT_RANGE_METER_TEMPLATE_INVALID,
        "error",
        `explicit meter template length ${String(meters?.length)} must equal count ${input.count}`
      )
    );
    return null;
  }

  const resolved: TimeSignature[] = [];
  for (let i = 0; i < meters.length; i += 1) {
    const m = meters[i]!;
    if (!isPositiveInt(m.numerator) || !isPositiveInt(m.denominator)) {
      input.diagnostics.push(
        structuralDiagnostic(
          MEASURE_RANGE_DIAGNOSTIC_CODES.INSERT_RANGE_METER_TEMPLATE_INVALID,
          "error",
          `Invalid meter at template index ${i}`
        )
      );
      return null;
    }
    resolved.push({ numerator: m.numerator, denominator: m.denominator });
  }
  return resolved;
}

export function validateInsertMeasureRangePlan(input: {
  state: {
    timeline?: { measures: readonly MeasureDefinition[] };
    retiredMeasureIds?: readonly MeasureId[];
  };
  command: {
    payload: InsertMeasureRangeCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    meterMap?: EffectiveMeterMap;
    defaultTimeSignature?: TimeSignature;
  };
}): { ok: boolean; diagnostics: readonly StructuralEditDiagnostic[] } {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const fallbackTs = input.context.defaultTimeSignature ?? {
    numerator: 4,
    denominator: 4,
  };
  const payload = input.command.payload;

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

  if (!isPositiveInt(payload.count)) {
    diagnostics.push(
      structuralDiagnostic(
        MEASURE_RANGE_DIAGNOSTIC_CODES.INSERT_RANGE_COUNT_INVALID,
        "error",
        `Insert range count must be a positive integer (got ${String(payload.count)})`
      )
    );
    return { ok: false, diagnostics };
  }

  if (payload.count > MAX_INSERT_MEASURE_RANGE_COUNT) {
    diagnostics.push(
      structuralDiagnostic(
        MEASURE_RANGE_DIAGNOSTIC_CODES.INSERT_RANGE_COUNT_EXCEEDED,
        "error",
        `Insert range count ${payload.count} exceeds maximum ${MAX_INSERT_MEASURE_RANGE_COUNT}`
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
    payload.insertionPoint,
    topology
  );
  diagnostics.push(...pointValidation.diagnostics);
  if (!pointValidation.ok) {
    return { ok: false, diagnostics };
  }

  const insertOrder = resolveInsertOrder(payload.insertionPoint, topology);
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
  const meters = resolveMetersForRange({
    template: payload.meterTemplate,
    count: payload.count,
    previousId,
    nextId,
    topology,
    meterMap: input.context.meterMap,
    fallback: fallbackTs,
    diagnostics,
  });
  if (!meters) {
    return { ok: false, diagnostics };
  }

  return {
    ok: !diagnostics.some((d) => d.severity === "error"),
    diagnostics,
  };
}

/**
 * Plan insertion of `count` empty measures at one insertion point.
 */
export function planInsertMeasureRange(input: {
  state: {
    timeline?: { measures: readonly MeasureDefinition[] };
    retiredMeasureIds?: readonly MeasureId[];
  };
  command: {
    payload: InsertMeasureRangeCommandPayloadV1;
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
}): InsertMeasureRangePlanResult {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const fallbackTs = input.context.defaultTimeSignature ?? {
    numerator: 4,
    denominator: 4,
  };
  const payload = input.command.payload;

  const validated = validateInsertMeasureRangePlan({
    state: input.state,
    command: input.command,
    context: {
      currentRevision: input.context.currentRevision,
      meterMap: input.context.meterMap,
      defaultTimeSignature: input.context.defaultTimeSignature,
    },
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics,
    };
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
  const insertOrder = resolveInsertOrder(payload.insertionPoint, topology)!;
  const { previousId, nextId } = neighborIds(topology, insertOrder);
  const meters = resolveMetersForRange({
    template: payload.meterTemplate,
    count: payload.count,
    previousId,
    nextId,
    topology,
    meterMap: input.context.meterMap,
    fallback: fallbackTs,
    diagnostics,
  });
  if (!meters) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics,
    };
  }

  for (const ts of meters) {
    const duration = measureDurationFromTimeSignature(ts);
    if (isNegativeRational(duration) || isZeroRational(duration)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_DURATION_INVALID,
          "error",
          "Resolved measure duration must be strictly positive"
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
  }

  const measureIdFactory = createStructuralMeasureIdFactory(
    input.context.idFactory
  );
  const liveIds = new Set(topology.measures.map((m) => String(m.measureId)));
  const createdMeasureIds: MeasureId[] = [];
  const inserted: InsertedMeasurePlan[] = [];
  let totalDurationBeats = 0;

  for (let i = 0; i < payload.count; i += 1) {
    const createdMeasureId = measureIdFactory.nextMeasureId();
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
    liveIds.add(String(createdMeasureId));
    const ts = meters[i]!;
    const durationBeats = legacyMeasureBeats(ts);
    totalDurationBeats += durationBeats;
    const order = insertOrder + i;
    const newMeasure: MeasureDefinition = {
      id: createdMeasureId,
      order,
      implicit: false,
      timeSignature: { ...ts },
    };
    createdMeasureIds.push(createdMeasureId);
    inserted.push({
      measureId: createdMeasureId,
      order,
      timeSignature: { ...ts },
      durationBeats,
      newMeasure,
    });
  }

  const previousOrdersByMeasureId: Record<string, number> = {};
  const nextOrdersByMeasureId: Record<string, number> = {};
  const reordered: MeasureId[] = [];
  for (const m of topology.measures) {
    previousOrdersByMeasureId[String(m.measureId)] = m.order;
    const nextOrder =
      m.order >= insertOrder ? m.order + payload.count : m.order;
    nextOrdersByMeasureId[String(m.measureId)] = nextOrder;
    if (nextOrder !== m.order) reordered.push(m.measureId);
  }
  for (const item of inserted) {
    nextOrdersByMeasureId[String(item.measureId)] = item.order;
  }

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

  const meterEventsToCreate: PlannedMeterEvent[] = [];
  let meterTopologyChanged = false;
  let runningEffective = prevEffective;

  for (let i = 0; i < inserted.length; i += 1) {
    const item = inserted[i]!;
    if (!metersEqual(item.timeSignature, runningEffective)) {
      meterEventsToCreate.push({
        order: item.order,
        numerator: item.timeSignature.numerator,
        denominator: item.timeSignature.denominator,
        eventId: `meter-${String(input.context.idFactory.nextCommandId())}`,
        role: "inserted",
      });
      meterTopologyChanged = true;
      runningEffective = item.timeSignature;
    }
  }

  // Restore following measure meter when the inserted block would leak a
  // different effective meter into a neighbor that previously matched prev.
  if (
    followingEffective &&
    !metersEqual(runningEffective, followingEffective) &&
    metersEqual(followingEffective, prevEffective)
  ) {
    meterEventsToCreate.push({
      order: insertOrder + payload.count,
      numerator: followingEffective.numerator,
      denominator: followingEffective.denominator,
      eventId: `meter-${String(input.context.idFactory.nextCommandId())}`,
      role: "restore",
    });
    meterTopologyChanged = true;
  } else if (
    followingEffective &&
    !metersEqual(runningEffective, followingEffective)
  ) {
    // Following already differs from the new block's trailing meter — if it
    // also differed from prevEffective it already has its own event; when the
    // block ends with a meter equal to following, no restore is needed.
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
    kind: "insertMeasureRange",
    affectedMeasureIds: [
      ...topology.measures.map((m) => m.measureId),
      ...createdMeasureIds,
    ],
    createdMeasureIds,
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
    createdMeasureIds,
    affectedMeasureRange: [...createdMeasureIds, ...reordered],
    timelineTopologyChanged: true,
    meterTopologyChanged,
    relationSpanRemapRequired: false,
    systemTopologyInvalidationRequired: true,
  });

  const details: InsertMeasureRangePlanDetails = Object.freeze({
    insertOrder,
    count: payload.count,
    createdMeasureIds: Object.freeze([...createdMeasureIds]),
    inserted: Object.freeze(
      inserted.map((item) =>
        Object.freeze({
          ...item,
          timeSignature: Object.freeze({ ...item.timeSignature }),
          newMeasure: Object.freeze({ ...item.newMeasure }),
        })
      )
    ),
    totalDurationBeats,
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
