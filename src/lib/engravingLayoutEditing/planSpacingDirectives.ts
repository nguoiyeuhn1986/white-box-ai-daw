/**
 * Phase 3J.4 — Pure planners for vertical / family / system spacing directives.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  EngravingDirectiveId,
  LayoutProfileId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import { asEngravingDirectiveId } from "@/types/orchestralScore";
import {
  ENGRAVING_DIAGNOSTIC_CODES,
  engravingDiagnostic,
  type EngravingDiagnostic,
} from "./diagnostics";
import { normalizeEngravingChangeSet } from "./changeSet";
import { createEngravingIdFactory } from "./identity";
import { validateEngravingUnit } from "./validate";
import type {
  RemoveVerticalSpacingOverridePayloadV1,
  SetFamilySpacingOverridePayloadV1,
  SetSystemSpacingPolicyPayloadV1,
  SetVerticalSpacingOverridePayloadV1,
} from "./commands";
import type {
  EngravingDirective,
  EngravingDirectiveChangeSet,
  EngravingUnit,
  FamilySpacingOverridePayload,
  LayoutProfile,
  SystemSpacingPolicyPayload,
  VerticalSpacingOverridePayload,
  VerticalSpacingTarget,
} from "./types";
import {
  applyCollisionPolicy,
  computeSafeMinimumStaffSpace,
  CANONICAL_VERTICAL_SPACING_DEFAULTS,
  engravingUnitToStaffSpace,
  isFamilySpacingDirective,
  isSystemSpacingPolicyDirective,
  isVerticalSpacingDirective,
  measureIdsFromTarget,
  staffIdsFromTarget,
  targetKey,
} from "./resolveVerticalSpacing";

export type SpacingPlanDetails = {
  nextDirectives: EngravingDirective[];
  layoutProfiles: LayoutProfile[];
  noteIdsUnchanged: true;
  scoreEventsUnchanged: true;
  topologyUnchanged: true;
  noPersistedYCoordinates: true;
};

export type PlanSpacingResult =
  | {
      ok: true;
      details: SpacingPlanDetails;
      changeSet: EngravingDirectiveChangeSet;
      diagnostics: readonly EngravingDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly EngravingDiagnostic[];
    };

function fail(diagnostics: EngravingDiagnostic[]): PlanSpacingResult {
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

function spacingChangeSet(input: {
  created?: EngravingDirectiveId[];
  updated?: EngravingDirectiveId[];
  removed?: EngravingDirectiveId[];
  profileId: LayoutProfileId;
  measureIds?: MeasureId[];
  staffIds?: StaffId[];
  familyIds?: string[];
}): EngravingDirectiveChangeSet {
  return normalizeEngravingChangeSet({
    createdDirectiveIds: input.created,
    updatedDirectiveIds: input.updated,
    removedDirectiveIds: input.removed,
    affectedLayoutProfileIds: [input.profileId],
    affectedMeasureIds: input.measureIds,
    affectedStaffIds: input.staffIds,
    affectedFamilyIds: input.familyIds,
    verticalLayoutChanged: true,
    systemPackingChanged: true,
    pagePackingChanged: true,
    continuousSystemPlanChanged: true,
    viewportAnchorRevalidationRequired: true,
  });
}

function validateSpacingValue(
  spacing: EngravingUnit,
  options?: { allowSystemMillimeter?: boolean; target?: VerticalSpacingTarget }
): EngravingDiagnostic | null {
  const unitResult = validateEngravingUnit(spacing);
  if (!unitResult.ok) {
    return unitResult.diagnostics[0] ?? null;
  }
  if (spacing.value < 0) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_NEGATIVE_REJECTED,
      "error",
      "Negative spacing values are rejected"
    );
  }
  // Staff/family gaps must use staff-space.
  const staffFamilyTarget =
    options?.target &&
    (options.target.type === "afterStaff" ||
      options.target.type === "beforeStaff" ||
      options.target.type === "betweenStaves" ||
      options.target.type === "afterFamily");
  if (staffFamilyTarget && spacing.unit !== "staffSpace") {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_UNIT_MISMATCH,
      "error",
      "Staff/family gaps must use staff-space units"
    );
  }
  const ss = engravingUnitToStaffSpace(spacing);
  if (ss > CANONICAL_VERTICAL_SPACING_DEFAULTS.betweenSystems * 8) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_EXCESSIVE,
      "error",
      "Spacing value exceeds conservative maximum"
    );
  }
  return null;
}

function validateTarget(
  state: CommandBusHistoryState,
  target: VerticalSpacingTarget
): EngravingDiagnostic | null {
  const staves = state.scoreTopology?.staves ?? [];
  const measures = state.timeline?.measures ?? [];

  switch (target.type) {
    case "afterStaff":
    case "beforeStaff": {
      if (
        staves.length > 0 &&
        !staves.some((s) => String(s.id) === String(target.staffId))
      ) {
        return engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_TARGET_INVALID,
          "error",
          "Spacing staff target not found",
          [String(target.staffId)]
        );
      }
      return null;
    }
    case "betweenStaves": {
      if (String(target.upperStaffId) === String(target.lowerStaffId)) {
        return engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_TARGET_INVALID,
          "error",
          "betweenStaves requires distinct staff ids"
        );
      }
      if (staves.length > 0) {
        const upperOk = staves.some(
          (s) => String(s.id) === String(target.upperStaffId)
        );
        const lowerOk = staves.some(
          (s) => String(s.id) === String(target.lowerStaffId)
        );
        if (!upperOk || !lowerOk) {
          return engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_TARGET_INVALID,
            "error",
            "betweenStaves staff ids not found",
            [
              String(target.upperStaffId),
              String(target.lowerStaffId),
            ]
          );
        }
      }
      return null;
    }
    case "afterFamily": {
      if (!target.familyId || target.familyId.trim() === "") {
        return engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_TARGET_INVALID,
          "error",
          "afterFamily requires a familyId"
        );
      }
      return null;
    }
    case "betweenSystems": {
      if (
        measures.length > 0 &&
        !measures.some(
          (m) => String(m.id) === String(target.boundaryMeasureId)
        )
      ) {
        return engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_TARGET_INVALID,
          "error",
          "betweenSystems boundary measure not found",
          [String(target.boundaryMeasureId)]
        );
      }
      return null;
    }
    case "firstSystemTop":
    case "finalSystemBottom":
      return null;
    default:
      return engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_TARGET_INVALID,
        "error",
        "Unknown vertical spacing target"
      );
  }
}

function checkCollisionAtPlan(input: {
  spacing: EngravingUnit;
  mode: "set" | "add";
  target: VerticalSpacingTarget;
  collisionPolicy: "strict" | "minimumSafe";
  collisionContext?: {
    hasDynamicsOrText?: boolean;
    hasHairpins?: boolean;
    hasPedalOrOttava?: boolean;
    hasAnnotations?: boolean;
    hasBracketsOrLabels?: boolean;
  };
}): EngravingDiagnostic | null {
  let base = CANONICAL_VERTICAL_SPACING_DEFAULTS.betweenStaves;
  let floor = CANONICAL_VERTICAL_SPACING_DEFAULTS.minimumSafeStaffGap;
  switch (input.target.type) {
    case "afterFamily":
      base = CANONICAL_VERTICAL_SPACING_DEFAULTS.afterFamily;
      floor = CANONICAL_VERTICAL_SPACING_DEFAULTS.minimumSafeFamilyGap;
      break;
    case "betweenSystems":
      base = CANONICAL_VERTICAL_SPACING_DEFAULTS.betweenSystems;
      floor = CANONICAL_VERTICAL_SPACING_DEFAULTS.minimumSafeSystemGap;
      break;
    case "firstSystemTop":
    case "finalSystemBottom":
    case "beforeStaff":
      floor = 0;
      break;
    default:
      break;
  }
  const requested = applyModeValue(base, input.spacing, input.mode);
  const safe = computeSafeMinimumStaffSpace(floor, input.collisionContext);
  const applied = applyCollisionPolicy({
    requested,
    safeMinimum: safe,
    policy: input.collisionPolicy,
  });
  if (!applied.ok) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_COLLISION_REJECTED,
      "error",
      "Requested spacing is below collision-safe minimum under strict policy"
    );
  }
  return null;
}

function applyModeValue(
  base: number,
  spacing: EngravingUnit,
  mode: "set" | "add"
): number {
  const v = engravingUnitToStaffSpace(spacing);
  return mode === "add" ? base + v : v;
}

function scopeForTarget(
  state: CommandBusHistoryState,
  target: VerticalSpacingTarget
): EngravingDirective["scope"] {
  switch (target.type) {
    case "afterStaff":
    case "beforeStaff": {
      const staff = (state.scoreTopology?.staves ?? []).find(
        (s) => String(s.id) === String(target.staffId)
      );
      if (staff) {
        return {
          type: "staff",
          instrumentId: staff.instrumentId,
          staffId: target.staffId,
        };
      }
      return { type: "document" };
    }
    case "betweenStaves": {
      const staff = (state.scoreTopology?.staves ?? []).find(
        (s) => String(s.id) === String(target.upperStaffId)
      );
      if (staff) {
        return {
          type: "staff",
          instrumentId: staff.instrumentId,
          staffId: target.upperStaffId,
        };
      }
      return { type: "document" };
    }
    case "afterFamily":
      return { type: "family", familyId: target.familyId };
    case "betweenSystems":
      return { type: "measure", measureId: target.boundaryMeasureId };
    case "firstSystemTop":
    case "finalSystemBottom":
      return { type: "document" };
  }
}

export function planSetVerticalSpacingOverride(input: {
  state: CommandBusHistoryState;
  payload: SetVerticalSpacingOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
  collisionContext?: {
    hasDynamicsOrText?: boolean;
    hasHairpins?: boolean;
    hasPedalOrOttava?: boolean;
    hasAnnotations?: boolean;
    hasBracketsOrLabels?: boolean;
  };
}): PlanSpacingResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const targetDiag = validateTarget(input.state, input.payload.target);
  if (targetDiag) return fail([targetDiag]);

  const valueDiag = validateSpacingValue(input.payload.spacing, {
    target: input.payload.target,
  });
  if (valueDiag) return fail([valueDiag]);

  const mode = input.payload.mode ?? "set";
  const collisionPolicy = input.payload.collisionPolicy ?? "strict";
  const collisionDiag = checkCollisionAtPlan({
    spacing: input.payload.spacing,
    mode,
    target: input.payload.target,
    collisionPolicy,
    collisionContext: input.collisionContext,
  });
  if (collisionDiag) return fail([collisionDiag]);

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
    asEngravingDirectiveId(`vspace-${targetKey(input.payload.target)}`);

  const payload: VerticalSpacingOverridePayload = {
    target: input.payload.target,
    spacing: input.payload.spacing,
    mode,
    collisionPolicy,
  };

  // Replace same-target override on this profile.
  const withoutSame = existing.filter((d) => {
    if (String(d.id) === String(directiveId)) return false;
    if (
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isVerticalSpacingDirective(d) &&
      targetKey(d.payload.target) === targetKey(input.payload.target)
    ) {
      return false;
    }
    return true;
  });

  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "verticalSpacing",
    scope: scopeForTarget(input.state, input.payload.target),
    payload,
  };

  const updating = existing.some((d) => String(d.id) === String(directiveId));
  return {
    ok: true,
    details: {
      nextDirectives: [...withoutSame, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPersistedYCoordinates: true,
    },
    changeSet: spacingChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      measureIds: measureIdsFromTarget(input.payload.target),
      staffIds: staffIdsFromTarget(input.payload.target),
      familyIds:
        input.payload.target.type === "afterFamily"
          ? [input.payload.target.familyId]
          : undefined,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemoveVerticalSpacingOverride(input: {
  state: CommandBusHistoryState;
  payload: RemoveVerticalSpacingOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanSpacingResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      (isVerticalSpacingDirective(d) ||
        isFamilySpacingDirective(d) ||
        isSystemSpacingPolicyDirective(d))
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Vertical spacing override not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }
  const staffIds = isVerticalSpacingDirective(target)
    ? staffIdsFromTarget(target.payload.target)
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
      noPersistedYCoordinates: true,
    },
    changeSet: spacingChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
      staffIds,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetSystemSpacingPolicy(input: {
  state: CommandBusHistoryState;
  payload: SetSystemSpacingPolicyPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanSpacingResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const policy = input.payload.policy;
  if (!policy || typeof policy !== "object") {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_TARGET_INVALID,
        "error",
        "System spacing policy is required"
      ),
    ]);
  }

  for (const key of [
    "betweenSystems",
    "firstSystemTop",
    "finalSystemBottom",
  ] as const) {
    const unit = policy[key];
    if (!unit) continue;
    const diag = validateSpacingValue(unit, { allowSystemMillimeter: true });
    if (diag) return fail([diag]);
  }

  const collisionPolicy = policy.collisionPolicy ?? "strict";
  if (policy.betweenSystems) {
    const collisionDiag = checkCollisionAtPlan({
      spacing: policy.betweenSystems,
      mode: "set",
      target: {
        type: "betweenSystems",
        boundaryMeasureId: (input.state.timeline?.measures?.[0]?.id ??
          ("m-0" as MeasureId)) as MeasureId,
      },
      collisionPolicy,
    });
    if (collisionDiag) return fail([collisionDiag]);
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
      `ssystem-${String(input.payload.layoutProfileId)}`
    );

  const payload: SystemSpacingPolicyPayload = { policy };

  const withoutSame = existing.filter((d) => {
    if (String(d.id) === String(directiveId)) return false;
    if (
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isSystemSpacingPolicyDirective(d)
    ) {
      return false;
    }
    return true;
  });

  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "systemSpacingPolicy",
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
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPersistedYCoordinates: true,
    },
    changeSet: spacingChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetFamilySpacingOverride(input: {
  state: CommandBusHistoryState;
  payload: SetFamilySpacingOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanSpacingResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  if (!input.payload.familyId || input.payload.familyId.trim() === "") {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_TARGET_INVALID,
        "error",
        "Family spacing requires familyId"
      ),
    ]);
  }

  const target: VerticalSpacingTarget = {
    type: "afterFamily",
    familyId: input.payload.familyId,
  };
  const valueDiag = validateSpacingValue(input.payload.spacing, { target });
  if (valueDiag) return fail([valueDiag]);

  const mode = input.payload.mode ?? "set";
  const collisionPolicy = input.payload.collisionPolicy ?? "strict";
  const collisionDiag = checkCollisionAtPlan({
    spacing: input.payload.spacing,
    mode,
    target,
    collisionPolicy,
  });
  if (collisionDiag) return fail([collisionDiag]);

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
    asEngravingDirectiveId(`fspace-${input.payload.familyId}`);

  const payload: FamilySpacingOverridePayload = {
    familyId: input.payload.familyId,
    spacing: input.payload.spacing,
    mode,
    collisionPolicy,
  };

  const withoutSame = existing.filter((d) => {
    if (String(d.id) === String(directiveId)) return false;
    if (
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isFamilySpacingDirective(d) &&
      d.payload.familyId === input.payload.familyId
    ) {
      return false;
    }
    return true;
  });

  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "familySpacing",
    scope: { type: "family", familyId: input.payload.familyId },
    payload,
  };

  const updating = existing.some((d) => String(d.id) === String(directiveId));
  return {
    ok: true,
    details: {
      nextDirectives: [...withoutSame, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noPersistedYCoordinates: true,
    },
    changeSet: spacingChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      familyIds: [input.payload.familyId],
    }),
    diagnostics: Object.freeze([]),
  };
}
