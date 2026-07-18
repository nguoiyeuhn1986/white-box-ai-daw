/**
 * Phase 3I.4 — Pure planner for SET_TEMPO_MARK_V1.
 * Mid-measure Rational anchors are allowed. No playback scheduling.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  isNegativeRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import { measureIdFromIndex, measureIndexFromId } from "@/lib/scoreEvents";
import {
  asScoreEventId,
  type MeasureId,
  type ScoreEventId,
} from "@/types/orchestralScore";
import type {
  TempoBeatUnit,
  TempoEvent,
  TempoPlacement,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { SetTempoMarkPayloadV1 } from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { createScoreEventIdFactory } from "./eventIdentity";
import { wholesToQuarterBeats } from "./noteTimeBridge";
import { validateTempoMark } from "./tempoValidation";
import { validateEventScope } from "./validate";

export type PlannedTempoMarkMutation =
  | {
      kind: "create" | "update";
      eventId: ScoreEventId;
      legacyMeasureId: string;
      order: number;
      beat: number;
      bpm?: number;
      text?: string;
      beatUnit?: TempoBeatUnit;
      dotted?: boolean;
      visible?: boolean;
      placement?: TempoPlacement;
    }
  | { kind: "remove"; eventId: ScoreEventId };

export type TempoMarkChangePlanDetails = {
  targetMeasureId: MeasureId;
  targetOrder: number;
  mutation: PlannedTempoMarkMutation & { kind: "create" | "update" };
  noteTimingUnchanged: true;
  noIntermediateEvents: true;
  noPlaybackScheduling: true;
  systemStartContextChanged: boolean;
};

export type PlanTempoMarkChangeResult =
  | {
      ok: true;
      details: TempoMarkChangePlanDetails;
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
): PlanTempoMarkChangeResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function beatsEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-9;
}

function findAtAnchor(
  events: readonly TempoEvent[],
  order: number,
  beat: number
): TempoEvent | undefined {
  return events.find(
    (e) =>
      measureIndexFromId(e.position.measureId) === order &&
      beatsEqual(e.position.beat, beat)
  );
}

export function planTempoMarkChange(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: SetTempoMarkPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanTempoMarkChangeResult {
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
        "Timeline is required for tempo-mark editing"
      )
    );
    return fail(diagnostics);
  }

  const target = timeline.measures.find(
    (m) => String(m.id) === String(input.payload.measureId)
  );
  if (!target) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        `Measure "${String(input.payload.measureId)}" not found`,
        [String(input.payload.measureId)]
      )
    );
    return fail(diagnostics);
  }

  let beat: number;
  try {
    const position = normalizeRational(input.payload.position);
    if (isNegativeRational(position)) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
          "error",
          "Tempo mark position must be a valid non-negative Rational"
        )
      );
      return fail(diagnostics);
    }
    beat = wholesToQuarterBeats(position);
  } catch {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
        "error",
        "Tempo mark position must be a valid non-negative Rational"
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

  const validated = validateTempoMark({
    bpm: input.payload.bpm,
    text: input.payload.text,
    beatUnit: input.payload.beatUnit,
    dotted: input.payload.dotted,
    visible: input.payload.visible,
    placement: input.payload.placement,
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok || !validated.resolved) return fail(diagnostics);

  const resolved = validated.resolved;
  const events = input.state.scoreEvents.tempoEvents;
  const existingAtTarget = findAtAnchor(events, target.order, beat);
  const duplicatePolicy = input.payload.duplicateAnchorPolicy ?? "update";

  if (
    duplicatePolicy === "reject" &&
    existingAtTarget &&
    (!input.payload.eventId ||
      String(input.payload.eventId) !== existingAtTarget.id)
  ) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT,
        "error",
        `Tempo mark already exists at measure order ${target.order} beat ${beat}`,
        [existingAtTarget.id]
      )
    );
    return fail(diagnostics);
  }

  let mutation: PlannedTempoMarkMutation & { kind: "create" | "update" };
  const fields = {
    legacyMeasureId: measureIdFromIndex(target.order),
    order: target.order,
    beat,
    ...resolved,
  };

  if (input.payload.eventId) {
    const found = events.find((e) => e.id === String(input.payload.eventId));
    if (!found) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
          "error",
          `Tempo mark "${String(input.payload.eventId)}" not found`,
          [String(input.payload.eventId)]
        )
      );
      return fail(diagnostics);
    }
    if (
      existingAtTarget &&
      existingAtTarget.id !== found.id &&
      duplicatePolicy === "reject"
    ) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT,
          "error",
          "Same-anchor tempo mark conflict",
          [existingAtTarget.id, found.id]
        )
      );
      return fail(diagnostics);
    }
    mutation = {
      kind: "update",
      eventId: asScoreEventId(found.id),
      ...fields,
    };
  } else if (existingAtTarget) {
    mutation = {
      kind: "update",
      eventId: asScoreEventId(existingAtTarget.id),
      ...fields,
    };
  } else {
    const eventId = input.idFactory
      ? createScoreEventIdFactory(input.idFactory).nextScoreEventId("tempo")
      : asScoreEventId(`tempo-pending-${target.order}-${beat}`);
    mutation = {
      kind: "create",
      eventId,
      ...fields,
    };
  }

  const details: TempoMarkChangePlanDetails = {
    targetMeasureId: target.id,
    targetOrder: target.order,
    mutation,
    noteTimingUnchanged: true,
    noIntermediateEvents: true,
    noPlaybackScheduling: true,
    systemStartContextChanged: target.order === 0 && beat === 0,
  };

  const changeSet = normalizeScoreEventChangeSet({
    createdEventIds: mutation.kind === "create" ? [mutation.eventId] : [],
    updatedEventIds: mutation.kind === "update" ? [mutation.eventId] : [],
    affectedMeasureIds: [target.id],
    eventFamiliesChanged: ["tempo"],
    effectiveContextChanged: true,
    systemStartSignatureChanged: details.systemStartContextChanged,
    spacingLayoutContextChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}
