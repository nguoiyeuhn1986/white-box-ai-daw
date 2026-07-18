/**
 * Phase 3I.3 — Pure planner for REMOVE_KEY_SIGNATURE_V1 / REMOVE_TONALITY_CONTEXT_V1.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { measureIndexFromId } from "@/lib/scoreEvents";
import { asScoreEventId, type ScoreEventId } from "@/types/orchestralScore";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type {
  RemoveKeySignaturePayloadV1,
  RemoveTonalityContextPayloadV1,
} from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";

export type RemoveKeySignaturePlanDetails = {
  removedEventId: ScoreEventId;
  restoredFromEventId: ScoreEventId | null;
  previousKey: string;
  previousMode: string;
  systemStartSignatureChanged: boolean;
};

export type PlanRemoveKeySignatureResult =
  | {
      ok: true;
      details: RemoveKeySignaturePlanDetails;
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
): PlanRemoveKeySignatureResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

export function planRemoveKeySignature(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: RemoveKeySignaturePayloadV1 | RemoveTonalityContextPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRemoveKeySignatureResult {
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

  const events = input.state.scoreEvents.keySignatureEvents;
  const target = events.find((e) => e.id === String(input.payload.eventId));
  if (!target) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Key-signature event "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return fail(diagnostics);
  }

  const targetOrder = measureIndexFromId(target.position.measureId);
  const preceding = [...events]
    .filter((e) => {
      if (e.id === target.id) return false;
      return measureIndexFromId(e.position.measureId) < targetOrder;
    })
    .sort(
      (a, b) =>
        measureIndexFromId(a.position.measureId) -
        measureIndexFromId(b.position.measureId)
    );

  if (preceding.length === 0 && events.length <= 1) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CANONICAL_DEFAULT_REQUIRED,
        "error",
        "Cannot remove the only key-signature event; score must resolve a valid key context"
      )
    );
    return fail(diagnostics);
  }

  const restored = preceding.length > 0 ? preceding[preceding.length - 1]! : null;

  const details: RemoveKeySignaturePlanDetails = {
    removedEventId: asScoreEventId(target.id),
    restoredFromEventId: restored ? asScoreEventId(restored.id) : null,
    previousKey: restored?.key ?? "C",
    previousMode: restored?.mode ?? "major",
    systemStartSignatureChanged: targetOrder === 0,
  };

  const changeSet = normalizeScoreEventChangeSet({
    removedEventIds: [details.removedEventId],
    eventFamiliesChanged: ["keySignature"],
    effectiveContextChanged: true,
    systemStartSignatureChanged: details.systemStartSignatureChanged,
    spacingLayoutContextChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}
