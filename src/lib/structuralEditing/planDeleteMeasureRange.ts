/**
 * Phase 3F.6 — Pure planner for atomic contiguous measure-range deletion.
 * One unsafe dependency rejects the entire range (no partial delete).
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  getEffectiveTimeSignatureAt,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
} from "@/types/orchestralScore";
import type { KeySignatureMode } from "@/types/scoreEvents";
import {
  DELETE_MEASURE_DIAGNOSTIC_CODES,
  STRUCTURAL_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { MEASURE_RANGE_DIAGNOSTIC_CODES } from "./measureRangeDiagnostics";
import {
  analyzeMeasureRangeDeletion,
  isMeasureRangeDeletionAnalysis,
  type MeasureRangeDeletionAnalysis,
} from "./analyzeMeasureRangeDeletion";
import {
  normalizeStructuralEditChangeSet,
  structuralChangeSetFromPlan,
} from "./structuralChangeSet";
import { normalizeStructuralEditPlan } from "./structuralPlan";
import type {
  StructuralEditChangeSet,
  StructuralEditPlan,
  StructuralMeasureRange,
  StructuralTimelineRemapEntry,
} from "./types";
import type { PlannedMeterEvent } from "./planInsertMeasure";
import type {
  DeleteMeasureContentPolicy,
  DeleteMeasureSpanPolicy,
  PlannedScoreEventRestore,
  PlannedSpanRemap,
} from "./planDeleteMeasure";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

export type DeleteMeasureRangeCommandPayloadV1 = {
  range: StructuralMeasureRange;
  contentPolicy: DeleteMeasureContentPolicy;
  spanPolicy: DeleteMeasureSpanPolicy;
};

export type DeleteMeasureRangePlanDetails = {
  startOrder: number;
  endOrder: number;
  removeCount: number;
  removedMeasureIds: readonly MeasureId[];
  totalDurationBeats: number;
  contentPolicy: DeleteMeasureContentPolicy;
  spanPolicy: DeleteMeasureSpanPolicy;
  noteIdsToDelete: readonly NoteId[];
  previousOrdersByMeasureId: Readonly<Record<string, number>>;
  nextOrdersByMeasureId: Readonly<Record<string, number>>;
  scoreEventIdsToRemove: readonly string[];
  eventRestores: readonly PlannedScoreEventRestore[];
  meterEventsToCreate: readonly PlannedMeterEvent[];
  meterTopologyChanged: boolean;
  spanRemaps: readonly PlannedSpanRemap[];
  markIdsToRemove: readonly string[];
  relationIdsExpected: readonly string[];
  instrumentIds: readonly InstrumentId[];
  staffIds: readonly StaffId[];
  analysis: MeasureRangeDeletionAnalysis;
  /** Surviving ordered measure IDs after deletion (for UI focus). */
  survivingMeasureIds: readonly MeasureId[];
  previousOrderedMeasureIds: readonly MeasureId[];
};

export type DeleteMeasureRangePlanResult =
  | {
      ok: true;
      plan: StructuralEditPlan;
      changeSet: StructuralEditChangeSet;
      details: DeleteMeasureRangePlanDetails;
      diagnostics: readonly StructuralEditDiagnostic[];
    }
  | {
      ok: false;
      plan: null;
      changeSet: null;
      details: null;
      diagnostics: readonly StructuralEditDiagnostic[];
    };

function effectiveTempoAt(
  scoreEvents: CommandBusHistoryState["scoreEvents"],
  order: number
): { bpm: number; text?: string; eventId?: string } | null {
  let best: { bpm: number; text?: string; eventId?: string } | null = null;
  let bestIndex = -1;
  for (const event of scoreEvents.tempoEvents) {
    const idx = measureIndexFromId(event.position.measureId);
    if (idx > order) continue;
    if (typeof event.bpm !== "number" || !Number.isFinite(event.bpm)) continue;
    if (idx >= bestIndex) {
      bestIndex = idx;
      best = { bpm: event.bpm, text: event.text, eventId: event.id };
    }
  }
  return best;
}

function effectiveKeyAt(
  scoreEvents: CommandBusHistoryState["scoreEvents"],
  order: number
): { key: string; mode: KeySignatureMode; eventId?: string } | null {
  let best: { key: string; mode: KeySignatureMode; eventId?: string } | null =
    null;
  let bestIndex = -1;
  for (const event of scoreEvents.keySignatureEvents) {
    const idx = measureIndexFromId(event.position.measureId);
    if (idx > order) continue;
    if (idx >= bestIndex) {
      bestIndex = idx;
      best = { key: event.key, mode: event.mode, eventId: event.id };
    }
  }
  return best;
}

export function validateDeleteMeasureRangePlan(input: {
  state: Readonly<CommandBusHistoryState>;
  command: {
    payload: DeleteMeasureRangeCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    measureBeats?: number;
    meterMap?: EffectiveMeterMap;
  };
}): {
  ok: boolean;
  diagnostics: readonly StructuralEditDiagnostic[];
  analysis: MeasureRangeDeletionAnalysis | null;
} {
  const diagnostics: StructuralEditDiagnostic[] = [];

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
    return { ok: false, diagnostics, analysis: null };
  }

  const analyzed = analyzeMeasureRangeDeletion({
    state: input.state,
    range: input.command.payload.range,
    measureBeats: input.context.measureBeats,
    meterMap: input.context.meterMap,
  });

  if (!isMeasureRangeDeletionAnalysis(analyzed)) {
    diagnostics.push(...analyzed.diagnostics);
    return { ok: false, diagnostics, analysis: null };
  }

  diagnostics.push(...analyzed.diagnostics);

  if (analyzed.wouldEmptyScore) {
    return { ok: false, diagnostics, analysis: analyzed };
  }

  const { contentPolicy, spanPolicy } = input.command.payload;

  if (contentPolicy === "requireEmpty" && analyzed.hasCanonicalContent) {
    diagnostics.push(
      structuralDiagnostic(
        DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_NOT_EMPTY,
        "error",
        "requireEmpty rejected: range contains canonical musical content",
        [
          ...analyzed.noteIdsInside.map(String),
          ...analyzed.marksFullyInside.map((m) => m.entityId),
        ]
      )
    );
  }

  if (spanPolicy === "rejectCrossing") {
    for (const rel of analyzed.relationsCrossing) {
      diagnostics.push(
        structuralDiagnostic(
          MEASURE_RANGE_DIAGNOSTIC_CODES.DELETE_RANGE_UNSAFE,
          "error",
          `Crossing ${rel.entityType} "${rel.entityId}" rejected for range delete`,
          [rel.entityId]
        )
      );
    }
    for (const span of analyzed.spansCrossing) {
      diagnostics.push(
        structuralDiagnostic(
          MEASURE_RANGE_DIAGNOSTIC_CODES.DELETE_RANGE_UNSAFE,
          "error",
          `Crossing ${span.entityType} "${span.entityId}" rejected for range delete`,
          [span.entityId]
        )
      );
    }
  }

  const hasError = diagnostics.some((d) => d.severity === "error");
  return { ok: !hasError, diagnostics, analysis: analyzed };
}

export function planDeleteMeasureRange(input: {
  state: Readonly<CommandBusHistoryState>;
  command: {
    payload: DeleteMeasureRangeCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory: EditingIdFactory;
    currentRevision: number;
    measureBeats?: number;
    meterMap?: EffectiveMeterMap;
    instrumentIds?: readonly InstrumentId[];
    staffIds?: readonly StaffId[];
  };
}): DeleteMeasureRangePlanResult {
  const validated = validateDeleteMeasureRangePlan(input);
  if (!validated.ok || !validated.analysis) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics: validated.diagnostics,
    };
  }

  const analysis = validated.analysis;
  const diagnostics: StructuralEditDiagnostic[] = [...validated.diagnostics];
  const { contentPolicy, spanPolicy } = input.command.payload;
  const measures = input.state.timeline?.measures ?? [];
  const ordered = [...measures].sort((a, b) => a.order - b.order);
  const previousOrderedMeasureIds = ordered.map((m) => m.id);
  const removedSet = new Set(analysis.range.measureIds.map(String));

  const noteIdsToDelete =
    contentPolicy === "deleteContents" ? [...analysis.noteIdsInside] : [];

  const previousOrdersByMeasureId: Record<string, number> = {};
  const nextOrdersByMeasureId: Record<string, number> = {};
  const reordered: MeasureId[] = [];
  for (const m of measures) {
    previousOrdersByMeasureId[String(m.id)] = m.order;
    if (removedSet.has(String(m.id))) continue;
    const nextOrder =
      m.order > analysis.endOrder
        ? m.order - analysis.removeCount
        : m.order;
    nextOrdersByMeasureId[String(m.id)] = nextOrder;
    if (nextOrder !== m.order) reordered.push(m.id);
  }

  const survivingMeasureIds = ordered
    .filter((m) => !removedSet.has(String(m.id)))
    .map((m) => m.id);

  const replacementAfter =
    ordered.find((m) => m.order === analysis.endOrder + 1)?.id ??
    ordered.find((m) => m.order === analysis.startOrder - 1)?.id;

  const spanRemaps: PlannedSpanRemap[] = [];
  const markIdsToRemove: string[] = [];
  const relationIdsExpected: string[] = [];

  for (const rel of analysis.relationsFullyInside) {
    if (contentPolicy === "deleteContents") {
      spanRemaps.push({
        entityType: rel.entityType,
        entityId: rel.entityId,
        action: "remove",
      });
      relationIdsExpected.push(rel.entityId);
    }
  }

  for (const rel of analysis.relationsCrossing) {
    if (spanPolicy === "rejectCrossing") continue;
    spanRemaps.push({
      entityType: rel.entityType,
      entityId: rel.entityId,
      action: "remove",
    });
    relationIdsExpected.push(rel.entityId);
  }

  for (const mark of analysis.marksFullyInside) {
    if (contentPolicy === "deleteContents") {
      spanRemaps.push({
        entityType: mark.entityType,
        entityId: mark.entityId,
        action: "remove",
      });
      markIdsToRemove.push(mark.entityId);
    }
  }

  for (const span of analysis.spansCrossing) {
    if (spanPolicy === "rejectCrossing") continue;
    if (!replacementAfter) {
      diagnostics.push(
        structuralDiagnostic(
          MEASURE_RANGE_DIAGNOSTIC_CODES.DELETE_RANGE_UNSAFE,
          "error",
          `Cannot safely remap crossing ${span.entityType} "${span.entityId}"`,
          [span.entityId]
        )
      );
      continue;
    }
    spanRemaps.push({
      entityType: span.entityType,
      entityId: span.entityId,
      action: "remap",
      replacementMeasureId: replacementAfter,
    });
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics,
    };
  }

  const scoreEvents = input.state.scoreEvents;
  const scoreEventIdsToRemove = analysis.structuralEventsInRange.map(
    (e) => e.entityId
  );

  const eventRestores: PlannedScoreEventRestore[] = [];
  const meterEventsToCreate: PlannedMeterEvent[] = [];
  let meterTopologyChanged = scoreEventIdsToRemove.some((id) =>
    scoreEvents.timeSignatureEvents.some((e) => e.id === id)
  );

  const followingOrder = analysis.endOrder + 1;
  const hasFollowing = measures.some((m) => m.order === followingOrder);
  const collapseOrder = analysis.startOrder;

  if (hasFollowing) {
    const meterBefore = getEffectiveTimeSignatureAt(
      scoreEvents,
      Math.max(0, analysis.startOrder - 1),
      0,
      "4/4"
    );
    const meterFollowing = getEffectiveTimeSignatureAt(
      scoreEvents,
      followingOrder,
      0,
      "4/4"
    );
    const followingNeedsRestore =
      meterFollowing.numerator !== meterBefore.numerator ||
      meterFollowing.denominator !== meterBefore.denominator;

    if (followingNeedsRestore) {
      const alreadyHasEventAtFollowing = scoreEvents.timeSignatureEvents.some(
        (e) => measureIndexFromId(e.position.measureId) === followingOrder
      );
      if (!alreadyHasEventAtFollowing) {
        meterEventsToCreate.push({
          order: collapseOrder,
          numerator: meterFollowing.numerator,
          denominator: meterFollowing.denominator,
          eventId: `meter-${String(input.context.idFactory.nextCommandId())}`,
          role: "restore",
        });
        meterTopologyChanged = true;
      }
    }

    const tempoFollowing = effectiveTempoAt(scoreEvents, followingOrder);
    const tempoBefore = effectiveTempoAt(
      scoreEvents,
      Math.max(0, analysis.startOrder - 1)
    );
    if (
      tempoFollowing &&
      (!tempoBefore || tempoBefore.bpm !== tempoFollowing.bpm)
    ) {
      const followingHasOwn = scoreEvents.tempoEvents.some(
        (e) => measureIndexFromId(e.position.measureId) === followingOrder
      );
      if (!followingHasOwn) {
        eventRestores.push({
          kind: "tempo",
          order: collapseOrder,
          eventId: `tempo-${String(input.context.idFactory.nextCommandId())}`,
          role: "restore",
          bpm: tempoFollowing.bpm,
          text: tempoFollowing.text,
        });
      }
    }

    const keyFollowing = effectiveKeyAt(scoreEvents, followingOrder);
    const keyBefore = effectiveKeyAt(
      scoreEvents,
      Math.max(0, analysis.startOrder - 1)
    );
    if (
      keyFollowing &&
      (!keyBefore ||
        keyBefore.key !== keyFollowing.key ||
        keyBefore.mode !== keyFollowing.mode)
    ) {
      const followingHasOwn = scoreEvents.keySignatureEvents.some(
        (e) => measureIndexFromId(e.position.measureId) === followingOrder
      );
      if (!followingHasOwn) {
        eventRestores.push({
          kind: "keySignature",
          order: collapseOrder,
          eventId: `key-${String(input.context.idFactory.nextCommandId())}`,
          role: "restore",
          key: keyFollowing.key,
          mode: keyFollowing.mode,
        });
      }
    }
  }

  const measureIdMap: Record<string, MeasureId | null> = {};
  for (const m of measures) {
    measureIdMap[String(m.id)] = removedSet.has(String(m.id)) ? null : m.id;
  }

  const timelineRemap: StructuralTimelineRemapEntry[] = measures.map((m) => ({
    entityType: "measure",
    entityId: String(m.id),
    sourceMeasureId: m.id,
    sourcePosition: normalizeRational({ numerator: 0, denominator: 1 }),
    destinationMeasureId: removedSet.has(String(m.id)) ? undefined : m.id,
    destinationPosition: normalizeRational({ numerator: 0, denominator: 1 }),
    action: removedSet.has(String(m.id)) ? ("remove" as const) : ("preserve" as const),
  }));

  const normalized = normalizeStructuralEditPlan({
    kind: "deleteMeasureRange",
    affectedMeasureIds: measures.map((m) => m.id),
    createdMeasureIds: [],
    removedMeasureIds: [...analysis.range.measureIds],
    measureIdMap,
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
      relationSpanRemapRequired: spanRemaps.some((r) => r.action === "remap"),
    }),
    instrumentIds,
    staffIds,
    reorderedMeasureIds: reordered,
    removedMeasureIds: [...analysis.range.measureIds],
    affectedMeasureRange: [...analysis.range.measureIds, ...reordered],
    timelineTopologyChanged: true,
    meterTopologyChanged,
    relationSpanRemapRequired: spanRemaps.some((r) => r.action === "remap"),
    systemTopologyInvalidationRequired: true,
  });

  const details: DeleteMeasureRangePlanDetails = Object.freeze({
    startOrder: analysis.startOrder,
    endOrder: analysis.endOrder,
    removeCount: analysis.removeCount,
    removedMeasureIds: Object.freeze([...analysis.range.measureIds]),
    totalDurationBeats: analysis.totalDurationBeats,
    contentPolicy,
    spanPolicy,
    noteIdsToDelete: Object.freeze([...noteIdsToDelete]),
    previousOrdersByMeasureId: Object.freeze({ ...previousOrdersByMeasureId }),
    nextOrdersByMeasureId: Object.freeze({ ...nextOrdersByMeasureId }),
    scoreEventIdsToRemove: Object.freeze([...scoreEventIdsToRemove]),
    eventRestores: Object.freeze(
      eventRestores.map((e) => Object.freeze({ ...e }))
    ),
    meterEventsToCreate: Object.freeze(
      meterEventsToCreate.map((e) => Object.freeze({ ...e }))
    ),
    meterTopologyChanged,
    spanRemaps: Object.freeze(spanRemaps.map((e) => Object.freeze({ ...e }))),
    markIdsToRemove: Object.freeze([...markIdsToRemove]),
    relationIdsExpected: Object.freeze([...relationIdsExpected]),
    instrumentIds: Object.freeze([...instrumentIds]),
    staffIds: Object.freeze([...staffIds]),
    analysis,
    survivingMeasureIds: Object.freeze([...survivingMeasureIds]),
    previousOrderedMeasureIds: Object.freeze([...previousOrderedMeasureIds]),
  });

  return {
    ok: true,
    plan: normalized.plan,
    changeSet,
    details,
    diagnostics: Object.freeze([...normalized.diagnostics]),
  };
}
