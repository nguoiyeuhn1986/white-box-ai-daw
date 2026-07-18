/**
 * Phase 3I.2 — Pure planner for REMOVE_TIME_SIGNATURE_V1.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { asScoreEventId, type ScoreEventId } from "@/types/orchestralScore";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { RemoveTimeSignaturePayloadV1 } from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { measureIndexFromId } from "@/lib/scoreEvents";

export type RemoveTimeSignaturePlanDetails = {
  removedEventId: ScoreEventId;
  restoredFromEventId: ScoreEventId | null;
  previousNumerator: number;
  previousDenominator: number;
  systemStartSignatureChanged: boolean;
};

export type PlanRemoveTimeSignatureResult =
  | {
      ok: true;
      details: RemoveTimeSignaturePlanDetails;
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
): PlanRemoveTimeSignatureResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

export function planRemoveTimeSignature(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: RemoveTimeSignaturePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRemoveTimeSignatureResult {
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

  const events = input.state.scoreEvents.timeSignatureEvents;
  const target = events.find((e) => e.id === String(input.payload.eventId));
  if (!target) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Time-signature event "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return fail(diagnostics);
  }

  // Must always resolve a valid meter — reject removing the only / initial event
  // when no preceding event exists to restore context.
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
        "Cannot remove the only time-signature event; score must resolve a valid meter"
      )
    );
    return fail(diagnostics);
  }

  const restored = preceding.length > 0 ? preceding[preceding.length - 1]! : null;

  const details: RemoveTimeSignaturePlanDetails = {
    removedEventId: asScoreEventId(target.id),
    restoredFromEventId: restored ? asScoreEventId(restored.id) : null,
    previousNumerator: restored?.numerator ?? 4,
    previousDenominator: restored?.denominator ?? 4,
    systemStartSignatureChanged: targetOrder === 0,
  };

  const changeSet = normalizeScoreEventChangeSet({
    removedEventIds: [details.removedEventId],
    eventFamiliesChanged: ["timeSignature"],
    effectiveContextChanged: true,
    measureDurationContextChanged: true,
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
