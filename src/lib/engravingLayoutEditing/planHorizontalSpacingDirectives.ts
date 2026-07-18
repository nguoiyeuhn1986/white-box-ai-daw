/**
 * Phase 3J.5 — Pure planners for measure-width / horizontal spacing directives.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  EngravingDirectiveId,
  LayoutProfileId,
  MeasureId,
} from "@/types/orchestralScore";
import { asEngravingDirectiveId } from "@/types/orchestralScore";
import {
  ENGRAVING_DIAGNOSTIC_CODES,
  engravingDiagnostic,
  type EngravingDiagnostic,
} from "./diagnostics";
import { normalizeEngravingChangeSet } from "./changeSet";
import { createEngravingIdFactory } from "./identity";
import type {
  RemoveMeasureWidthOverridePayloadV1,
  SetHorizontalSpacingPolicyPayloadV1,
  SetMeasureRangeSpacingOverridePayloadV1,
  SetMeasureWidthOverridePayloadV1,
} from "./commands";
import type {
  EngravingDirective,
  EngravingDirectiveChangeSet,
  HorizontalSpacingPolicyPayload,
  LayoutProfile,
  MeasureRangeSpacingOverridePayload,
  MeasureWidthOverridePayload,
  MeasureWidthPolicy,
} from "./types";
import {
  deriveMeasureWidthContentHints,
  isHorizontalSpacingPolicyDirective,
  isMeasureRangeSpacingDirective,
  isMeasureWidthDirective,
  resolveMeasureWidth,
  validateHorizontalSpacingPolicy,
  validateMeasureWidthPolicyUnit,
} from "./resolveMeasureWidth";

export type HorizontalPlanDetails = {
  nextDirectives: EngravingDirective[];
  layoutProfiles: LayoutProfile[];
  noteIdsUnchanged: true;
  noteTimingUnchanged: true;
  scoreEventsUnchanged: true;
  topologyUnchanged: true;
  noPersistedXCoordinates: true;
};

export type PlanHorizontalResult =
  | {
      ok: true;
      details: HorizontalPlanDetails;
      changeSet: EngravingDirectiveChangeSet;
      diagnostics: readonly EngravingDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly EngravingDiagnostic[];
    };

function fail(diagnostics: EngravingDiagnostic[]): PlanHorizontalResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze(diagnostics),
  };
}

function ensureProfile(
  state: CommandBusHistoryState,
  layoutProfileId: LayoutProfileId
): { profiles: LayoutProfile[] } {
  const profiles = [...(state.layoutProfiles ?? [])];
  if (profiles.some((p) => String(p.id) === String(layoutProfileId))) {
    return { profiles };
  }
  profiles.push({
    id: layoutProfileId,
    kind: "fullScore",
    name: String(layoutProfileId),
    target: { type: "fullScore" },
    enabled: true,
  });
  return { profiles };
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

function horizontalChangeSet(input: {
  created?: EngravingDirectiveId[];
  updated?: EngravingDirectiveId[];
  removed?: EngravingDirectiveId[];
  profileId: LayoutProfileId;
  measureIds?: MeasureId[];
}): EngravingDirectiveChangeSet {
  const earliest =
    input.measureIds && input.measureIds.length > 0
      ? [...input.measureIds].sort((a, b) =>
          String(a).localeCompare(String(b))
        )[0]!
      : null;
  return normalizeEngravingChangeSet({
    createdDirectiveIds: input.created,
    updatedDirectiveIds: input.updated,
    removedDirectiveIds: input.removed,
    affectedLayoutProfileIds: [input.profileId],
    affectedMeasureIds: input.measureIds,
    earliestSystemPackingMeasureId: earliest,
    horizontalLayoutChanged: true,
    systemPackingChanged: true,
    pagePackingChanged: true,
    continuousSystemPlanChanged: true,
    viewportAnchorRevalidationRequired: true,
  });
}

function validatePolicy(
  policy: MeasureWidthPolicy
): EngravingDiagnostic | null {
  const result = validateMeasureWidthPolicyUnit(policy);
  if (result.ok) return null;
  if (result.reason === "zeroOrNegative") {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MEASURE_WIDTH_INVALID,
      "error",
      "Measure width must be finite and positive"
    );
  }
  if (result.reason === "invalidFactor") {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MEASURE_WIDTH_INVALID,
      "error",
      "Scale factor must be a positive finite number"
    );
  }
  return engravingDiagnostic(
    ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_UNIT_INVALID,
    "error",
    "Measure width unit is invalid"
  );
}

function findMeasure(
  state: CommandBusHistoryState,
  measureId: MeasureId
): boolean {
  const measures = state.timeline?.measures ?? [];
  if (measures.length === 0) return true;
  return measures.some((m) => String(m.id) === String(measureId));
}

function checkFixedOverflow(input: {
  state: CommandBusHistoryState;
  layoutProfileId: LayoutProfileId;
  measureId: MeasureId;
  policy: MeasureWidthPolicy;
  directives: readonly EngravingDirective[];
}): EngravingDiagnostic | null {
  if (input.policy.type !== "fixed") return null;
  if (input.policy.overflowPolicy !== "reject") return null;

  const probe: EngravingDirective = {
    id: asEngravingDirectiveId("probe-width"),
    layoutProfileId: input.layoutProfileId,
    enabled: true,
    family: "measureWidth",
    scope: { type: "measure", measureId: input.measureId },
    payload: { measureId: input.measureId, policy: input.policy },
  };
  const resolved = resolveMeasureWidth({
    layoutProfileId: input.layoutProfileId,
    directives: [...input.directives, probe],
    measureId: input.measureId,
    state: input.state,
    contentHints: deriveMeasureWidthContentHints({
      measureId: input.measureId,
      state: input.state,
    }),
  });
  if ("rejected" in resolved && resolved.rejected) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MEASURE_WIDTH_OVERFLOW_REJECTED,
      "error",
      "Fixed measure width is below safe minimum under reject overflow policy",
      [String(input.measureId)]
    );
  }
  return null;
}

export function planSetMeasureWidthOverride(input: {
  state: CommandBusHistoryState;
  payload: SetMeasureWidthOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanHorizontalResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  if (!findMeasure(input.state, input.payload.measureId)) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
        "error",
        "Measure not found for width override",
        [String(input.payload.measureId)]
      ),
    ]);
  }

  const policyDiag = validatePolicy(input.payload.policy);
  if (policyDiag) return fail([policyDiag]);

  const existing = input.state.engravingDirectives ?? [];
  const overflowDiag = checkFixedOverflow({
    state: input.state,
    layoutProfileId: input.payload.layoutProfileId,
    measureId: input.payload.measureId,
    policy: input.payload.policy,
    directives: existing.filter(
      (d) =>
        !(
          isMeasureWidthDirective(d) &&
          String(d.payload.measureId) === String(input.payload.measureId) &&
          String(d.layoutProfileId) === String(input.payload.layoutProfileId)
        )
    ),
  });
  if (overflowDiag) return fail([overflowDiag]);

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
    asEngravingDirectiveId(`mwidth-${String(input.payload.measureId)}`);

  const payload: MeasureWidthOverridePayload = {
    measureId: input.payload.measureId,
    policy: input.payload.policy,
  };

  const withoutSame = existing.filter((d) => {
    if (String(d.id) === String(directiveId)) return false;
    if (
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isMeasureWidthDirective(d) &&
      String(d.payload.measureId) === String(input.payload.measureId)
    ) {
      return false;
    }
    return true;
  });

  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "measureWidth",
    scope: { type: "measure", measureId: input.payload.measureId },
    payload,
  };

  const updating = existing.some((d) => String(d.id) === String(directiveId));
  return {
    ok: true,
    details: {
      nextDirectives: [...withoutSame, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      noteTimingUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPersistedXCoordinates: true,
    },
    changeSet: horizontalChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      measureIds: [input.payload.measureId],
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemoveMeasureWidthOverride(input: {
  state: CommandBusHistoryState;
  payload: RemoveMeasureWidthOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanHorizontalResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      (isMeasureWidthDirective(d) ||
        isMeasureRangeSpacingDirective(d) ||
        isHorizontalSpacingPolicyDirective(d))
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Measure width / horizontal spacing directive not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }
  const measureIds = isMeasureWidthDirective(target)
    ? [target.payload.measureId]
    : isMeasureRangeSpacingDirective(target)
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
      noteTimingUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPersistedXCoordinates: true,
    },
    changeSet: horizontalChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
      measureIds,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetHorizontalSpacingPolicy(input: {
  state: CommandBusHistoryState;
  payload: SetHorizontalSpacingPolicyPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanHorizontalResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  if (
    !input.payload.policy ||
    !validateHorizontalSpacingPolicy(input.payload.policy).ok
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HORIZONTAL_POLICY_INVALID,
        "error",
        "Horizontal spacing policy is invalid"
      ),
    ]);
  }

  const { profiles } = ensureProfile(
    input.state,
    input.payload.layoutProfileId
  );
  const existing = input.state.engravingDirectives ?? [];
  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;
  const directiveId =
    input.payload.directiveId ??
    ids?.nextEngravingDirectiveId() ??
    asEngravingDirectiveId(
      `hspace-${String(input.payload.layoutProfileId)}`
    );

  const payload: HorizontalSpacingPolicyPayload = {
    policy: input.payload.policy,
  };

  const withoutSame = existing.filter((d) => {
    if (String(d.id) === String(directiveId)) return false;
    if (
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isHorizontalSpacingPolicyDirective(d)
    ) {
      return false;
    }
    return true;
  });

  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "horizontalSpacing",
    scope: { type: "document" },
    payload,
  };

  const updating = existing.some((d) => String(d.id) === String(directiveId));
  return {
    ok: true,
    details: {
      nextDirectives: [...withoutSame, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      noteTimingUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPersistedXCoordinates: true,
    },
    changeSet: horizontalChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetMeasureRangeSpacingOverride(input: {
  state: CommandBusHistoryState;
  payload: SetMeasureRangeSpacingOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanHorizontalResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  if (
    !findMeasure(input.state, input.payload.startMeasureId) ||
    !findMeasure(input.state, input.payload.endMeasureId)
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MEASURE_RANGE_SPACING_INVALID,
        "error",
        "Measure-range spacing targets missing measures",
        [
          String(input.payload.startMeasureId),
          String(input.payload.endMeasureId),
        ]
      ),
    ]);
  }

  const measures = [...(input.state.timeline?.measures ?? [])].sort(
    (a, b) => a.order - b.order
  );
  const start = measures.find(
    (m) => String(m.id) === String(input.payload.startMeasureId)
  );
  const end = measures.find(
    (m) => String(m.id) === String(input.payload.endMeasureId)
  );
  if (start && end && start.order > end.order) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MEASURE_RANGE_SPACING_INVALID,
        "error",
        "Measure-range spacing is reversed"
      ),
    ]);
  }

  const policyDiag = validatePolicy(input.payload.policy);
  if (policyDiag) return fail([policyDiag]);

  const covered =
    start && end
      ? measures
          .filter((m) => m.order >= start.order && m.order <= end.order)
          .map((m) => m.id)
      : [input.payload.startMeasureId, input.payload.endMeasureId];

  const existing = input.state.engravingDirectives ?? [];
  for (const mid of covered) {
    const overflowDiag = checkFixedOverflow({
      state: input.state,
      layoutProfileId: input.payload.layoutProfileId,
      measureId: mid,
      policy: input.payload.policy,
      directives: existing,
    });
    if (overflowDiag) return fail([overflowDiag]);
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
      `mrangespace-${String(input.payload.startMeasureId)}-${String(input.payload.endMeasureId)}`
    );

  const payload: MeasureRangeSpacingOverridePayload = {
    startMeasureId: input.payload.startMeasureId,
    endMeasureId: input.payload.endMeasureId,
    policy: input.payload.policy,
  };

  const withoutSame = existing.filter((d) => {
    if (String(d.id) === String(directiveId)) return false;
    if (
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isMeasureRangeSpacingDirective(d) &&
      String(d.payload.startMeasureId) ===
        String(input.payload.startMeasureId) &&
      String(d.payload.endMeasureId) === String(input.payload.endMeasureId)
    ) {
      return false;
    }
    return true;
  });

  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "measureRangeSpacing",
    scope: {
      type: "measureRange",
      startMeasureId: input.payload.startMeasureId,
      endMeasureId: input.payload.endMeasureId,
    },
    payload,
  };

  const updating = existing.some((d) => String(d.id) === String(directiveId));
  return {
    ok: true,
    details: {
      nextDirectives: [...withoutSame, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      noteTimingUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPersistedXCoordinates: true,
    },
    changeSet: horizontalChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      measureIds: covered,
    }),
    diagnostics: Object.freeze([]),
  };
}
