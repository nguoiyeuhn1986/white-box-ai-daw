/**
 * Phase 3I.7 — Pure planners for ADD/UPDATE/REMOVE_SCORE_ANNOTATION_V1.
 * No pixel anchors. No HTML. No playback interpretation.
 * Distinct from Phase 3G expression/technique text.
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
  MarkEnclosure,
  ScoreAnnotationCategory,
  ScoreAnnotationEvent,
  ScoreAnnotationPlacement,
  ScoreAnnotationStyleToken,
  ScoreAnnotationVisibility,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type {
  AddScoreAnnotationPayloadV1,
  RemoveScoreAnnotationPayloadV1,
  UpdateScoreAnnotationPayloadV1,
} from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet, ScoreEventScope } from "./types";
import { createScoreEventIdFactory } from "./eventIdentity";
import { wholesToQuarterBeats } from "./noteTimeBridge";
import {
  normalizeAnnotationText,
  validateAnnotationCategory,
  validateAnnotationCategoryScope,
  validateAnnotationEnclosure,
  validateAnnotationPlacement,
  validateAnnotationStyleToken,
  validateAnnotationVisibility,
} from "./annotationValidation";
import { validateEventScope } from "./validate";

export type PlannedAnnotationMutation = {
  kind: "create" | "update";
  eventId: ScoreEventId;
  legacyMeasureId: string;
  order: number;
  beat: number;
  text: string;
  category: ScoreAnnotationCategory;
  scopeType: "global" | "instrument" | "staff";
  instrumentId?: InstrumentId;
  staffId?: StaffId;
  placement: ScoreAnnotationPlacement;
  styleToken: ScoreAnnotationStyleToken;
  enclosure: MarkEnclosure;
  visibility: ScoreAnnotationVisibility;
};

export type ScoreAnnotationPlanDetails = {
  mutation: PlannedAnnotationMutation;
  targetMeasureId: MeasureId;
  noPixelCoordinates: true;
  noHtmlPersistence: true;
  noPlaybackInterpretation: true;
  phase3gExpressionUnchanged: true;
};

export type RemoveScoreAnnotationPlanDetails = {
  removedEventId: ScoreEventId;
  affectedMeasureIds: readonly MeasureId[];
  noPlaybackInterpretation: true;
  phase3gExpressionUnchanged: true;
};

export type PlanScoreAnnotationResult =
  | {
      ok: true;
      details: ScoreAnnotationPlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

export type PlanRemoveScoreAnnotationResult =
  | {
      ok: true;
      details: RemoveScoreAnnotationPlanDetails;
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
): PlanScoreAnnotationResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function failRemove(
  diagnostics: ScoreEventDiagnostic[]
): PlanRemoveScoreAnnotationResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function existingAnnotations(
  state: Readonly<CommandBusHistoryState>
): ScoreAnnotationEvent[] {
  return state.scoreEvents.annotationEvents ?? [];
}

function scopeFromEvent(event: ScoreAnnotationEvent): ScoreEventScope {
  if (event.scopeType === "staff" && event.instrumentId && event.staffId) {
    return {
      type: "staff",
      instrumentId: event.instrumentId as InstrumentId,
      staffId: event.staffId as StaffId,
    };
  }
  if (event.scopeType === "instrument" && event.instrumentId) {
    return {
      type: "instrument",
      instrumentId: event.instrumentId as InstrumentId,
    };
  }
  return { type: "global" };
}

function resolveScopeFields(scope: ScoreEventScope): {
  scopeType: "global" | "instrument" | "staff";
  instrumentId?: InstrumentId;
  staffId?: StaffId;
} {
  if (scope.type === "staff") {
    return {
      scopeType: "staff",
      instrumentId: scope.instrumentId,
      staffId: scope.staffId,
    };
  }
  if (scope.type === "instrument") {
    return {
      scopeType: "instrument",
      instrumentId: scope.instrumentId,
    };
  }
  return { scopeType: "global" };
}

function validateCommonFields(input: {
  state: Readonly<CommandBusHistoryState>;
  scope: ScoreEventScope;
  category: ScoreAnnotationCategory;
  text: string;
  placement?: ScoreAnnotationPlacement;
  styleToken?: ScoreAnnotationStyleToken;
  enclosure?: MarkEnclosure;
  visibility?: ScoreAnnotationVisibility;
  diagnostics: ScoreEventDiagnostic[];
}): boolean {
  const topology = input.state.scoreTopology;
  const staffOwnership = topology
    ? new Map(topology.staves.map((s) => [String(s.id), String(s.instrumentId)]))
    : undefined;

  const scopeResult = validateEventScope({
    scope: input.scope,
    family: "scoreAnnotation",
    availableInstrumentIds: topology?.instruments.map((i) => i.id),
    availableStaffIds: topology?.staves.map((s) => s.id),
    staffOwnership,
  });
  input.diagnostics.push(...scopeResult.diagnostics);
  if (!scopeResult.ok) return false;

  if (!validateAnnotationCategory(input.category)) {
    input.diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_INVALID,
        "error",
        `Annotation category "${String(input.category)}" is not canonical`
      )
    );
    return false;
  }

  const catScope = validateAnnotationCategoryScope({
    category: input.category,
    scope: input.scope,
  });
  if (catScope) {
    input.diagnostics.push(catScope);
    return false;
  }

  const textResult = normalizeAnnotationText(input.text);
  input.diagnostics.push(...textResult.diagnostics);
  if (textResult.diagnostics.some((d) => d.severity === "error")) return false;

  for (const d of [
    validateAnnotationPlacement(input.placement),
    validateAnnotationStyleToken(input.styleToken),
    validateAnnotationEnclosure(input.enclosure),
    validateAnnotationVisibility(input.visibility),
  ]) {
    if (d) {
      input.diagnostics.push(d);
      return false;
    }
  }

  return true;
}

export function planAddScoreAnnotation(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: AddScoreAnnotationPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanScoreAnnotationResult {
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
        "Timeline is required for score-annotation editing"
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

  const textResult = normalizeAnnotationText(input.payload.text);
  if (
    !validateCommonFields({
      state: input.state,
      scope: input.payload.scope,
      category: input.payload.category,
      text: input.payload.text,
      placement: input.payload.placement,
      styleToken: input.payload.styleToken,
      enclosure: input.payload.enclosure,
      visibility: input.payload.visibility,
      diagnostics,
    })
  ) {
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
          "Annotation position must be a non-negative Rational"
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
        "Annotation position must be a valid Rational"
      )
    );
    return fail(diagnostics);
  }

  const scopeFields = resolveScopeFields(input.payload.scope);
  const eventId = input.idFactory
    ? createScoreEventIdFactory(input.idFactory).nextScoreEventId("annotation")
    : asScoreEventId(`annotation-pending-${target.order}`);

  const mutation: PlannedAnnotationMutation = {
    kind: "create",
    eventId,
    legacyMeasureId: measureIdFromIndex(target.order),
    order: target.order,
    beat,
    text: textResult.text,
    category: input.payload.category,
    ...scopeFields,
    placement: input.payload.placement ?? "above",
    styleToken: input.payload.styleToken ?? "default",
    enclosure:
      input.payload.enclosure ??
      (input.payload.category === "boxedText" ? "box" : "none"),
    visibility: input.payload.visibility ?? "always",
  };

  const details: ScoreAnnotationPlanDetails = {
    mutation,
    targetMeasureId: target.id,
    noPixelCoordinates: true,
    noHtmlPersistence: true,
    noPlaybackInterpretation: true,
    phase3gExpressionUnchanged: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    createdEventIds: [eventId],
    affectedMeasureIds: [target.id],
    affectedInstrumentIds: mutation.instrumentId
      ? [mutation.instrumentId]
      : [],
    affectedStaffIds: mutation.staffId ? [mutation.staffId] : [],
    eventFamiliesChanged: ["scoreAnnotation"],
    spacingLayoutContextChanged: true,
    systemStartSignatureChanged: mutation.placement === "system",
    navigationMetadataChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}

export function planUpdateScoreAnnotation(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: UpdateScoreAnnotationPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanScoreAnnotationResult {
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

  const found = existingAnnotations(input.state).find(
    (e) => e.id === String(input.payload.eventId)
  );
  if (!found) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Annotation "${String(input.payload.eventId)}" not found`,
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
            "Annotation position must be a non-negative Rational"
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
          "Annotation position must be a valid Rational"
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
        "Cannot resolve target measure for annotation update"
      )
    );
    return fail(diagnostics);
  }

  const scope = input.payload.scope ?? scopeFromEvent(found);
  const category = input.payload.category ?? found.category;
  const text =
    input.payload.text !== undefined ? input.payload.text : found.text;

  if (
    !validateCommonFields({
      state: input.state,
      scope,
      category,
      text,
      placement:
        input.payload.placement === null
          ? undefined
          : (input.payload.placement ?? found.placement),
      styleToken:
        input.payload.styleToken === null
          ? undefined
          : (input.payload.styleToken ?? found.styleToken),
      enclosure:
        input.payload.enclosure === null
          ? undefined
          : (input.payload.enclosure ?? found.enclosure),
      visibility:
        input.payload.visibility === null
          ? undefined
          : (input.payload.visibility ?? found.visibility),
      diagnostics,
    })
  ) {
    return fail(diagnostics);
  }

  const textResult = normalizeAnnotationText(text);
  const scopeFields = resolveScopeFields(scope);

  const mutation: PlannedAnnotationMutation = {
    kind: "update",
    eventId: asScoreEventId(found.id),
    legacyMeasureId: measureIdFromIndex(order),
    order,
    beat,
    text: textResult.text,
    category,
    ...scopeFields,
    placement:
      input.payload.placement === null
        ? "above"
        : (input.payload.placement ?? found.placement ?? "above"),
    styleToken:
      input.payload.styleToken === null
        ? "default"
        : (input.payload.styleToken ?? found.styleToken ?? "default"),
    enclosure:
      input.payload.enclosure === null
        ? "none"
        : (input.payload.enclosure ?? found.enclosure ?? "none"),
    visibility:
      input.payload.visibility === null
        ? "always"
        : (input.payload.visibility ?? found.visibility ?? "always"),
  };

  const details: ScoreAnnotationPlanDetails = {
    mutation,
    targetMeasureId,
    noPixelCoordinates: true,
    noHtmlPersistence: true,
    noPlaybackInterpretation: true,
    phase3gExpressionUnchanged: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    updatedEventIds: [mutation.eventId],
    affectedMeasureIds: [targetMeasureId],
    affectedInstrumentIds: mutation.instrumentId
      ? [mutation.instrumentId]
      : [],
    affectedStaffIds: mutation.staffId ? [mutation.staffId] : [],
    eventFamiliesChanged: ["scoreAnnotation"],
    spacingLayoutContextChanged: true,
    systemStartSignatureChanged: mutation.placement === "system",
    navigationMetadataChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}

export function planRemoveScoreAnnotation(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: RemoveScoreAnnotationPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanRemoveScoreAnnotationResult {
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

  const found = existingAnnotations(input.state).find(
    (e) => e.id === String(input.payload.eventId)
  );
  if (!found) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
        "error",
        `Annotation "${String(input.payload.eventId)}" not found`,
        [String(input.payload.eventId)]
      )
    );
    return failRemove(diagnostics);
  }

  const order = measureIndexFromId(found.position.measureId);
  const affected: MeasureId[] = [];
  const fromTimeline = input.state.timeline?.measures.find(
    (m) => m.order === order
  );
  if (fromTimeline) affected.push(fromTimeline.id);

  const details: RemoveScoreAnnotationPlanDetails = {
    removedEventId: asScoreEventId(found.id),
    affectedMeasureIds: Object.freeze([...affected]),
    noPlaybackInterpretation: true,
    phase3gExpressionUnchanged: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    removedEventIds: [details.removedEventId],
    affectedMeasureIds: affected,
    affectedInstrumentIds: found.instrumentId
      ? [found.instrumentId as InstrumentId]
      : [],
    affectedStaffIds: found.staffId ? [found.staffId as StaffId] : [],
    eventFamiliesChanged: ["scoreAnnotation"],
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
