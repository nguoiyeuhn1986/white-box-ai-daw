/**
 * Phase 3I.5 — Pure planner for REMOVE_CLEF_CHANGE_V1.
 * Restores previous explicit clef on the same staff, else staff default
 * (not persisted as a derived event).
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  compareScorePositions,
} from "@/lib/scoreEvents";
import {
  asScoreEventId,
  type InstrumentId,
  type ScoreEventId,
  type StaffId,
} from "@/types/orchestralScore";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { RemoveClefChangePayloadV1 } from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";

export type RemoveClefChangePlanDetails = {
  removedEventId: ScoreEventId;
  staffId: StaffId | null;
  instrumentId: InstrumentId | null;
  restoredFromEventId: ScoreEventId | null;
  restoredClef: string | null;
  /** When no preceding explicit event, staff default applies (not persisted). */
  fallsBackToStaffDefault: boolean;
  noteIdsUnchanged: true;
  storedPitchUnchanged: true;
  courtesyDerivedOnly: true;
};

export type PlanRemoveClefChangeResult =
  | {
      ok: true;
      details: RemoveClefChangePlanDetails;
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
): PlanRemoveClefChangeResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

export function planRemoveClefChange(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: RemoveClefChangePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRemoveClefChangeResult {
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

  const events = input.state.scoreEvents.clefEvents;
  const target = events.find((e) => e.id === String(input.payload.eventId));
  if (!target) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Clef event "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return fail(diagnostics);
  }

  const staffKey = target.staffId ? String(target.staffId) : null;
  const preceding = [...events]
    .filter((e) => e.id !== target.id)
    .filter((e) => {
      if (!staffKey) return !e.staffId;
      return String(e.staffId ?? "") === staffKey;
    })
    .filter((e) => compareScorePositions(e.position, target.position) < 0)
    .sort((a, b) => compareScorePositions(a.position, b.position));

  const restored =
    preceding.length > 0 ? preceding[preceding.length - 1]! : null;

  const staffId = (target.staffId ?? null) as StaffId | null;
  const instrumentId = (target.instrumentId ?? null) as InstrumentId | null;
  const topologyStaff = staffId
    ? input.state.scoreTopology?.staves.find(
        (s) => String(s.id) === String(staffId)
      )
    : undefined;

  const details: RemoveClefChangePlanDetails = {
    removedEventId: asScoreEventId(target.id),
    staffId,
    instrumentId,
    restoredFromEventId: restored ? asScoreEventId(restored.id) : null,
    restoredClef: restored?.clef ?? topologyStaff?.defaultClef ?? null,
    fallsBackToStaffDefault: restored === null,
    noteIdsUnchanged: true,
    storedPitchUnchanged: true,
    courtesyDerivedOnly: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    removedEventIds: [details.removedEventId],
    affectedInstrumentIds: instrumentId ? [instrumentId] : [],
    affectedStaffIds: staffId ? [staffId] : [],
    eventFamiliesChanged: ["clef"],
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
