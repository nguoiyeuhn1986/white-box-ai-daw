/**
 * Phase 3I.5 — Pure planner for UPDATE_CLEF_CHANGE_V1 (in-place; preserves ID).
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  isNegativeRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import { measureIdFromIndex, measureIndexFromId } from "@/lib/scoreEvents";
import {
  asScoreEventId,
  type ClefType,
  type InstrumentId,
  type MeasureId,
  type ScoreEventId,
  type StaffId,
} from "@/types/orchestralScore";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { UpdateClefChangePayloadV1 } from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { wholesToQuarterBeats } from "./noteTimeBridge";
import {
  validateCanonicalClef,
  validateClefStaffCompatibility,
} from "./clefValidation";

export type UpdateClefChangePlanDetails = {
  eventId: ScoreEventId;
  targetMeasureId: MeasureId;
  legacyMeasureId: string;
  order: number;
  beat: number;
  clef: ClefType;
  staffId: StaffId;
  instrumentId: InstrumentId;
  noteIdsUnchanged: true;
  storedPitchUnchanged: true;
  staffVoiceRoutingUnchanged: true;
  courtesyDerivedOnly: true;
};

export type PlanUpdateClefChangeResult =
  | {
      ok: true;
      details: UpdateClefChangePlanDetails;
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
): PlanUpdateClefChangeResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

export function planUpdateClefChange(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: UpdateClefChangePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanUpdateClefChangeResult {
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
  const found = events.find((e) => e.id === String(input.payload.eventId));
  if (!found) {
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

  const topology = input.state.scoreTopology;
  const timeline = input.state.timeline;
  if (!topology || !timeline) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_STAFF_NOT_FOUND,
        "error",
        "Score topology and timeline are required for clef updates"
      )
    );
    return fail(diagnostics);
  }

  const staffId = (found.staffId ?? topology.staves[0]?.id) as StaffId | undefined;
  const instrumentId = (found.instrumentId ??
    topology.staves.find((s) => String(s.id) === String(staffId))
      ?.instrumentId) as InstrumentId | undefined;

  if (!staffId || !instrumentId) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_STAFF_NOT_FOUND,
        "error",
        "Clef event is missing staff/instrument identity"
      )
    );
    return fail(diagnostics);
  }

  const staff = topology.staves.find((s) => String(s.id) === String(staffId));
  if (!staff) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_STAFF_NOT_FOUND,
        "error",
        `Staff "${String(staffId)}" not found`,
        [String(staffId)]
      )
    );
    return fail(diagnostics);
  }

  let order = measureIndexFromId(found.position.measureId);
  let beat = found.position.beat;
  let targetMeasureId = timeline.measures.find((m) => m.order === order)?.id;

  if (input.payload.measureId !== undefined) {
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
            "Clef position must be a valid non-negative Rational"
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
          "Clef position must be a valid non-negative Rational"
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
        "Cannot resolve target measure for clef update"
      )
    );
    return fail(diagnostics);
  }

  const nextClefRaw = input.payload.clef ?? found.clef;
  const clefValidated = validateCanonicalClef(nextClefRaw);
  diagnostics.push(...clefValidated.diagnostics);
  if (!clefValidated.ok || !clefValidated.clef) return fail(diagnostics);

  const compat = validateClefStaffCompatibility({
    clef: clefValidated.clef,
    staff,
  });
  if (compat) {
    diagnostics.push(compat);
    return fail(diagnostics);
  }

  const details: UpdateClefChangePlanDetails = {
    eventId: asScoreEventId(found.id),
    targetMeasureId,
    legacyMeasureId: measureIdFromIndex(order),
    order,
    beat,
    clef: clefValidated.clef,
    staffId,
    instrumentId,
    noteIdsUnchanged: true,
    storedPitchUnchanged: true,
    staffVoiceRoutingUnchanged: true,
    courtesyDerivedOnly: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    updatedEventIds: [details.eventId],
    affectedMeasureIds: [targetMeasureId],
    affectedInstrumentIds: [instrumentId],
    affectedStaffIds: [staffId],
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
