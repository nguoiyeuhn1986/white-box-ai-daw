/**
 * Phase 3F.3 — Pure planner for atomic single-measure deletion.
 * Does not mutate state. Rejected plans return diagnostics only.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  getEffectiveTimeSignatureAt,
  measureIdFromIndex,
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
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  DELETE_MEASURE_DIAGNOSTIC_CODES,
  STRUCTURAL_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { METADATA_REMAP_DIAGNOSTIC_CODES } from "./metadataRemapDiagnostics";
import {
  analyzeMeasureDeletion,
  type MeasureDeletionAnalysis,
} from "./analyzeMeasureDeletion";
import {
  normalizeStructuralEditChangeSet,
  structuralChangeSetFromPlan,
} from "./structuralChangeSet";
import { normalizeStructuralEditPlan } from "./structuralPlan";
import type {
  StructuralEditChangeSet,
  StructuralEditPlan,
  StructuralTimelineRemapEntry,
} from "./types";
import type { PlannedMeterEvent } from "./planInsertMeasure";

export type DeleteMeasureContentPolicy = "requireEmpty" | "deleteContents";
export type DeleteMeasureSpanPolicy = "rejectCrossing" | "remapSafely";

export type DeleteMeasureCommandPayloadV1 = {
  measureId: MeasureId;
  contentPolicy: DeleteMeasureContentPolicy;
  spanPolicy: DeleteMeasureSpanPolicy;
};

export type PlannedScoreEventRestore = {
  kind: "tempo" | "keySignature" | "timeSignature";
  order: number;
  eventId: string;
  role: "restore";
  bpm?: number;
  text?: string;
  key?: string;
  mode?: KeySignatureMode;
  numerator?: number;
  denominator?: number;
};

export type SpanRemapAction = "remove" | "reject" | "remap";

export type PlannedSpanRemap = {
  entityType: string;
  entityId: string;
  action: SpanRemapAction;
  /** For remapSafely: move deleted-measure anchors to this surviving measure. */
  replacementMeasureId?: MeasureId;
};

export type DeleteMeasurePlanDetails = {
  deleteOrder: number;
  removedMeasureId: MeasureId;
  durationBeats: number;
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
  analysis: MeasureDeletionAnalysis;
};

export type DeleteMeasurePlanResult =
  | {
      ok: true;
      plan: StructuralEditPlan;
      changeSet: StructuralEditChangeSet;
      details: DeleteMeasurePlanDetails;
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

/**
 * Validation-only delete checks (no ID minting).
 */
export function validateDeleteMeasurePlan(input: {
  state: Readonly<CommandBusHistoryState>;
  command: {
    payload: DeleteMeasureCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    measureBeats?: number;
    meterMap?: EffectiveMeterMap;
  };
}): { ok: boolean; diagnostics: readonly StructuralEditDiagnostic[]; analysis: MeasureDeletionAnalysis | null } {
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

  const analysis = analyzeMeasureDeletion({
    state: input.state,
    measureId: input.command.payload.measureId,
    measureBeats: input.context.measureBeats,
    meterMap: input.context.meterMap,
  });
  diagnostics.push(...analysis.diagnostics);

  if (analysis.deleteOrder < 0) {
    return { ok: false, diagnostics, analysis };
  }

  if (analysis.isLastMeasure) {
    return { ok: false, diagnostics, analysis };
  }

  const { contentPolicy, spanPolicy } = input.command.payload;

  if (contentPolicy === "requireEmpty" && analysis.hasCanonicalContent) {
    diagnostics.push(
      structuralDiagnostic(
        DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_NOT_EMPTY,
        "error",
        "requireEmpty rejected: measure contains canonical musical content",
        [
          ...analysis.noteIdsInside.map(String),
          ...analysis.marksFullyInside.map((m) => m.entityId),
        ]
      )
    );
    for (const mark of analysis.marksFullyInside) {
      if (mark.entityType === "dynamic" || mark.entityType === "expressionText") {
        diagnostics.push(
          structuralDiagnostic(
            METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_POINT_ANCHOR_DELETED,
            "error",
            `Point mark "${mark.entityId}" inside deleted measure requires explicit deleteContents policy`,
            [mark.entityId]
          )
        );
      }
    }
  }

  if (spanPolicy === "rejectCrossing") {
    for (const rel of analysis.relationsCrossing) {
      diagnostics.push(
        structuralDiagnostic(
          DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CROSSING_RELATION,
          "error",
          `Crossing ${rel.entityType} "${rel.entityId}" rejected`,
          [rel.entityId]
        )
      );
    }
    for (const span of analysis.spansCrossing) {
      diagnostics.push(
        structuralDiagnostic(
          DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CROSSING_SPAN,
          "error",
          `Crossing ${span.entityType} "${span.entityId}" rejected`,
          [span.entityId]
        )
      );
      diagnostics.push(
        structuralDiagnostic(
          METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_SPAN_ENDPOINT_DELETED,
          "error",
          `Span "${span.entityId}" has an endpoint in the deleted measure; clamp requires explicit remapSafely policy`,
          [span.entityId]
        )
      );
    }
  }

  const hasError = diagnostics.some((d) => d.severity === "error");
  return { ok: !hasError, diagnostics, analysis };
}

/**
 * Plan atomic deletion of one measure.
 */
export function planDeleteMeasure(input: {
  state: Readonly<CommandBusHistoryState>;
  command: {
    payload: DeleteMeasureCommandPayloadV1;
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
}): DeleteMeasurePlanResult {
  const validated = validateDeleteMeasurePlan(input);
  if (!validated.ok || !validated.analysis || validated.analysis.deleteOrder < 0) {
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
  const deleteOrder = analysis.deleteOrder;
  const removedMeasureId = analysis.measureId;
  const measures = input.state.timeline?.measures ?? [];
  const { contentPolicy, spanPolicy } = input.command.payload;

  const noteIdsToDelete =
    contentPolicy === "deleteContents" ? [...analysis.noteIdsInside] : [];

  // requireEmpty already rejected content; still no notes to delete.
  if (contentPolicy === "requireEmpty" && analysis.hasCanonicalContent) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics,
    };
  }

  const previousOrdersByMeasureId: Record<string, number> = {};
  const nextOrdersByMeasureId: Record<string, number> = {};
  const reordered: MeasureId[] = [];
  for (const m of measures) {
    previousOrdersByMeasureId[String(m.id)] = m.order;
    if (String(m.id) === String(removedMeasureId)) {
      continue;
    }
    const nextOrder = m.order > deleteOrder ? m.order - 1 : m.order;
    nextOrdersByMeasureId[String(m.id)] = nextOrder;
    if (nextOrder !== m.order) reordered.push(m.id);
  }

  const survivingAfter =
    measures.find((m) => m.order === deleteOrder + 1)?.id ??
    measures.find((m) => m.order === deleteOrder - 1)?.id;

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
    if (spanPolicy === "rejectCrossing") {
      // already diagnosed
      continue;
    }
    // remapSafely: crossing note-relations cannot safely survive when an
    // endpoint note is deleted — remove the relation deterministically.
    spanRemaps.push({
      entityType: rel.entityType,
      entityId: rel.entityId,
      action: "remove",
    });
    relationIdsExpected.push(rel.entityId);
  }

  for (const mark of analysis.marksFullyInside) {
    if (contentPolicy === "deleteContents" || mark.entityType === "dynamic") {
      // Fully-contained position marks: remove under deleteContents;
      // requireEmpty already blocked when present.
      if (contentPolicy === "deleteContents") {
        spanRemaps.push({
          entityType: mark.entityType,
          entityId: mark.entityId,
          action: "remove",
        });
        markIdsToRemove.push(mark.entityId);
      }
    }
  }

  for (const span of analysis.spansCrossing) {
    if (spanPolicy === "rejectCrossing") continue;
    if (!survivingAfter) {
      diagnostics.push(
        structuralDiagnostic(
          DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_STRUCTURAL_EVENT_UNSAFE,
          "error",
          `Cannot safely remap crossing ${span.entityType} "${span.entityId}"`,
          [span.entityId]
        )
      );
      diagnostics.push(
        structuralDiagnostic(
          METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_SPAN_REMAP_AMBIGUOUS,
          "error",
          `No surviving replacement measure for crossing span "${span.entityId}"`,
          [span.entityId]
        )
      );
      continue;
    }
    spanRemaps.push({
      entityType: span.entityType,
      entityId: span.entityId,
      action: "remap",
      replacementMeasureId: survivingAfter,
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

  // Score-event repair: capture effective values that must survive.
  const scoreEvents = input.state.scoreEvents;
  const scoreEventIdsToRemove: string[] = [];
  for (const e of analysis.structuralEventsAtMeasure) {
    scoreEventIdsToRemove.push(e.entityId);
  }

  const eventRestores: PlannedScoreEventRestore[] = [];
  const meterEventsToCreate: PlannedMeterEvent[] = [];
  let meterTopologyChanged = scoreEventIdsToRemove.some((id) =>
    scoreEvents.timeSignatureEvents.some((e) => e.id === id)
  );

  const followingOrder = deleteOrder + 1;
  const hasFollowing = measures.some((m) => m.order === followingOrder);

  if (hasFollowing) {
    const meterAtDeleted = getEffectiveTimeSignatureAt(
      scoreEvents,
      deleteOrder,
      0,
      "4/4"
    );
    const meterBefore = getEffectiveTimeSignatureAt(
      scoreEvents,
      Math.max(0, deleteOrder - 1),
      0,
      "4/4"
    );
    const meterFollowing = getEffectiveTimeSignatureAt(
      scoreEvents,
      followingOrder,
      0,
      "4/4"
    );

    // After removing events at D and shifting, following becomes order D.
    // If following's effective meter differed from the predecessor of D,
    // ensure a restore event carries following's meter forward.
    const followingNeedsRestore =
      meterFollowing.numerator !== meterBefore.numerator ||
      meterFollowing.denominator !== meterBefore.denominator;

    const deletedHadDistinctMeter =
      meterAtDeleted.numerator !== meterBefore.numerator ||
      meterAtDeleted.denominator !== meterBefore.denominator;

    if (followingNeedsRestore || deletedHadDistinctMeter) {
      // Prefer following's effective meter when it must remain after delete.
      const restoreMeter = followingNeedsRestore ? meterFollowing : meterAtDeleted;
      const alreadyHasEventAtFollowing = scoreEvents.timeSignatureEvents.some(
        (e) => measureIndexFromId(e.position.measureId) === followingOrder
      );
      if (!alreadyHasEventAtFollowing) {
        meterEventsToCreate.push({
          order: deleteOrder, // following collapses onto deleteOrder
          numerator: restoreMeter.numerator,
          denominator: restoreMeter.denominator,
          eventId: `meter-${String(input.context.idFactory.nextCommandId())}`,
          role: "restore",
        });
        meterTopologyChanged = true;
      }
    }

    const tempoAtDeleted = effectiveTempoAt(scoreEvents, deleteOrder);
    const tempoBefore = effectiveTempoAt(
      scoreEvents,
      Math.max(0, deleteOrder - 1)
    );
    const tempoFollowing = effectiveTempoAt(scoreEvents, followingOrder);
    if (
      tempoFollowing &&
      tempoAtDeleted &&
      tempoAtDeleted.eventId &&
      scoreEventIdsToRemove.includes(tempoAtDeleted.eventId) &&
      (!tempoBefore || tempoBefore.bpm !== tempoFollowing.bpm)
    ) {
      const followingHasOwn = scoreEvents.tempoEvents.some(
        (e) => measureIndexFromId(e.position.measureId) === followingOrder
      );
      if (!followingHasOwn) {
        eventRestores.push({
          kind: "tempo",
          order: deleteOrder,
          eventId: `tempo-${String(input.context.idFactory.nextCommandId())}`,
          role: "restore",
          bpm: tempoFollowing.bpm,
          text: tempoFollowing.text,
        });
      }
    } else if (
      tempoAtDeleted &&
      tempoAtDeleted.eventId &&
      scoreEventIdsToRemove.includes(tempoAtDeleted.eventId) &&
      tempoFollowing &&
      tempoBefore &&
      tempoAtDeleted.bpm === tempoFollowing.bpm &&
      tempoAtDeleted.bpm !== tempoBefore.bpm
    ) {
      const followingHasOwn = scoreEvents.tempoEvents.some(
        (e) => measureIndexFromId(e.position.measureId) === followingOrder
      );
      if (!followingHasOwn) {
        eventRestores.push({
          kind: "tempo",
          order: deleteOrder,
          eventId: `tempo-${String(input.context.idFactory.nextCommandId())}`,
          role: "restore",
          bpm: tempoAtDeleted.bpm,
          text: tempoAtDeleted.text,
        });
      }
    }

    const keyAtDeleted = effectiveKeyAt(scoreEvents, deleteOrder);
    const keyBefore = effectiveKeyAt(
      scoreEvents,
      Math.max(0, deleteOrder - 1)
    );
    const keyFollowing = effectiveKeyAt(scoreEvents, followingOrder);
    if (
      keyAtDeleted &&
      keyAtDeleted.eventId &&
      scoreEventIdsToRemove.includes(keyAtDeleted.eventId) &&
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
          order: deleteOrder,
          eventId: `key-${String(input.context.idFactory.nextCommandId())}`,
          role: "restore",
          key: keyFollowing.key,
          mode: keyFollowing.mode,
        });
      }
    }
  }

  const timelineRemap: StructuralTimelineRemapEntry[] = measures.map((m) => {
    if (String(m.id) === String(removedMeasureId)) {
      return {
        entityType: "measure",
        entityId: String(m.id),
        sourceMeasureId: m.id,
        sourcePosition: normalizeRational({ numerator: 0, denominator: 1 }),
        destinationMeasureId: undefined,
        action: "remove" as const,
      };
    }
    return {
      entityType: "measure",
      entityId: String(m.id),
      sourceMeasureId: m.id,
      sourcePosition: normalizeRational({ numerator: 0, denominator: 1 }),
      destinationMeasureId: m.id,
      destinationPosition: normalizeRational({ numerator: 0, denominator: 1 }),
      action: "preserve" as const,
    };
  });

  const normalized = normalizeStructuralEditPlan({
    kind: "deleteMeasure",
    affectedMeasureIds: measures.map((m) => m.id),
    createdMeasureIds: [],
    removedMeasureIds: [removedMeasureId],
    measureIdMap: { [String(removedMeasureId)]: null },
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
      relationSpanRemapRequired:
        spanRemaps.length > 0 || relationIdsExpected.length > 0,
    }),
    instrumentIds,
    staffIds,
    relationIds: relationIdsExpected,
    engravingMarkIds: markIdsToRemove,
    removedMeasureIds: [removedMeasureId],
    reorderedMeasureIds: reordered,
    affectedMeasureRange: [removedMeasureId, ...reordered],
    timelineTopologyChanged: true,
    meterTopologyChanged,
    relationSpanRemapRequired:
      spanRemaps.length > 0 || relationIdsExpected.length > 0,
    systemTopologyInvalidationRequired: true,
  });

  // Structural ChangeSet noteIds is typed as never[] — note deletes are
  // tracked via details.noteIdsToDelete for apply/cleanup.

  const details: DeleteMeasurePlanDetails = Object.freeze({
    deleteOrder,
    removedMeasureId,
    durationBeats: analysis.durationBeats,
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
  });

  return {
    ok: true,
    plan: normalized.plan,
    changeSet,
    details,
    diagnostics: Object.freeze([...normalized.diagnostics]),
  };
}

/** Test helper — legacy mN for an order. */
export function deleteMeasureLegacyId(order: number): string {
  return measureIdFromIndex(order);
}
