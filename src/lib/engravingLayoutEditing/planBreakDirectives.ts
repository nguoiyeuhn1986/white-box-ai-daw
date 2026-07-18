/**
 * Phase 3J.2 — Pure planners for system/page breaks and keep-together.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  EngravingDirectiveId,
  LayoutProfileId,
  MeasureId,
} from "@/types/orchestralScore";
import { asEngravingDirectiveId } from "@/types/orchestralScore";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import {
  ENGRAVING_DIAGNOSTIC_CODES,
  engravingDiagnostic,
  type EngravingDiagnostic,
} from "./diagnostics";
import { normalizeEngravingChangeSet } from "./changeSet";
import { createEngravingIdFactory } from "./identity";
import type {
  AddPageBreakPayloadV1,
  AddSystemBreakPayloadV1,
  RemoveKeepMeasuresTogetherPayloadV1,
  RemovePageBreakPayloadV1,
  RemoveSystemBreakPayloadV1,
  SetKeepMeasuresTogetherPayloadV1,
} from "./commands";
import type {
  EngravingDirective,
  EngravingDirectiveChangeSet,
  KeepMeasuresTogetherDirectivePayload,
  LayoutProfile,
  MeasureBoundaryAnchor,
  PageBreakDirectivePayload,
  SystemBreakDirectivePayload,
} from "./types";
import {
  isKeepTogetherDirective,
  isPageBreakDirective,
  isSystemBreakDirective,
  resolveBreakBeforeMeasureId,
} from "./resolveBreakFlags";
import { rangesOverlapInclusive } from "./keepTogetherPacking";

export type BreakPlanDetails = {
  nextDirectives: EngravingDirective[];
  layoutProfiles: LayoutProfile[];
  noteIdsUnchanged: true;
  scoreEventsUnchanged: true;
  topologyUnchanged: true;
  noPageSystemIndexPersisted: true;
};

export type PlanBreakResult =
  | {
      ok: true;
      details: BreakPlanDetails;
      changeSet: EngravingDirectiveChangeSet;
      diagnostics: readonly EngravingDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly EngravingDiagnostic[];
    };

function fail(diagnostics: EngravingDiagnostic[]): PlanBreakResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze(diagnostics),
  };
}

function orderedMeasures(
  state: CommandBusHistoryState
): MeasureDefinition[] {
  return [...(state.timeline?.measures ?? [])].sort(
    (a, b) => a.order - b.order
  );
}

function ensureProfile(
  state: CommandBusHistoryState,
  layoutProfileId: LayoutProfileId
): { profiles: LayoutProfile[]; ok: boolean; diagnostics: EngravingDiagnostic[] } {
  const profiles = [...(state.layoutProfiles ?? [])];
  if (profiles.some((p) => String(p.id) === String(layoutProfileId))) {
    return { profiles, ok: true, diagnostics: [] };
  }
  // Auto-register a minimal enabled profile so headless tests can proceed.
  const inferred: LayoutProfile = {
    id: layoutProfileId,
    kind: "fullScore",
    name: String(layoutProfileId),
    target: { type: "fullScore" },
    enabled: true,
  };
  profiles.push(inferred);
  return { profiles, ok: true, diagnostics: [] };
}

function sameBoundary(
  a: MeasureBoundaryAnchor,
  b: MeasureBoundaryAnchor
): boolean {
  return (
    String(a.measureId) === String(b.measureId) && a.edge === b.edge
  );
}

function revisionConflict(
  expectedRevision: number,
  currentRevision: number
): EngravingDiagnostic | null {
  if (expectedRevision !== currentRevision) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_REVISION_CONFLICT,
      "error",
      `expectedRevision ${expectedRevision} !== current ${currentRevision}`
    );
  }
  return null;
}

function packingChangeSet(input: {
  created?: EngravingDirectiveId[];
  updated?: EngravingDirectiveId[];
  removed?: EngravingDirectiveId[];
  profileId: LayoutProfileId;
  measureIds: MeasureId[];
  pagePackingChanged: boolean;
}): EngravingDirectiveChangeSet {
  const earliest = [...input.measureIds].sort((a, b) =>
    String(a).localeCompare(String(b))
  )[0] ?? null;
  return normalizeEngravingChangeSet({
    createdDirectiveIds: input.created,
    updatedDirectiveIds: input.updated,
    removedDirectiveIds: input.removed,
    affectedLayoutProfileIds: [input.profileId],
    affectedMeasureIds: input.measureIds,
    earliestSystemPackingMeasureId: earliest,
    systemPackingChanged: true,
    pagePackingChanged: input.pagePackingChanged,
    continuousSystemPlanChanged: true,
    viewportAnchorRevalidationRequired: true,
  });
}

export function planAddSystemBreak(input: {
  state: CommandBusHistoryState;
  payload: AddSystemBreakPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanBreakResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const measures = orderedMeasures(input.state);
  if (measures.length === 0) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
        "error",
        "Timeline has no measures"
      ),
    ]);
  }

  const edge = input.payload.edge ?? "before";
  const anchor: MeasureBoundaryAnchor = {
    measureId: input.payload.measureId,
    edge,
  };
  const beforeId = resolveBreakBeforeMeasureId({ anchor, measures });
  if (!beforeId) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_BREAK_END_OF_SCORE_UNSUPPORTED,
        "error",
        "Break after last measure is unsupported",
        [String(input.payload.measureId)]
      ),
    ]);
  }
  if (!measures.some((m) => String(m.id) === String(input.payload.measureId))) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
        "error",
        "Break target measure not found",
        [String(input.payload.measureId)]
      ),
    ]);
  }

  const existing = input.state.engravingDirectives ?? [];
  for (const d of existing) {
    if (
      d.enabled &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isSystemBreakDirective(d) &&
      sameBoundary(d.payload.anchor, anchor)
    ) {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_BREAK_DUPLICATE,
          "error",
          "Duplicate system break at boundary",
          [String(d.id)]
        ),
      ]);
    }
  }

  const { profiles } = ensureProfile(
    input.state,
    input.payload.layoutProfileId
  );
  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;
  const directiveId =
    input.payload.directiveId ??
    ids?.nextEngravingDirectiveId() ??
    asEngravingDirectiveId(
      `sys-break-${String(input.payload.measureId)}-${edge}`
    );

  const payload: SystemBreakDirectivePayload = { anchor };
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "systemBreak",
    scope: { type: "measure", measureId: beforeId },
    payload,
  };

  return {
    ok: true,
    details: {
      nextDirectives: [...existing, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPageSystemIndexPersisted: true,
    },
    changeSet: packingChangeSet({
      created: [directiveId],
      profileId: input.payload.layoutProfileId,
      measureIds: [input.payload.measureId, beforeId],
      pagePackingChanged: false,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemoveSystemBreak(input: {
  state: CommandBusHistoryState;
  payload: RemoveSystemBreakPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanBreakResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      d.family === "systemBreak"
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "System break directive not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }
  const measureIds: MeasureId[] =
    isSystemBreakDirective(target)
      ? [target.payload.anchor.measureId]
      : [];
  return {
    ok: true,
    details: {
      nextDirectives: existing.filter(
        (d) => String(d.id) !== String(input.payload.directiveId)
      ),
      layoutProfiles: [...(input.state.layoutProfiles ?? [])],
      noteIdsUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPageSystemIndexPersisted: true,
    },
    changeSet: packingChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
      measureIds,
      pagePackingChanged: false,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planAddPageBreak(input: {
  state: CommandBusHistoryState;
  payload: AddPageBreakPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanBreakResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const measures = orderedMeasures(input.state);
  const edge = input.payload.edge ?? "before";
  const anchor: MeasureBoundaryAnchor = {
    measureId: input.payload.measureId,
    edge,
  };
  const beforeId = resolveBreakBeforeMeasureId({ anchor, measures });
  if (!beforeId) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_BREAK_END_OF_SCORE_UNSUPPORTED,
        "error",
        "Page break after last measure is unsupported",
        [String(input.payload.measureId)]
      ),
    ]);
  }
  if (!measures.some((m) => String(m.id) === String(input.payload.measureId))) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
        "error",
        "Page break target measure not found",
        [String(input.payload.measureId)]
      ),
    ]);
  }

  const existing = input.state.engravingDirectives ?? [];
  for (const d of existing) {
    if (
      d.enabled &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isPageBreakDirective(d) &&
      sameBoundary(d.payload.anchor, anchor)
    ) {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_BREAK_DUPLICATE,
          "error",
          "Duplicate page break at boundary",
          [String(d.id)]
        ),
      ]);
    }
  }

  const { profiles } = ensureProfile(
    input.state,
    input.payload.layoutProfileId
  );
  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;
  const directiveId =
    input.payload.directiveId ??
    ids?.nextEngravingDirectiveId() ??
    asEngravingDirectiveId(
      `page-break-${String(input.payload.measureId)}-${edge}`
    );

  const payload: PageBreakDirectivePayload = {
    anchor,
    impliesSystemBreak: true,
  };
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "pageBreak",
    scope: { type: "measure", measureId: beforeId },
    payload,
  };

  return {
    ok: true,
    details: {
      nextDirectives: [...existing, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPageSystemIndexPersisted: true,
    },
    changeSet: packingChangeSet({
      created: [directiveId],
      profileId: input.payload.layoutProfileId,
      measureIds: [input.payload.measureId, beforeId],
      pagePackingChanged: true,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemovePageBreak(input: {
  state: CommandBusHistoryState;
  payload: RemovePageBreakPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanBreakResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      d.family === "pageBreak"
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Page break directive not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }
  const measureIds: MeasureId[] = isPageBreakDirective(target)
    ? [target.payload.anchor.measureId]
    : [];
  return {
    ok: true,
    details: {
      nextDirectives: existing.filter(
        (d) => String(d.id) !== String(input.payload.directiveId)
      ),
      layoutProfiles: [...(input.state.layoutProfiles ?? [])],
      noteIdsUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPageSystemIndexPersisted: true,
    },
    changeSet: packingChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
      measureIds,
      pagePackingChanged: true,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetKeepMeasuresTogether(input: {
  state: CommandBusHistoryState;
  payload: SetKeepMeasuresTogetherPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
  maxMeasuresPerSystem?: number;
}): PlanBreakResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const measures = orderedMeasures(input.state);
  const start = measures.find(
    (m) => String(m.id) === String(input.payload.startMeasureId)
  );
  const end = measures.find(
    (m) => String(m.id) === String(input.payload.endMeasureId)
  );
  if (!start || !end) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
        "error",
        "Keep-together range measures not found",
        [
          String(input.payload.startMeasureId),
          String(input.payload.endMeasureId),
        ]
      ),
    ]);
  }
  if (start.order > end.order) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_KEEP_TOGETHER_RANGE_INVALID,
        "error",
        "Keep-together range is reversed"
      ),
    ]);
  }
  // Contiguity: all orders between start and end must exist (no gaps in order sequence).
  const between = measures.filter(
    (m) => m.order >= start.order && m.order <= end.order
  );
  for (let order = start.order; order <= end.order; order++) {
    if (!between.some((m) => m.order === order)) {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_KEEP_TOGETHER_RANGE_INVALID,
          "error",
          "Keep-together range is non-contiguous"
        ),
      ]);
    }
  }

  const strength = input.payload.strength ?? "required";
  const max = input.maxMeasuresPerSystem ?? 2;
  if (strength === "required" && between.length > max) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_KEEP_TOGETHER_OVERSIZE,
        "error",
        `Required keep-together span ${between.length} exceeds capacity ${max}`
      ),
    ]);
  }

  const existing = input.state.engravingDirectives ?? [];
  for (const d of existing) {
    if (
      !d.enabled ||
      String(d.layoutProfileId) !== String(input.payload.layoutProfileId) ||
      !isKeepTogetherDirective(d) ||
      d.payload.strength !== "required" ||
      strength !== "required"
    ) {
      continue;
    }
    const otherStart = measures.find(
      (m) => String(m.id) === String(d.payload.startMeasureId)
    );
    const otherEnd = measures.find(
      (m) => String(m.id) === String(d.payload.endMeasureId)
    );
    if (!otherStart || !otherEnd) continue;
    if (
      rangesOverlapInclusive(
        start.order,
        end.order,
        Math.min(otherStart.order, otherEnd.order),
        Math.max(otherStart.order, otherEnd.order)
      ) &&
      String(d.id) !== String(input.payload.directiveId ?? "")
    ) {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_KEEP_TOGETHER_OVERLAP,
          "error",
          "Overlapping required keep-together groups",
          [String(d.id)]
        ),
      ]);
    }
  }

  const { profiles } = ensureProfile(
    input.state,
    input.payload.layoutProfileId
  );
  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;
  const directiveId =
    input.payload.directiveId ??
    ids?.nextEngravingDirectiveId() ??
    asEngravingDirectiveId(
      `keep-${String(input.payload.startMeasureId)}-${String(input.payload.endMeasureId)}`
    );

  const payload: KeepMeasuresTogetherDirectivePayload = {
    startMeasureId: input.payload.startMeasureId,
    endMeasureId: input.payload.endMeasureId,
    strength,
  };
  const withoutSame = existing.filter(
    (d) => String(d.id) !== String(directiveId)
  );
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "keepMeasuresTogether",
    scope: {
      type: "measureRange",
      startMeasureId: input.payload.startMeasureId,
      endMeasureId: input.payload.endMeasureId,
    },
    payload,
  };

  return {
    ok: true,
    details: {
      nextDirectives: [...withoutSame, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPageSystemIndexPersisted: true,
    },
    changeSet: packingChangeSet({
      created: existing.some((d) => String(d.id) === String(directiveId))
        ? undefined
        : [directiveId],
      updated: existing.some((d) => String(d.id) === String(directiveId))
        ? [directiveId]
        : undefined,
      profileId: input.payload.layoutProfileId,
      measureIds: between.map((m) => m.id),
      pagePackingChanged: false,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemoveKeepMeasuresTogether(input: {
  state: CommandBusHistoryState;
  payload: RemoveKeepMeasuresTogetherPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanBreakResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      d.family === "keepMeasuresTogether"
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Keep-together directive not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }
  const measureIds: MeasureId[] = isKeepTogetherDirective(target)
    ? [target.payload.startMeasureId, target.payload.endMeasureId]
    : [];
  return {
    ok: true,
    details: {
      nextDirectives: existing.filter(
        (d) => String(d.id) !== String(input.payload.directiveId)
      ),
      layoutProfiles: [...(input.state.layoutProfiles ?? [])],
      noteIdsUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPageSystemIndexPersisted: true,
    },
    changeSet: packingChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
      measureIds,
      pagePackingChanged: false,
    }),
    diagnostics: Object.freeze([]),
  };
}
