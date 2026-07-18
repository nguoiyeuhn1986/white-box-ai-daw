/**
 * Phase 3I.4 — Pure planner for REMOVE_TEMPO_MARK_V1.
 * Preceding numeric tempo remains effective; text-only never invents BPM.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  compareScorePositions,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import { asScoreEventId, type ScoreEventId } from "@/types/orchestralScore";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { RemoveTempoMarkPayloadV1 } from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";

export type RemoveTempoMarkPlanDetails = {
  removedEventId: ScoreEventId;
  restoredFromEventId: ScoreEventId | null;
  previousBpm: number | null;
  previousText?: string;
  systemStartContextChanged: boolean;
};

export type PlanRemoveTempoMarkResult =
  | {
      ok: true;
      details: RemoveTempoMarkPlanDetails;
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
): PlanRemoveTempoMarkResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

export function planRemoveTempoMark(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: RemoveTempoMarkPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRemoveTempoMarkResult {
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
  const target = events.find((e) => e.id === String(input.payload.eventId));
  if (!target) {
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

  const preceding = [...events]
    .filter((e) => e.id !== target.id)
    .filter(
      (e) => compareScorePositions(e.position, target.position) < 0
    )
    .sort((a, b) => compareScorePositions(a.position, b.position));

  let previousBpm: number | null = null;
  let previousText: string | undefined;
  let restoredFromEventId: ScoreEventId | null = null;
  for (const event of preceding) {
    if (event.text) previousText = event.text;
    if (typeof event.bpm === "number" && Number.isFinite(event.bpm)) {
      previousBpm = event.bpm;
      restoredFromEventId = asScoreEventId(event.id);
    }
  }

  const details: RemoveTempoMarkPlanDetails = {
    removedEventId: asScoreEventId(target.id),
    restoredFromEventId,
    previousBpm,
    previousText,
    systemStartContextChanged:
      measureIndexFromId(target.position.measureId) === 0 &&
      target.position.beat === 0,
  };

  const changeSet = normalizeScoreEventChangeSet({
    removedEventIds: [details.removedEventId],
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
