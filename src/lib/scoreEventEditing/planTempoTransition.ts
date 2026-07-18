/**
 * Phase 3I.4 — Pure planners for CREATE/UPDATE/REMOVE_TEMPO_TRANSITION_V1.
 * Metadata only — no playback interpolation, no intermediate tempo marks.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  compareRational,
  isNegativeRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import {
  measureIdFromIndex,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import {
  asScoreEventId,
  type MeasureId,
  type ScoreEventId,
} from "@/types/orchestralScore";
import type {
  TempoTransitionEvent,
  TempoTransitionKind,
} from "@/types/scoreEvents";
import type { Rational } from "@/types/scorePosition";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type {
  CreateTempoTransitionPayloadV1,
  RemoveTempoTransitionPayloadV1,
  ScoreEventAnchorPayload,
  UpdateTempoTransitionPayloadV1,
} from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { createScoreEventIdFactory } from "./eventIdentity";
import { wholesToQuarterBeats } from "./noteTimeBridge";
import {
  validateOptionalBpm,
  validateTempoTransitionKind,
} from "./tempoValidation";
import { validateEventScope } from "./validate";

export type ResolvedTransitionAnchor = {
  measureId: MeasureId;
  order: number;
  legacyMeasureId: string;
  beat: number;
  position: Rational;
};

export type PlannedTempoTransitionMutation = {
  kind: "create" | "update";
  eventId: ScoreEventId;
  start: ResolvedTransitionAnchor;
  end: ResolvedTransitionAnchor;
  transitionKind: TempoTransitionKind;
  startBpm?: number;
  endBpm?: number;
  text?: string;
  visible?: boolean;
};

export type TempoTransitionChangePlanDetails = {
  mutation: PlannedTempoTransitionMutation;
  affectedMeasureIds: readonly MeasureId[];
  noteTimingUnchanged: true;
  noIntermediateEvents: true;
  noPlaybackScheduling: true;
  /** One canonical transition ID maps to all cross-system visual fragments. */
  singleCanonicalId: true;
};

export type PlanTempoTransitionResult =
  | {
      ok: true;
      details: TempoTransitionChangePlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

export type RemoveTempoTransitionPlanDetails = {
  removedEventId: ScoreEventId;
  affectedMeasureIds: readonly MeasureId[];
};

export type PlanRemoveTempoTransitionResult =
  | {
      ok: true;
      details: RemoveTempoTransitionPlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

function fail(
  diagnostics: ScoreEventDiagnostic[]
): PlanTempoTransitionResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function failRemove(
  diagnostics: ScoreEventDiagnostic[]
): PlanRemoveTempoTransitionResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function resolveAnchor(
  timeline: NonNullable<CommandBusHistoryState["timeline"]>,
  anchor: ScoreEventAnchorPayload,
  diagnostics: ScoreEventDiagnostic[],
  label: string
): ResolvedTransitionAnchor | null {
  const target = timeline.measures.find(
    (m) => String(m.id) === String(anchor.measureId)
  );
  if (!target) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        `${label} measure "${String(anchor.measureId)}" not found`,
        [String(anchor.measureId)]
      )
    );
    return null;
  }
  try {
    const position = normalizeRational(anchor.position);
    if (isNegativeRational(position)) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
          "error",
          `${label} position must be a non-negative Rational`
        )
      );
      return null;
    }
    return {
      measureId: target.id,
      order: target.order,
      legacyMeasureId: measureIdFromIndex(target.order),
      beat: wholesToQuarterBeats(position),
      position,
    };
  } catch {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
        "error",
        `${label} position must be a valid Rational`
      )
    );
    return null;
  }
}

function compareAnchors(
  a: { order: number; beat: number },
  b: { order: number; beat: number }
): number {
  if (a.order !== b.order) return a.order - b.order;
  return a.beat - b.beat;
}

function rangesOverlap(
  aStart: { order: number; beat: number },
  aEnd: { order: number; beat: number },
  bStart: { order: number; beat: number },
  bEnd: { order: number; beat: number }
): boolean {
  // Half-open style: overlap if aStart < bEnd && bStart < aEnd
  return (
    compareAnchors(aStart, bEnd) < 0 && compareAnchors(bStart, aEnd) < 0
  );
}

function transitionToAnchors(event: TempoTransitionEvent): {
  start: { order: number; beat: number };
  end: { order: number; beat: number };
} {
  return {
    start: {
      order: measureIndexFromId(event.start.measureId),
      beat: event.start.beat,
    },
    end: {
      order: measureIndexFromId(event.end.measureId),
      beat: event.end.beat,
    },
  };
}

function collectAffectedMeasureIds(
  timeline: NonNullable<CommandBusHistoryState["timeline"]>,
  startOrder: number,
  endOrder: number
): MeasureId[] {
  return timeline.measures
    .filter((m) => m.order >= startOrder && m.order <= endOrder)
    .map((m) => m.id);
}

function existingTransitions(
  state: Readonly<CommandBusHistoryState>
): TempoTransitionEvent[] {
  return state.scoreEvents.tempoTransitionEvents ?? [];
}

function buildMutationPlan(input: {
  state: Readonly<CommandBusHistoryState>;
  mutation: PlannedTempoTransitionMutation;
  diagnostics: ScoreEventDiagnostic[];
}): PlanTempoTransitionResult {
  const timeline = input.state.timeline!;
  const { mutation } = input;
  if (compareAnchors(mutation.start, mutation.end) >= 0) {
    input.diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_RANGE_INVALID,
        "error",
        "Tempo transition start must be strictly before end"
      )
    );
    return fail(input.diagnostics);
  }

  const others = existingTransitions(input.state).filter(
    (e) => e.id !== String(mutation.eventId)
  );
  for (const other of others) {
    const anchors = transitionToAnchors(other);
    if (
      rangesOverlap(
        mutation.start,
        mutation.end,
        anchors.start,
        anchors.end
      )
    ) {
      input.diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT,
          "error",
          `Tempo transition overlaps conflicting span "${other.id}"`,
          [String(mutation.eventId), other.id]
        )
      );
      return fail(input.diagnostics);
    }
  }

  const affectedMeasureIds = collectAffectedMeasureIds(
    timeline,
    mutation.start.order,
    mutation.end.order
  );

  const details: TempoTransitionChangePlanDetails = {
    mutation,
    affectedMeasureIds: Object.freeze([...affectedMeasureIds]),
    noteTimingUnchanged: true,
    noIntermediateEvents: true,
    noPlaybackScheduling: true,
    singleCanonicalId: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    createdEventIds: mutation.kind === "create" ? [mutation.eventId] : [],
    updatedEventIds: mutation.kind === "update" ? [mutation.eventId] : [],
    affectedMeasureIds,
    eventFamiliesChanged: ["tempoTransition"],
    effectiveContextChanged: true,
    spacingLayoutContextChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(input.diagnostics),
  };
}

export function planCreateTempoTransition(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: CreateTempoTransitionPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanTempoTransitionResult {
  const diagnostics: ScoreEventDiagnostic[] = [];

  if (input.expectedRevision !== input.currentRevision) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REVISION_CONFLICT,
        "error",
        `expectedRevision ${input.expectedRevision} !== current ${input.currentRevision}`
      )
    );
    return fail(diagnostics);
  }

  const timeline = input.state.timeline;
  if (!timeline || timeline.measures.length === 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        "Timeline is required for tempo-transition editing"
      )
    );
    return fail(diagnostics);
  }

  const scopeResult = validateEventScope({
    scope: input.payload.scope ?? { type: "global" },
    family: "tempo",
  });
  diagnostics.push(...scopeResult.diagnostics);
  if (!scopeResult.ok) return fail(diagnostics);

  const kindDiag = validateTempoTransitionKind(input.payload.kind);
  if (kindDiag) {
    diagnostics.push(kindDiag);
    return fail(diagnostics);
  }

  if (input.payload.kind === "targetBpm" && input.payload.endBpm === undefined) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID,
        "error",
        "targetBpm transitions require endBpm metadata"
      )
    );
    return fail(diagnostics);
  }

  for (const d of [
    validateOptionalBpm(input.payload.startBpm, "startBpm"),
    validateOptionalBpm(input.payload.endBpm, "endBpm"),
  ]) {
    if (d) {
      diagnostics.push(d);
      return fail(diagnostics);
    }
  }

  const start = resolveAnchor(
    timeline,
    {
      measureId: input.payload.measureId,
      position: input.payload.position,
    },
    diagnostics,
    "Start"
  );
  const end = resolveAnchor(timeline, input.payload.end, diagnostics, "End");
  if (!start || !end) return fail(diagnostics);

  // Prefer Rational compare when both positions resolve.
  if (
    start.order > end.order ||
    (start.order === end.order &&
      compareRational(start.position, end.position) >= 0)
  ) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_RANGE_INVALID,
        "error",
        "Tempo transition start must be strictly before end"
      )
    );
    return fail(diagnostics);
  }

  const eventId = input.idFactory
    ? createScoreEventIdFactory(input.idFactory).nextScoreEventId(
        "tempo-transition"
      )
    : asScoreEventId(
        `tempo-transition-pending-${start.order}-${end.order}`
      );

  const text =
    typeof input.payload.text === "string" && input.payload.text.trim()
      ? input.payload.text.trim()
      : undefined;

  return buildMutationPlan({
    state: input.state,
    diagnostics,
    mutation: {
      kind: "create",
      eventId,
      start,
      end,
      transitionKind: input.payload.kind,
      ...(input.payload.startBpm !== undefined
        ? { startBpm: input.payload.startBpm }
        : {}),
      ...(input.payload.endBpm !== undefined
        ? { endBpm: input.payload.endBpm }
        : {}),
      ...(text !== undefined ? { text } : {}),
      ...(input.payload.visible === false ? { visible: false } : {}),
    },
  });
}

export function planUpdateTempoTransition(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: UpdateTempoTransitionPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanTempoTransitionResult {
  const diagnostics: ScoreEventDiagnostic[] = [];

  if (input.expectedRevision !== input.currentRevision) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REVISION_CONFLICT,
        "error",
        `expectedRevision ${input.expectedRevision} !== current ${input.currentRevision}`
      )
    );
    return fail(diagnostics);
  }

  const timeline = input.state.timeline;
  if (!timeline || timeline.measures.length === 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        "Timeline is required for tempo-transition editing"
      )
    );
    return fail(diagnostics);
  }

  const found = existingTransitions(input.state).find(
    (e) => e.id === String(input.payload.eventId)
  );
  if (!found) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Tempo transition "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return fail(diagnostics);
  }

  const kind = input.payload.kind ?? found.kind;
  const kindDiag = validateTempoTransitionKind(kind);
  if (kindDiag) {
    diagnostics.push(kindDiag);
    return fail(diagnostics);
  }

  const start =
    input.payload.start !== undefined
      ? resolveAnchor(timeline, input.payload.start, diagnostics, "Start")
      : {
          measureId:
            timeline.measures.find(
              (m) => m.order === measureIndexFromId(found.start.measureId)
            )?.id ?? found.start.measureId as MeasureId,
          order: measureIndexFromId(found.start.measureId),
          legacyMeasureId: found.start.measureId,
          beat: found.start.beat,
          position: normalizeRational({
            numerator: Math.round(found.start.beat * 1000),
            denominator: 4000,
          }),
        };

  const end =
    input.payload.end !== undefined
      ? resolveAnchor(timeline, input.payload.end, diagnostics, "End")
      : {
          measureId:
            timeline.measures.find(
              (m) => m.order === measureIndexFromId(found.end.measureId)
            )?.id ?? found.end.measureId as MeasureId,
          order: measureIndexFromId(found.end.measureId),
          legacyMeasureId: found.end.measureId,
          beat: found.end.beat,
          position: normalizeRational({
            numerator: Math.round(found.end.beat * 1000),
            denominator: 4000,
          }),
        };

  if (!start || !end) return fail(diagnostics);

  const startBpm =
    input.payload.startBpm === null
      ? undefined
      : input.payload.startBpm !== undefined
        ? input.payload.startBpm
        : found.startBpm;
  const endBpm =
    input.payload.endBpm === null
      ? undefined
      : input.payload.endBpm !== undefined
        ? input.payload.endBpm
        : found.endBpm;

  for (const d of [
    validateOptionalBpm(startBpm, "startBpm"),
    validateOptionalBpm(endBpm, "endBpm"),
  ]) {
    if (d) {
      diagnostics.push(d);
      return fail(diagnostics);
    }
  }

  if (kind === "targetBpm" && endBpm === undefined) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID,
        "error",
        "targetBpm transitions require endBpm metadata"
      )
    );
    return fail(diagnostics);
  }

  const text =
    input.payload.text === null
      ? undefined
      : input.payload.text !== undefined
        ? input.payload.text.trim() || undefined
        : found.text;

  const visible =
    input.payload.visible === null
      ? undefined
      : input.payload.visible !== undefined
        ? input.payload.visible
        : found.visible;

  return buildMutationPlan({
    state: input.state,
    diagnostics,
    mutation: {
      kind: "update",
      eventId: asScoreEventId(found.id),
      start,
      end,
      transitionKind: kind,
      ...(startBpm !== undefined ? { startBpm } : {}),
      ...(endBpm !== undefined ? { endBpm } : {}),
      ...(text !== undefined ? { text } : {}),
      ...(visible === false ? { visible: false } : {}),
    },
  });
}

export function planRemoveTempoTransition(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: RemoveTempoTransitionPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRemoveTempoTransitionResult {
  const diagnostics: ScoreEventDiagnostic[] = [];

  if (input.expectedRevision !== input.currentRevision) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REVISION_CONFLICT,
        "error",
        `expectedRevision ${input.expectedRevision} !== current ${input.currentRevision}`
      )
    );
    return failRemove(diagnostics);
  }

  const found = existingTransitions(input.state).find(
    (e) => e.id === String(input.payload.eventId)
  );
  if (!found) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Tempo transition "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return failRemove(diagnostics);
  }

  const startOrder = measureIndexFromId(found.start.measureId);
  const endOrder = measureIndexFromId(found.end.measureId);
  const timeline = input.state.timeline;
  const affectedMeasureIds = timeline
    ? collectAffectedMeasureIds(timeline, startOrder, endOrder)
    : [];

  const details: RemoveTempoTransitionPlanDetails = {
    removedEventId: asScoreEventId(found.id),
    affectedMeasureIds: Object.freeze([...affectedMeasureIds]),
  };

  const changeSet = normalizeScoreEventChangeSet({
    removedEventIds: [details.removedEventId],
    affectedMeasureIds,
    eventFamiliesChanged: ["tempoTransition"],
    effectiveContextChanged: true,
    spacingLayoutContextChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}
