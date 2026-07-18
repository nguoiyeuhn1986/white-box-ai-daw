/**
 * Phase 3I.6 — Pure planners for navigation mark ADD/UPDATE/REMOVE.
 * Metadata only — no playback jump graph, no repeat expansion.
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
  NavigationMarkEvent,
  NavigationMarkKind,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type {
  AddNavigationMarkPayloadV1,
  RemoveNavigationMarkPayloadV1,
  UpdateNavigationMarkPayloadV1,
} from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { createScoreEventIdFactory } from "./eventIdentity";
import { wholesToQuarterBeats } from "./noteTimeBridge";
import {
  findDuplicateUniqueNavigation,
  kindRequiresTarget,
  validateNavigationKind,
} from "./conductorMarkValidation";
import { validateEventScope } from "./validate";

export type PlannedNavigationMutation = {
  kind: "create" | "update";
  eventId: ScoreEventId;
  legacyMeasureId: string;
  order: number;
  beat: number;
  navigationKind: NavigationMarkKind;
  label?: string;
  targetEventId?: ScoreEventId;
  allowUnresolvedTarget: boolean;
  targetUnresolved: boolean;
};

export type NavigationMarkPlanDetails = {
  mutation: PlannedNavigationMutation;
  noPlaybackJump: true;
  noRepeatExpansion: true;
};

export type RemoveNavigationMarkPlanDetails = {
  removedEventId: ScoreEventId;
};

export type PlanNavigationResult =
  | {
      ok: true;
      details: NavigationMarkPlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

export type PlanRemoveNavigationResult =
  | {
      ok: true;
      details: RemoveNavigationMarkPlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

function fail(diagnostics: ScoreEventDiagnostic[]): PlanNavigationResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function failRemove(
  diagnostics: ScoreEventDiagnostic[]
): PlanRemoveNavigationResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function existingNav(
  state: Readonly<CommandBusHistoryState>
): NavigationMarkEvent[] {
  return state.scoreEvents.navigationMarkEvents ?? [];
}

function resolveTarget(input: {
  kind: NavigationMarkKind;
  targetEventId?: ScoreEventId;
  policy: "requireResolved" | "allowUnresolved";
  events: readonly NavigationMarkEvent[];
  excludeId?: string;
  diagnostics: ScoreEventDiagnostic[];
}): { targetEventId?: ScoreEventId; unresolved: boolean } | null {
  if (!kindRequiresTarget(input.kind)) {
    return { unresolved: false };
  }
  if (!input.targetEventId) {
    if (input.policy === "allowUnresolved") {
      return { unresolved: true };
    }
    input.diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_NAVIGATION_TARGET_UNRESOLVED,
        "error",
        `Navigation kind "${input.kind}" requires a destination targetEventId`
      )
    );
    return null;
  }
  const found = input.events.find(
    (e) =>
      e.id === String(input.targetEventId) &&
      (!input.excludeId || e.id !== input.excludeId)
  );
  if (!found) {
    if (input.policy === "allowUnresolved") {
      return { targetEventId: input.targetEventId, unresolved: true };
    }
    input.diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_NAVIGATION_TARGET_UNRESOLVED,
        "error",
        `Navigation target "${String(input.targetEventId)}" not found`,
        [String(input.targetEventId)]
      )
    );
    return null;
  }
  return { targetEventId: input.targetEventId, unresolved: false };
}

export function planAddNavigationMark(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: AddNavigationMarkPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanNavigationResult {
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
        "Timeline is required for navigation-mark editing"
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

  if (!validateNavigationKind(input.payload.kind)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_NAVIGATION_INVALID,
        "error",
        `Navigation kind "${String(input.payload.kind)}" is not canonical`
      )
    );
    return fail(diagnostics);
  }

  const events = existingNav(input.state);
  const duplicate = findDuplicateUniqueNavigation(events, input.payload.kind);
  if (duplicate) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT,
        "error",
        `Duplicate unique navigation symbol "${input.payload.kind}"`,
        [duplicate.id]
      )
    );
    return fail(diagnostics);
  }

  if (
    (input.payload.kind === "repeatText" ||
      input.payload.kind === "customNavigationText") &&
    !(input.payload.label?.trim())
  ) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_NAVIGATION_INVALID,
        "error",
        `${input.payload.kind} requires non-empty label text`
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
          "Navigation mark position must be a non-negative Rational"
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
        "Navigation mark position must be a valid Rational"
      )
    );
    return fail(diagnostics);
  }

  const scopeResult = validateEventScope({
    scope: input.payload.scope ?? { type: "global" },
    family: "navigationMark",
  });
  diagnostics.push(...scopeResult.diagnostics);
  if (!scopeResult.ok) return fail(diagnostics);

  const policy = input.payload.targetResolutionPolicy ?? "requireResolved";
  const targetResolved = resolveTarget({
    kind: input.payload.kind,
    targetEventId: input.payload.targetEventId,
    policy,
    events,
    diagnostics,
  });
  if (!targetResolved) return fail(diagnostics);

  const eventId = input.idFactory
    ? createScoreEventIdFactory(input.idFactory).nextScoreEventId("nav")
    : asScoreEventId(`nav-pending-${target.order}-${input.payload.kind}`);

  const mutation: PlannedNavigationMutation = {
    kind: "create",
    eventId,
    legacyMeasureId: measureIdFromIndex(target.order),
    order: target.order,
    beat,
    navigationKind: input.payload.kind,
    ...(input.payload.label?.trim()
      ? { label: input.payload.label.trim() }
      : {}),
    ...(targetResolved.targetEventId
      ? { targetEventId: targetResolved.targetEventId }
      : {}),
    allowUnresolvedTarget: policy === "allowUnresolved",
    targetUnresolved: targetResolved.unresolved,
  };

  const details: NavigationMarkPlanDetails = {
    mutation,
    noPlaybackJump: true,
    noRepeatExpansion: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    createdEventIds: [eventId],
    affectedMeasureIds: [target.id],
    eventFamiliesChanged: ["navigationMark"],
    navigationMetadataChanged: true,
    spacingLayoutContextChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}

export function planUpdateNavigationMark(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: UpdateNavigationMarkPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanNavigationResult {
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

  const events = existingNav(input.state);
  const found = events.find((e) => e.id === String(input.payload.eventId));
  if (!found) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Navigation mark "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return fail(diagnostics);
  }

  const kind = input.payload.kind ?? found.kind;
  if (!validateNavigationKind(kind)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_NAVIGATION_INVALID,
        "error",
        `Navigation kind "${String(kind)}" is not canonical`
      )
    );
    return fail(diagnostics);
  }

  const duplicate = findDuplicateUniqueNavigation(
    events,
    kind,
    found.id
  );
  if (duplicate) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT,
        "error",
        `Duplicate unique navigation symbol "${kind}"`,
        [duplicate.id]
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
            "Navigation mark position must be a non-negative Rational"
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
          "Navigation mark position must be a valid Rational"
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
        "Cannot resolve target measure for navigation mark update"
      )
    );
    return fail(diagnostics);
  }

  const policy =
    input.payload.targetResolutionPolicy ??
    (found.allowUnresolvedTarget ? "allowUnresolved" : "requireResolved");
  const nextTargetId =
    input.payload.targetEventId === null
      ? undefined
      : input.payload.targetEventId !== undefined
        ? input.payload.targetEventId
        : found.targetEventId
          ? asScoreEventId(found.targetEventId)
          : undefined;

  const targetResolved = resolveTarget({
    kind,
    targetEventId: nextTargetId,
    policy,
    events,
    excludeId: found.id,
    diagnostics,
  });
  if (!targetResolved) return fail(diagnostics);

  const label =
    input.payload.label === null
      ? undefined
      : input.payload.label !== undefined
        ? input.payload.label.trim() || undefined
        : found.label;

  const mutation: PlannedNavigationMutation = {
    kind: "update",
    eventId: asScoreEventId(found.id),
    legacyMeasureId: measureIdFromIndex(order),
    order,
    beat,
    navigationKind: kind,
    ...(label !== undefined ? { label } : {}),
    ...(targetResolved.targetEventId
      ? { targetEventId: targetResolved.targetEventId }
      : {}),
    allowUnresolvedTarget: policy === "allowUnresolved",
    targetUnresolved: targetResolved.unresolved,
  };

  const details: NavigationMarkPlanDetails = {
    mutation,
    noPlaybackJump: true,
    noRepeatExpansion: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    updatedEventIds: [mutation.eventId],
    affectedMeasureIds: [targetMeasureId as MeasureId],
    eventFamiliesChanged: ["navigationMark"],
    navigationMetadataChanged: true,
    spacingLayoutContextChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}

export function planRemoveNavigationMark(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: RemoveNavigationMarkPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRemoveNavigationResult {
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

  const found = existingNav(input.state).find(
    (e) => e.id === String(input.payload.eventId)
  );
  if (!found) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Navigation mark "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return failRemove(diagnostics);
  }

  const details: RemoveNavigationMarkPlanDetails = {
    removedEventId: asScoreEventId(found.id),
  };

  const changeSet = normalizeScoreEventChangeSet({
    removedEventIds: [details.removedEventId],
    eventFamiliesChanged: ["navigationMark"],
    navigationMetadataChanged: true,
    spacingLayoutContextChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}
