/**
 * Phase 3I.8 — Pure planners for SET/REMOVE staff meter context.
 * All-or-nothing batch validation. No note remapping. No divergent grids.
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
  type InstrumentId,
  type MeasureId,
  type ScoreEventId,
  type StaffId,
} from "@/types/orchestralScore";
import type {
  MeterDefinition,
  StaffMeterContextEvent,
  StaffMeterDurationCompatibility,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type {
  RemoveStaffMeterContextPayloadV1,
  SetStaffMeterContextEntryV1,
  SetStaffMeterContextsPayloadV1,
} from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { createScoreEventIdFactory } from "./eventIdentity";
import { wholesToQuarterBeats } from "./noteTimeBridge";
import { validateEventScope } from "./validate";
import { validateStaffMeterCompatibility } from "./staffMeterContextValidation";

export type PlannedStaffMeterMutation = {
  kind: "create" | "update";
  eventId: ScoreEventId;
  legacyMeasureId: string;
  order: number;
  beat: number;
  instrumentId: InstrumentId;
  staffId: StaffId;
  displayedMeter: MeterDefinition;
  beatGrouping?: readonly number[];
  durationCompatibility: StaffMeterDurationCompatibility;
};

export type StaffMeterContextPlanDetails = {
  mutations: readonly PlannedStaffMeterMutation[];
  affectedMeasureIds: readonly MeasureId[];
  affectedStaffIds: readonly StaffId[];
  noteRemappingRequired: false;
  noStaffLocalMeasureIdCollection: true;
  noDivergentPlaybackTimeline: true;
  noPartialLocalMeterInsertion: true;
};

export type RemoveStaffMeterContextPlanDetails = {
  removedEventIds: readonly ScoreEventId[];
  affectedMeasureIds: readonly MeasureId[];
  affectedStaffIds: readonly StaffId[];
  noDivergentPlaybackTimeline: true;
};

export type PlanStaffMeterContextsResult =
  | {
      ok: true;
      details: StaffMeterContextPlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

export type PlanRemoveStaffMeterContextResult =
  | {
      ok: true;
      details: RemoveStaffMeterContextPlanDetails;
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
): PlanStaffMeterContextsResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function failRemove(
  diagnostics: ScoreEventDiagnostic[]
): PlanRemoveStaffMeterContextResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function existingContexts(
  state: Readonly<CommandBusHistoryState>
): StaffMeterContextEvent[] {
  return state.scoreEvents.staffMeterContextEvents ?? [];
}

function globalMeterForMeasure(
  state: Readonly<CommandBusHistoryState>,
  measureId: MeasureId
): MeterDefinition {
  const measure = state.timeline?.measures.find(
    (m) => String(m.id) === String(measureId)
  );
  if (measure?.timeSignature) {
    return {
      numerator: measure.timeSignature.numerator,
      denominator: measure.timeSignature.denominator,
    };
  }
  return { numerator: 4, denominator: 4 };
}

function planOneEntry(input: {
  state: Readonly<CommandBusHistoryState>;
  entry: SetStaffMeterContextEntryV1;
  idFactory?: EditingIdFactory;
  diagnostics: ScoreEventDiagnostic[];
}): PlannedStaffMeterMutation | null {
  const timeline = input.state.timeline;
  if (!timeline?.measures.length) {
    input.diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        "Timeline is required for staff meter context"
      )
    );
    return null;
  }

  const target = timeline.measures.find(
    (m) => String(m.id) === String(input.entry.measureId)
  );
  if (!target) {
    input.diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        `Measure "${String(input.entry.measureId)}" not found`,
        [String(input.entry.measureId)]
      )
    );
    return null;
  }

  if (input.entry.requestIndependentMeasureGrid) {
    input.diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_TOPOLOGY_DIVERGENCE_UNSUPPORTED,
        "error",
        "Independent staff-local measure grids are unsupported",
        [String(input.entry.staffId)]
      )
    );
    return null;
  }

  const topology = input.state.scoreTopology;
  const staffOwnership = topology
    ? new Map(topology.staves.map((s) => [String(s.id), String(s.instrumentId)]))
    : undefined;

  const scopeResult = validateEventScope({
    scope: {
      type: "staff",
      instrumentId: input.entry.instrumentId,
      staffId: input.entry.staffId,
    },
    family: "staffMeterContext",
    availableInstrumentIds: topology?.instruments.map((i) => i.id),
    availableStaffIds: topology?.staves.map((s) => s.id),
    staffOwnership,
  });
  input.diagnostics.push(...scopeResult.diagnostics);
  if (!scopeResult.ok) return null;

  const globalMeter = globalMeterForMeasure(input.state, target.id);
  const compat = validateStaffMeterCompatibility({
    measureId: target.id,
    instrumentId: input.entry.instrumentId,
    staffId: input.entry.staffId,
    globalMeter,
    displayedMeter: input.entry.displayedMeter,
    beatGrouping: input.entry.beatGrouping,
    durationCompatibility:
      input.entry.durationCompatibility ?? "mustEqualGlobalMeasure",
    requestIndependentMeasureGrid: input.entry.requestIndependentMeasureGrid,
    staffLocalMeasureIds: input.entry.staffLocalMeasureIds,
  });
  input.diagnostics.push(...compat.diagnostics);
  if (!compat.ok) return null;

  let beat: number;
  try {
    const position = normalizeRational(input.entry.position);
    if (isNegativeRational(position)) {
      input.diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
          "error",
          "Staff meter context position must be non-negative"
        )
      );
      return null;
    }
    beat = wholesToQuarterBeats(position);
  } catch {
    input.diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_POSITION_INVALID,
        "error",
        "Staff meter context position must be a valid Rational"
      )
    );
    return null;
  }

  const existing = existingContexts(input.state).find(
    (e) =>
      e.staffId === String(input.entry.staffId) &&
      e.position.measureId === measureIdFromIndex(target.order) &&
      e.position.beat === beat
  );

  const eventId = existing
    ? asScoreEventId(existing.id)
    : input.idFactory
      ? createScoreEventIdFactory(input.idFactory).nextScoreEventId(
          "staffMeter"
        )
      : asScoreEventId(`staff-meter-pending-${target.order}`);

  return {
    kind: existing ? "update" : "create",
    eventId,
    legacyMeasureId: measureIdFromIndex(target.order),
    order: target.order,
    beat,
    instrumentId: input.entry.instrumentId,
    staffId: input.entry.staffId,
    displayedMeter: { ...input.entry.displayedMeter },
    beatGrouping: input.entry.beatGrouping
      ? [...input.entry.beatGrouping]
      : undefined,
    durationCompatibility:
      input.entry.durationCompatibility ?? "mustEqualGlobalMeasure",
  };
}

/**
 * Validate all entries first; one invalid staff rejects the whole batch
 * (no partial local meter insertion).
 */
export function planSetStaffMeterContexts(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: SetStaffMeterContextsPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanStaffMeterContextsResult {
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

  if (!input.payload.entries.length) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID,
        "error",
        "Staff meter context batch requires at least one entry"
      )
    );
    return fail(diagnostics);
  }

  const mutations: PlannedStaffMeterMutation[] = [];
  for (const entry of input.payload.entries) {
    const planned = planOneEntry({
      state: input.state,
      entry,
      idFactory: input.idFactory,
      diagnostics,
    });
    if (!planned) {
      return fail(diagnostics);
    }
    mutations.push(planned);
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return fail(diagnostics);
  }

  const details: StaffMeterContextPlanDetails = {
    mutations: Object.freeze([...mutations]),
    affectedMeasureIds: Object.freeze(
      mutations.map(
        (m) => input.state.timeline!.measures.find((x) => x.order === m.order)!.id
      )
    ),
    affectedStaffIds: Object.freeze(mutations.map((m) => m.staffId)),
    noteRemappingRequired: false,
    noStaffLocalMeasureIdCollection: true,
    noDivergentPlaybackTimeline: true,
    noPartialLocalMeterInsertion: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    createdEventIds: mutations
      .filter((m) => m.kind === "create")
      .map((m) => m.eventId),
    updatedEventIds: mutations
      .filter((m) => m.kind === "update")
      .map((m) => m.eventId),
    affectedMeasureIds: details.affectedMeasureIds,
    affectedInstrumentIds: mutations.map((m) => m.instrumentId),
    affectedStaffIds: details.affectedStaffIds,
    eventFamiliesChanged: ["staffMeterContext"],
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

export function planRemoveStaffMeterContext(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: RemoveStaffMeterContextPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRemoveStaffMeterContextResult {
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

  const found = existingContexts(input.state).find(
    (e) => e.id === String(input.payload.eventId)
  );
  if (!found) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Staff meter context "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return failRemove(diagnostics);
  }

  const order = measureIndexFromId(found.position.measureId);
  const fromTimeline = input.state.timeline?.measures.find(
    (m) => m.order === order
  );

  const details: RemoveStaffMeterContextPlanDetails = {
    removedEventIds: Object.freeze([asScoreEventId(found.id)]),
    affectedMeasureIds: Object.freeze(fromTimeline ? [fromTimeline.id] : []),
    affectedStaffIds: Object.freeze([found.staffId as StaffId]),
    noDivergentPlaybackTimeline: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    removedEventIds: details.removedEventIds,
    affectedMeasureIds: details.affectedMeasureIds,
    affectedStaffIds: details.affectedStaffIds,
    eventFamiliesChanged: ["staffMeterContext"],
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
