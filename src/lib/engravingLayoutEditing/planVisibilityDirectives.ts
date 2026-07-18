/**
 * Phase 3J.3 — Pure planners for staff visibility / hide-empty directives.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  EngravingDirectiveId,
  LayoutProfileId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import {
  asEngravingDirectiveId,
  asInstrumentId,
} from "@/types/orchestralScore";
import {
  ENGRAVING_DIAGNOSTIC_CODES,
  engravingDiagnostic,
  type EngravingDiagnostic,
} from "./diagnostics";
import { normalizeEngravingChangeSet } from "./changeSet";
import { createEngravingIdFactory } from "./identity";
import type {
  RemoveInstrumentVisibilityLayoutOverridePayloadV1,
  RemoveStaffVisibilityOverridePayloadV1,
  SetHideEmptyStavesPolicyPayloadV1,
  SetInstrumentVisibilityLayoutOverridePayloadV1,
  SetStaffVisibilityOverridePayloadV1,
} from "./commands";
import type {
  EngravingDirective,
  EngravingDirectiveChangeSet,
  HideEmptyStavesPolicyPayload,
  InstrumentVisibilityLayoutOverridePayload,
  LayoutProfile,
  StaffVisibilityOverridePayload,
  StaffVisibilityRange,
} from "./types";
import { resolveStaffSemanticEmptiness } from "./staffEmptiness";
import {
  isHideEmptyStavesPolicyDirective,
  isInstrumentVisibilityLayoutDirective,
  isStaffVisibilityDirective,
} from "./resolveStaffVisibility";

export type VisibilityPlanDetails = {
  nextDirectives: EngravingDirective[];
  layoutProfiles: LayoutProfile[];
  noteIdsUnchanged: true;
  scoreEventsUnchanged: true;
  topologyUnchanged: true;
  noStaffDeletion: true;
};

export type PlanVisibilityResult =
  | {
      ok: true;
      details: VisibilityPlanDetails;
      changeSet: EngravingDirectiveChangeSet;
      diagnostics: readonly EngravingDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly EngravingDiagnostic[];
    };

function fail(diagnostics: EngravingDiagnostic[]): PlanVisibilityResult {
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
): { profiles: LayoutProfile[]; ok: boolean } {
  const profiles = [...(state.layoutProfiles ?? [])];
  if (profiles.some((p) => String(p.id) === String(layoutProfileId))) {
    return { profiles, ok: true };
  }
  const inferred: LayoutProfile = {
    id: layoutProfileId,
    kind: "fullScore",
    name: String(layoutProfileId),
    target: { type: "fullScore" },
    enabled: true,
  };
  profiles.push(inferred);
  return { profiles, ok: true };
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

function visibilityChangeSet(input: {
  created?: EngravingDirectiveId[];
  updated?: EngravingDirectiveId[];
  removed?: EngravingDirectiveId[];
  profileId: LayoutProfileId;
  measureIds?: MeasureId[];
  staffIds?: StaffId[];
  instrumentIds?: string[];
}): EngravingDirectiveChangeSet {
  return normalizeEngravingChangeSet({
    createdDirectiveIds: input.created,
    updatedDirectiveIds: input.updated,
    removedDirectiveIds: input.removed,
    affectedLayoutProfileIds: [input.profileId],
    affectedMeasureIds: input.measureIds,
    affectedStaffIds: input.staffIds,
    affectedInstrumentIds: (input.instrumentIds ?? []).map((id) =>
      asInstrumentId(String(id))
    ),
    verticalLayoutChanged: true,
    systemPackingChanged: true,
    viewportAnchorRevalidationRequired: true,
  });
}

function validateRange(
  state: CommandBusHistoryState,
  range: StaffVisibilityRange | undefined
): EngravingDiagnostic | null {
  if (!range || range.type === "entireScore") return null;
  const measures = state.timeline?.measures ?? [];
  const start = measures.find(
    (m) => String(m.id) === String(range.startMeasureId)
  );
  const end = measures.find(
    (m) => String(m.id) === String(range.endMeasureId)
  );
  if (!start || !end) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_VISIBILITY_RANGE_INVALID,
      "error",
      "Visibility measure range targets missing measures",
      [String(range.startMeasureId), String(range.endMeasureId)]
    );
  }
  if (start.order > end.order) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_VISIBILITY_RANGE_INVALID,
      "error",
      "Visibility measure range is reversed"
    );
  }
  return null;
}

function findStaffInTopology(
  state: CommandBusHistoryState,
  staffId: StaffId,
  instrumentId: string
): boolean {
  const staves = state.scoreTopology?.staves ?? [];
  if (staves.length === 0) {
    // Headless fixtures may omit topology; allow override by id.
    return true;
  }
  return staves.some(
    (s) =>
      String(s.id) === String(staffId) &&
      String(s.instrumentId) === String(instrumentId)
  );
}

function staffIsPopulated(
  state: CommandBusHistoryState,
  staffId: StaffId,
  instrumentId: string,
  range: StaffVisibilityRange
): boolean {
  return !resolveStaffSemanticEmptiness({
    state,
    staffId,
    instrumentId: instrumentId as never,
    range,
  }).empty;
}

function measureIdsFromRange(
  state: CommandBusHistoryState,
  range: StaffVisibilityRange | undefined
): MeasureId[] {
  if (!range || range.type === "entireScore") {
    return (state.timeline?.measures ?? []).map((m) => m.id);
  }
  return [range.startMeasureId, range.endMeasureId];
}

export function planSetStaffVisibilityOverride(input: {
  state: CommandBusHistoryState;
  payload: SetStaffVisibilityOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanVisibilityResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const rangeDiag = validateRange(input.state, input.payload.range);
  if (rangeDiag) return fail([rangeDiag]);

  if (
    !findStaffInTopology(
      input.state,
      input.payload.staffId,
      String(input.payload.instrumentId)
    )
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_VISIBILITY_STAFF_NOT_FOUND,
        "error",
        "Staff not found for visibility override",
        [String(input.payload.staffId)]
      ),
    ]);
  }

  const { profiles } = ensureProfile(
    input.state,
    input.payload.layoutProfileId
  );
  const profile = profiles.find(
    (p) => String(p.id) === String(input.payload.layoutProfileId)
  );

  if (
    input.payload.visibility === "forceHide" &&
    profile?.kind === "part" &&
    profile.target.type === "part" &&
    String(profile.target.projectInstrumentId) ===
      String(input.payload.instrumentId)
  ) {
    const staves = (input.state.scoreTopology?.staves ?? []).filter(
      (s) => String(s.instrumentId) === String(input.payload.instrumentId)
    );
    const primary =
      [...staves].sort((a, b) => a.staffIndex - b.staffIndex)[0] ?? null;
    if (primary && String(primary.id) === String(input.payload.staffId)) {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PRIMARY_PART_STAFF_HIDE_REJECTED,
          "error",
          "Cannot force-hide the primary staff of a Current Part profile",
          [String(input.payload.staffId)]
        ),
      ]);
    }
  }

  if (input.payload.visibility === "forceHide") {
    const populated = staffIsPopulated(
      input.state,
      input.payload.staffId,
      String(input.payload.instrumentId),
      input.payload.range
    );
    const policy = input.payload.populatedHidePolicy ?? "reject";
    if (populated && policy !== "allowHidePopulated") {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_VISIBILITY_POPULATED_HIDE_REJECTED,
          "error",
          "Force-hide rejected for populated staff without allowHidePopulated",
          [String(input.payload.staffId)]
        ),
      ]);
    }
  }

  const existing = input.state.engravingDirectives ?? [];
  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;
  const directiveId =
    input.payload.directiveId ??
    ids?.nextEngravingDirectiveId() ??
    asEngravingDirectiveId(
      `staff-vis-${String(input.payload.staffId)}-${input.payload.visibility}`
    );

  const payload: StaffVisibilityOverridePayload = {
    staffId: input.payload.staffId,
    instrumentId: input.payload.instrumentId,
    range: input.payload.range,
    visibility: input.payload.visibility,
    populatedHidePolicy: input.payload.populatedHidePolicy,
  };

  const withoutSame = existing.filter(
    (d) => String(d.id) !== String(directiveId)
  );
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "staffVisibility",
    scope: {
      type: "staff",
      instrumentId: input.payload.instrumentId,
      staffId: input.payload.staffId,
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
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noStaffDeletion: true,
    },
    changeSet: visibilityChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      measureIds: measureIdsFromRange(input.state, input.payload.range),
      staffIds: [input.payload.staffId],
      instrumentIds: [String(input.payload.instrumentId)],
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemoveStaffVisibilityOverride(input: {
  state: CommandBusHistoryState;
  payload: RemoveStaffVisibilityOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanVisibilityResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isStaffVisibilityDirective(d)
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Staff visibility override not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }
  const staffIds: StaffId[] = isStaffVisibilityDirective(target)
    ? [target.payload.staffId]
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
      noStaffDeletion: true,
    },
    changeSet: visibilityChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
      staffIds,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetHideEmptyStavesPolicy(input: {
  state: CommandBusHistoryState;
  payload: SetHideEmptyStavesPolicyPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanVisibilityResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const policy = input.payload.policy;
  if (
    !policy ||
    (policy.mode !== "off" &&
      policy.mode !== "system" &&
      policy.mode !== "page") ||
    (policy.preserveFirstSystem !== "allStaves" &&
      policy.preserveFirstSystem !== "namedStaves" &&
      policy.preserveFirstSystem !== "automatic") ||
    typeof policy.showWhenContextEventPresent !== "boolean"
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HIDE_EMPTY_POLICY_INVALID,
        "error",
        "Hide-empty staves policy is invalid"
      ),
    ]);
  }
  if (
    policy.minimumVisibleStavesPerFamily !== undefined &&
    (typeof policy.minimumVisibleStavesPerFamily !== "number" ||
      policy.minimumVisibleStavesPerFamily < 0 ||
      !Number.isFinite(policy.minimumVisibleStavesPerFamily))
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HIDE_EMPTY_POLICY_INVALID,
        "error",
        "minimumVisibleStavesPerFamily must be a non-negative number"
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
      `hide-empty-${String(input.payload.layoutProfileId)}`
    );

  // Replace any prior hide-empty policy on this profile (single active policy).
  const withoutPrior = existing.filter(
    (d) =>
      !(
        String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
        isHideEmptyStavesPolicyDirective(d)
      )
  );

  const payload: HideEmptyStavesPolicyPayload = { policy };
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "hideEmptyStavesPolicy",
    scope: { type: "document" },
    payload,
  };

  return {
    ok: true,
    details: {
      nextDirectives: [...withoutPrior, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noStaffDeletion: true,
    },
    changeSet: visibilityChangeSet({
      created: [directiveId],
      profileId: input.payload.layoutProfileId,
      measureIds: (input.state.timeline?.measures ?? []).map((m) => m.id),
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetInstrumentVisibilityLayoutOverride(input: {
  state: CommandBusHistoryState;
  payload: SetInstrumentVisibilityLayoutOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanVisibilityResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const range = input.payload.range ?? { type: "entireScore" as const };
  const rangeDiag = validateRange(input.state, range);
  if (rangeDiag) return fail([rangeDiag]);

  const instruments = input.state.scoreTopology?.instruments ?? [];
  if (
    instruments.length > 0 &&
    !instruments.some(
      (i) => String(i.id) === String(input.payload.instrumentId)
    )
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_VISIBILITY_STAFF_NOT_FOUND,
        "error",
        "Instrument not found for layout visibility override",
        [String(input.payload.instrumentId)]
      ),
    ]);
  }

  const { profiles } = ensureProfile(
    input.state,
    input.payload.layoutProfileId
  );
  const profile = profiles.find(
    (p) => String(p.id) === String(input.payload.layoutProfileId)
  );

  if (
    input.payload.visibility === "forceHide" &&
    profile?.kind === "part" &&
    profile.target.type === "part" &&
    String(profile.target.projectInstrumentId) ===
      String(input.payload.instrumentId)
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PRIMARY_PART_STAFF_HIDE_REJECTED,
        "error",
        "Cannot force-hide the active Current Part instrument via layout override",
        [String(input.payload.instrumentId)]
      ),
    ]);
  }

  if (input.payload.visibility === "forceHide") {
    const staves = (input.state.scoreTopology?.staves ?? []).filter(
      (s) => String(s.instrumentId) === String(input.payload.instrumentId)
    );
    const policy = input.payload.populatedHidePolicy ?? "reject";
    const anyPopulated = staves.some((s) =>
      staffIsPopulated(
        input.state,
        s.id,
        String(input.payload.instrumentId),
        range
      )
    );
    // Without topology, check emptiness via any staff id matching instrument notes.
    const fallbackPopulated =
      staves.length === 0
        ? !resolveStaffSemanticEmptiness({
            state: input.state,
            staffId: input.payload.instrumentId as unknown as StaffId,
            instrumentId: input.payload.instrumentId,
            range,
          }).empty
        : false;
    if ((anyPopulated || fallbackPopulated) && policy !== "allowHidePopulated") {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_VISIBILITY_POPULATED_HIDE_REJECTED,
          "error",
          "Force-hide rejected for populated instrument without allowHidePopulated",
          [String(input.payload.instrumentId)]
        ),
      ]);
    }
  }

  const existing = input.state.engravingDirectives ?? [];
  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;
  const directiveId =
    input.payload.directiveId ??
    ids?.nextEngravingDirectiveId() ??
    asEngravingDirectiveId(
      `inst-vis-${String(input.payload.instrumentId)}-${input.payload.visibility}`
    );

  const payload: InstrumentVisibilityLayoutOverridePayload = {
    instrumentId: input.payload.instrumentId,
    visibility: input.payload.visibility,
    range,
    populatedHidePolicy: input.payload.populatedHidePolicy,
  };

  const withoutSame = existing.filter(
    (d) => String(d.id) !== String(directiveId)
  );
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "staffVisibility",
    scope: {
      type: "instrument",
      instrumentId: input.payload.instrumentId,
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
      scoreEventsUnchanged: true,
      topologyUnchanged: true,
      noStaffDeletion: true,
    },
    changeSet: visibilityChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      measureIds: measureIdsFromRange(input.state, range),
      instrumentIds: [String(input.payload.instrumentId)],
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemoveInstrumentVisibilityLayoutOverride(input: {
  state: CommandBusHistoryState;
  payload: RemoveInstrumentVisibilityLayoutOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanVisibilityResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isInstrumentVisibilityLayoutDirective(d)
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Instrument layout visibility override not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }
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
      noStaffDeletion: true,
    },
    changeSet: visibilityChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
    }),
    diagnostics: Object.freeze([]),
  };
}
