/**
 * Phase 3I.4 — Pure planner for UPDATE_TEMPO_MARK_V1 (in-place patch).
 */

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
  TempoPlacement,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { UpdateTempoMarkPayloadV1 } from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { wholesToQuarterBeats } from "./noteTimeBridge";
import { validateTempoMark } from "./tempoValidation";

export type UpdateTempoMarkPlanDetails = {
  eventId: ScoreEventId;
  targetMeasureId: MeasureId;
  legacyMeasureId: string;
  order: number;
  beat: number;
  bpm?: number;
  text?: string;
  beatUnit?: TempoBeatUnit;
  dotted?: boolean;
  visible?: boolean;
  placement?: TempoPlacement;
  clearBpm: boolean;
  clearText: boolean;
  noteTimingUnchanged: true;
  noPlaybackScheduling: true;
};

export type PlanUpdateTempoMarkResult =
  | {
      ok: true;
      details: UpdateTempoMarkPlanDetails;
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
): PlanUpdateTempoMarkResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

export function planUpdateTempoMark(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: UpdateTempoMarkPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanUpdateTempoMarkResult {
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

  const events = input.state.scoreEvents.tempoEvents;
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

  const timeline = input.state.timeline;
  let order = measureIndexFromId(found.position.measureId);
  let beat = found.position.beat;
  let targetMeasureId = timeline?.measures.find((m) => m.order === order)?.id;

  if (input.payload.measureId !== undefined) {
    const target = timeline?.measures.find(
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
    order = target.order;
    targetMeasureId = target.id;
  }

  if (input.payload.position !== undefined) {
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
  }

  if (!targetMeasureId) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        "Cannot resolve target measure for tempo mark update"
      )
    );
    return fail(diagnostics);
  }

  const clearBpm = input.payload.bpm === null;
  const clearText = input.payload.text === null;

  const nextBpm: number | undefined = clearBpm
    ? undefined
    : typeof input.payload.bpm === "number"
      ? input.payload.bpm
      : found.bpm;
  const nextText: string | undefined = clearText
    ? undefined
    : typeof input.payload.text === "string"
      ? input.payload.text
      : found.text;

  const nextBeatUnit =
    input.payload.beatUnit === null
      ? undefined
      : input.payload.beatUnit !== undefined
        ? input.payload.beatUnit
        : found.beatUnit;
  const nextDotted =
    input.payload.dotted === null
      ? false
      : input.payload.dotted !== undefined
        ? input.payload.dotted
        : found.dotted === true;
  const nextVisible =
    input.payload.visible === null
      ? undefined
      : input.payload.visible !== undefined
        ? input.payload.visible
        : found.visible;
  const nextPlacement =
    input.payload.placement === null
      ? undefined
      : input.payload.placement !== undefined
        ? input.payload.placement
        : found.placement;

  const validated = validateTempoMark({
    bpm: nextBpm,
    text: nextText,
    beatUnit: nextBeatUnit,
    dotted: nextDotted,
    visible: nextVisible,
    placement: nextPlacement,
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok || !validated.resolved) return fail(diagnostics);

  const details: UpdateTempoMarkPlanDetails = {
    eventId: asScoreEventId(found.id),
    targetMeasureId,
    legacyMeasureId: measureIdFromIndex(order),
    order,
    beat,
    ...validated.resolved,
    clearBpm,
    clearText,
    noteTimingUnchanged: true,
    noPlaybackScheduling: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    updatedEventIds: [details.eventId],
    affectedMeasureIds: [targetMeasureId],
    eventFamiliesChanged: ["tempo"],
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
