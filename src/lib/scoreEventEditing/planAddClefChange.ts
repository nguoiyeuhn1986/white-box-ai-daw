/**
 * Phase 3I.5 — Pure planner for ADD_CLEF_CHANGE_V1.
 * Mid-measure Rational anchors allowed. Never moves notes or alters pitch.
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
  type ClefType,
  type MeasureId,
  type ScoreEventId,
  type StaffId,
  type InstrumentId,
} from "@/types/orchestralScore";
import type { ClefEvent } from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { AddClefChangePayloadV1 } from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { createScoreEventIdFactory } from "./eventIdentity";
import { wholesToQuarterBeats } from "./noteTimeBridge";
import {
  validateCanonicalClef,
  validateClefStaffCompatibility,
} from "./clefValidation";
import { validateEventScope } from "./validate";

export type PlannedClefMutation = {
  kind: "create" | "update";
  eventId: ScoreEventId;
  legacyMeasureId: string;
  order: number;
  beat: number;
  clef: ClefType;
  staffId: StaffId;
  instrumentId: InstrumentId;
};

export type ClefChangePlanDetails = {
  targetMeasureId: MeasureId;
  targetOrder: number;
  mutation: PlannedClefMutation;
  noteIdsUnchanged: true;
  storedPitchUnchanged: true;
  staffVoiceRoutingUnchanged: true;
  courtesyDerivedOnly: true;
  noPlaybackScheduling: true;
  /** Explicit timeline event wins over instrument-change / registry default. */
  explicitEventWinsOverInstrumentDefault: true;
};

export type PlanClefChangeResult =
  | {
      ok: true;
      details: ClefChangePlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

function fail(diagnostics: ScoreEventDiagnostic[]): PlanClefChangeResult {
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
  events: readonly ClefEvent[],
  staffId: string,
  order: number,
  beat: number
): ClefEvent | undefined {
  return events.find(
    (e) =>
      String(e.staffId ?? "") === String(staffId) &&
      measureIndexFromId(e.position.measureId) === order &&
      beatsEqual(e.position.beat, beat)
  );
}

export function planAddClefChange(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: AddClefChangePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanClefChangeResult {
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
  const topology = input.state.scoreTopology;
  if (!timeline || timeline.measures.length === 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        "Timeline is required for clef-change editing"
      )
    );
    return fail(diagnostics);
  }
  if (!topology || topology.instruments.length === 0 || topology.staves.length === 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_INSTRUMENT_NOT_FOUND,
        "error",
        "Score topology (instruments/staves) is required for clef-change editing"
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

  const staffOwnership = new Map(
    topology.staves.map((s) => [String(s.id), String(s.instrumentId)])
  );
  const scopeResult = validateEventScope({
    scope: {
      type: "staff",
      instrumentId: input.payload.instrumentId,
      staffId: input.payload.staffId,
    },
    family: "clef",
    availableInstrumentIds: topology.instruments.map((i) => i.id),
    availableStaffIds: topology.staves.map((s) => s.id),
    staffOwnership,
  });
  diagnostics.push(...scopeResult.diagnostics);
  if (!scopeResult.ok) return fail(diagnostics);

  const staff = topology.staves.find(
    (s) => String(s.id) === String(input.payload.staffId)
  );
  if (!staff) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_STAFF_NOT_FOUND,
        "error",
        `Staff "${String(input.payload.staffId)}" not found`,
        [String(input.payload.staffId)]
      )
    );
    return fail(diagnostics);
  }

  const clefValidated = validateCanonicalClef(input.payload.clef);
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

  const events = input.state.scoreEvents.clefEvents;
  const existingAtTarget = findAtAnchor(
    events,
    String(input.payload.staffId),
    target.order,
    beat
  );

  let mutation: PlannedClefMutation;
  if (existingAtTarget) {
    mutation = {
      kind: "update",
      eventId: asScoreEventId(existingAtTarget.id),
      legacyMeasureId: measureIdFromIndex(target.order),
      order: target.order,
      beat,
      clef: clefValidated.clef,
      staffId: input.payload.staffId,
      instrumentId: input.payload.instrumentId,
    };
  } else {
    const eventId = input.idFactory
      ? createScoreEventIdFactory(input.idFactory).nextScoreEventId("clef")
      : asScoreEventId(
          `clef-pending-${String(input.payload.staffId)}-${target.order}-${beat}`
        );
    mutation = {
      kind: "create",
      eventId,
      legacyMeasureId: measureIdFromIndex(target.order),
      order: target.order,
      beat,
      clef: clefValidated.clef,
      staffId: input.payload.staffId,
      instrumentId: input.payload.instrumentId,
    };
  }

  const details: ClefChangePlanDetails = {
    targetMeasureId: target.id,
    targetOrder: target.order,
    mutation,
    noteIdsUnchanged: true,
    storedPitchUnchanged: true,
    staffVoiceRoutingUnchanged: true,
    courtesyDerivedOnly: true,
    noPlaybackScheduling: true,
    explicitEventWinsOverInstrumentDefault: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    createdEventIds: mutation.kind === "create" ? [mutation.eventId] : [],
    updatedEventIds: mutation.kind === "update" ? [mutation.eventId] : [],
    affectedMeasureIds: [target.id],
    affectedInstrumentIds: [mutation.instrumentId],
    affectedStaffIds: [mutation.staffId],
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
