/**
 * Phase 3I.6 — Pure planners for rehearsal mark ADD/UPDATE/REMOVE.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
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
  MarkEnclosure,
  RehearsalLabelPolicy,
  RehearsalMarkEvent,
  RehearsalPlacement,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type {
  AddRehearsalMarkPayloadV1,
  RemoveRehearsalMarkPayloadV1,
  UpdateRehearsalMarkPayloadV1,
} from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { createScoreEventIdFactory } from "./eventIdentity";
import { wholesToQuarterBeats } from "./noteTimeBridge";
import {
  deriveRehearsalDisplayLabels,
  MARK_ENCLOSURES,
  REHEARSAL_LABEL_POLICIES,
  REHEARSAL_PLACEMENTS,
} from "./conductorMarkValidation";
import { validateEventScope } from "./validate";

export type PlannedRehearsalMutation = {
  kind: "create" | "update";
  eventId: ScoreEventId;
  legacyMeasureId: string;
  order: number;
  beat: number;
  labelPolicy: RehearsalLabelPolicy;
  label: string;
  enclosure: MarkEnclosure;
  placement: RehearsalPlacement;
};

export type RehearsalMarkPlanDetails = {
  mutation: PlannedRehearsalMutation;
  derivedLabels: ReadonlyMap<string, string>;
  noDomTextBounds: true;
  noPlaybackNavigation: true;
};

export type RemoveRehearsalMarkPlanDetails = {
  removedEventId: ScoreEventId;
  derivedLabelsAfter: ReadonlyMap<string, string>;
  eventIdsUnchangedExceptRemoved: true;
};

export type PlanRehearsalResult =
  | {
      ok: true;
      details: RehearsalMarkPlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

export type PlanRemoveRehearsalResult =
  | {
      ok: true;
      details: RemoveRehearsalMarkPlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

function fail(diagnostics: ScoreEventDiagnostic[]): PlanRehearsalResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function failRemove(
  diagnostics: ScoreEventDiagnostic[]
): PlanRemoveRehearsalResult {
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

function resolveLabel(
  policy: RehearsalLabelPolicy,
  text: string | undefined,
  diagnostics: ScoreEventDiagnostic[]
): string | null {
  if (policy === "explicit") {
    const t = text?.trim() ?? "";
    if (!t) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REHEARSAL_INVALID,
          "error",
          "Explicit rehearsal marks require non-empty text"
        )
      );
      return null;
    }
    return t;
  }
  // Automatic policies store a placeholder; display is re-derived from sequence.
  return text?.trim() || "";
}

export function planAddRehearsalMark(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: AddRehearsalMarkPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanRehearsalResult {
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
  if (!timeline?.measures.length) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        "Timeline is required for rehearsal-mark editing"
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

  if (!REHEARSAL_LABEL_POLICIES.includes(input.payload.labelPolicy)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REHEARSAL_INVALID,
        "error",
        `Invalid labelPolicy "${String(input.payload.labelPolicy)}"`
      )
    );
    return fail(diagnostics);
  }

  const enclosure = input.payload.enclosure ?? "none";
  if (!MARK_ENCLOSURES.includes(enclosure)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REHEARSAL_INVALID,
        "error",
        `Invalid enclosure "${String(enclosure)}"`
      )
    );
    return fail(diagnostics);
  }

  const placement = input.payload.placement ?? "above";
  if (!REHEARSAL_PLACEMENTS.includes(placement)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REHEARSAL_INVALID,
        "error",
        `Invalid placement "${String(placement)}"`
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
          "Rehearsal mark position must be a non-negative Rational"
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
        "Rehearsal mark position must be a valid Rational"
      )
    );
    return fail(diagnostics);
  }

  const scopeResult = validateEventScope({
    scope: input.payload.scope ?? { type: "global" },
    family: "rehearsalMark",
  });
  diagnostics.push(...scopeResult.diagnostics);
  if (!scopeResult.ok) return fail(diagnostics);

  const label = resolveLabel(
    input.payload.labelPolicy,
    input.payload.text,
    diagnostics
  );
  if (label === null) return fail(diagnostics);

  const events = input.state.scoreEvents.rehearsalMarkEvents;
  const existing = events.find(
    (e) =>
      measureIndexFromId(e.position.measureId) === target.order &&
      beatsEqual(e.position.beat, beat)
  );
  const duplicatePolicy = input.payload.duplicateAnchorPolicy ?? "update";
  if (existing && duplicatePolicy === "reject") {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT,
        "error",
        `Rehearsal mark already exists at measure order ${target.order}`,
        [existing.id]
      )
    );
    return fail(diagnostics);
  }

  const mutation: PlannedRehearsalMutation = existing
    ? {
        kind: "update",
        eventId: asScoreEventId(existing.id),
        legacyMeasureId: measureIdFromIndex(target.order),
        order: target.order,
        beat,
        labelPolicy: input.payload.labelPolicy,
        label,
        enclosure,
        placement,
      }
    : {
        kind: "create",
        eventId: input.idFactory
          ? createScoreEventIdFactory(input.idFactory).nextScoreEventId(
              "rehearsal"
            )
          : asScoreEventId(`rehearsal-pending-${target.order}`),
        legacyMeasureId: measureIdFromIndex(target.order),
        order: target.order,
        beat,
        labelPolicy: input.payload.labelPolicy,
        label,
        enclosure,
        placement,
      };

  const projected: RehearsalMarkEvent[] = existing
    ? events.map((e) =>
        e.id === existing.id
          ? {
              ...e,
              position: {
                measureId: mutation.legacyMeasureId,
                beat: mutation.beat,
              },
              label: mutation.label,
              labelPolicy: mutation.labelPolicy,
              enclosure: mutation.enclosure,
              placement: mutation.placement,
            }
          : e
      )
    : [
        ...events,
        {
          id: String(mutation.eventId),
          position: {
            measureId: mutation.legacyMeasureId,
            beat: mutation.beat,
          },
          label: mutation.label,
          labelPolicy: mutation.labelPolicy,
          enclosure: mutation.enclosure,
          placement: mutation.placement,
        },
      ];

  const details: RehearsalMarkPlanDetails = {
    mutation,
    derivedLabels: deriveRehearsalDisplayLabels(projected),
    noDomTextBounds: true,
    noPlaybackNavigation: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    createdEventIds: mutation.kind === "create" ? [mutation.eventId] : [],
    updatedEventIds: mutation.kind === "update" ? [mutation.eventId] : [],
    affectedMeasureIds: [target.id],
    eventFamiliesChanged: ["rehearsalMark"],
    effectiveContextChanged: true,
    spacingLayoutContextChanged: true,
    navigationMetadataChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}

export function planUpdateRehearsalMark(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: UpdateRehearsalMarkPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRehearsalResult {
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

  const found = input.state.scoreEvents.rehearsalMarkEvents.find(
    (e) => e.id === String(input.payload.eventId)
  );
  if (!found) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Rehearsal mark "${String(input.payload.eventId)}" not found`,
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
            "Rehearsal mark position must be a non-negative Rational"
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
          "Rehearsal mark position must be a valid Rational"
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
        "Cannot resolve target measure for rehearsal mark update"
      )
    );
    return fail(diagnostics);
  }

  const labelPolicy =
    input.payload.labelPolicy ?? found.labelPolicy ?? "explicit";
  const text =
    input.payload.text === null
      ? undefined
      : input.payload.text !== undefined
        ? input.payload.text
        : found.label;
  const label = resolveLabel(labelPolicy, text, diagnostics);
  if (label === null) return fail(diagnostics);

  const enclosure =
    input.payload.enclosure === null
      ? "none"
      : (input.payload.enclosure ?? found.enclosure ?? "none");
  const placement =
    input.payload.placement === null
      ? "above"
      : (input.payload.placement ?? found.placement ?? "above");

  const mutation: PlannedRehearsalMutation = {
    kind: "update",
    eventId: asScoreEventId(found.id),
    legacyMeasureId: measureIdFromIndex(order),
    order,
    beat,
    labelPolicy,
    label,
    enclosure,
    placement,
  };

  const projected = input.state.scoreEvents.rehearsalMarkEvents.map((e) =>
    e.id === found.id
      ? {
          ...e,
          position: { measureId: mutation.legacyMeasureId, beat },
          label,
          labelPolicy,
          enclosure,
          placement,
        }
      : e
  );

  const details: RehearsalMarkPlanDetails = {
    mutation,
    derivedLabels: deriveRehearsalDisplayLabels(projected),
    noDomTextBounds: true,
    noPlaybackNavigation: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    updatedEventIds: [mutation.eventId],
    affectedMeasureIds: [targetMeasureId as MeasureId],
    eventFamiliesChanged: ["rehearsalMark"],
    effectiveContextChanged: true,
    spacingLayoutContextChanged: true,
    navigationMetadataChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}

export function planRemoveRehearsalMark(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: RemoveRehearsalMarkPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRemoveRehearsalResult {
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

  const found = input.state.scoreEvents.rehearsalMarkEvents.find(
    (e) => e.id === String(input.payload.eventId)
  );
  if (!found) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Rehearsal mark "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return failRemove(diagnostics);
  }

  const remaining = input.state.scoreEvents.rehearsalMarkEvents.filter(
    (e) => e.id !== found.id
  );

  const details: RemoveRehearsalMarkPlanDetails = {
    removedEventId: asScoreEventId(found.id),
    derivedLabelsAfter: deriveRehearsalDisplayLabels(remaining),
    eventIdsUnchangedExceptRemoved: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    removedEventIds: [details.removedEventId],
    eventFamiliesChanged: ["rehearsalMark"],
    effectiveContextChanged: true,
    spacingLayoutContextChanged: true,
    navigationMetadataChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}
