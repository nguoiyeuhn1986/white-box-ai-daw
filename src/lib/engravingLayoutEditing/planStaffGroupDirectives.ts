/**
 * Phase 3J.6 — Pure planners for staff-group / barline overrides.
 * Never mutates instrument ownership, staff order, or repeat semantics.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  EngravingDirectiveId,
  LayoutProfileId,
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
import type {
  RemoveBarlineOverridePayloadV1,
  RemoveStaffGroupOverridePayloadV1,
  SetBarlineOverridePayloadV1,
  SetStaffGroupOverridePayloadV1,
  UpdateStaffGroupOverridePayloadV1,
} from "./commands";
import type {
  BarlineOverridePayload,
  EngravingDirective,
  EngravingDirectiveChangeSet,
  LayoutProfile,
  StaffGroupOverridePayload,
} from "./types";
import {
  areStaffIdsContiguousInOrder,
  hasDuplicateStaffIds,
  isBarlineOverrideDirective,
  isStaffGroupOverrideDirective,
  staffGroupsOverlapIncompatibly,
} from "./resolveStaffGroupOverrides";

export type StaffGroupPlanDetails = {
  nextDirectives: EngravingDirective[];
  layoutProfiles: LayoutProfile[];
  noteIdsUnchanged: true;
  topologyUnchanged: true;
  staffOwnershipUnchanged: true;
  staffOrderUnchanged: true;
  repeatSemanticsUnchanged: true;
  noSvgGeometryPersisted: true;
};

export type PlanStaffGroupResult =
  | {
      ok: true;
      details: StaffGroupPlanDetails;
      changeSet: EngravingDirectiveChangeSet;
      diagnostics: readonly EngravingDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly EngravingDiagnostic[];
    };

function fail(diagnostics: EngravingDiagnostic[]): PlanStaffGroupResult {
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

function groupChangeSet(input: {
  created?: EngravingDirectiveId[];
  updated?: EngravingDirectiveId[];
  removed?: EngravingDirectiveId[];
  profileId: LayoutProfileId;
  staffIds?: StaffId[];
}): EngravingDirectiveChangeSet {
  return normalizeEngravingChangeSet({
    createdDirectiveIds: input.created,
    updatedDirectiveIds: input.updated,
    removedDirectiveIds: input.removed,
    affectedLayoutProfileIds: [input.profileId],
    affectedStaffIds: input.staffIds,
    verticalLayoutChanged: true,
    systemPackingChanged: true,
    viewportAnchorRevalidationRequired: true,
  });
}

function orderedStaffIdsFromState(
  state: CommandBusHistoryState
): StaffId[] {
  const staves = [...(state.scoreTopology?.staves ?? [])].sort((a, b) => {
    const instA = state.scoreTopology?.instruments?.find(
      (i) => String(i.id) === String(a.instrumentId)
    );
    const instB = state.scoreTopology?.instruments?.find(
      (i) => String(i.id) === String(b.instrumentId)
    );
    const orderA = instA?.scoreOrder ?? 0;
    const orderB = instB?.scoreOrder ?? 0;
    if (orderA !== orderB) return orderA - orderB;
    return a.staffIndex - b.staffIndex;
  });
  return staves.map((s) => s.id);
}

function validateMembers(
  state: CommandBusHistoryState,
  memberStaffIds: readonly StaffId[],
  layoutProfileId: LayoutProfileId,
  excludeDirectiveId?: EngravingDirectiveId
): EngravingDiagnostic | null {
  if (memberStaffIds.length === 0) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_MEMBERS_INVALID,
      "error",
      "Staff group requires at least one member"
    );
  }
  if (hasDuplicateStaffIds(memberStaffIds)) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_DUPLICATE_MEMBERS,
      "error",
      "Staff group members must be unique"
    );
  }

  const topologyStaves = state.scoreTopology?.staves ?? [];
  if (topologyStaves.length > 0) {
    for (const id of memberStaffIds) {
      if (!topologyStaves.some((s) => String(s.id) === String(id))) {
        return engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_MEMBERS_INVALID,
          "error",
          "Staff group member does not exist",
          [String(id)]
        );
      }
    }
  }

  const ordered = orderedStaffIdsFromState(state);
  if (
    ordered.length > 0 &&
    !areStaffIdsContiguousInOrder(memberStaffIds, ordered)
  ) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_NON_CONTIGUOUS,
      "error",
      "Staff group members must be contiguous in score order"
    );
  }

  const existing = state.engravingDirectives ?? [];
  for (const d of existing) {
    if (!d.enabled) continue;
    if (String(d.layoutProfileId) !== String(layoutProfileId)) continue;
    if (!isStaffGroupOverrideDirective(d)) continue;
    if (
      excludeDirectiveId &&
      String(d.id) === String(excludeDirectiveId)
    ) {
      continue;
    }
    if (
      staffGroupsOverlapIncompatibly(memberStaffIds, d.payload.memberStaffIds)
    ) {
      return engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_OVERLAP_CONFLICT,
        "error",
        "Staff group overlaps incompatibly with an existing group override",
        [String(d.id)]
      );
    }
  }
  return null;
}

export function planSetStaffGroupOverride(input: {
  state: CommandBusHistoryState;
  payload: SetStaffGroupOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanStaffGroupResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const members = input.payload.memberStaffIds;
  const memberDiag = validateMembers(
    input.state,
    members,
    input.payload.layoutProfileId,
    input.payload.directiveId
  );
  if (memberDiag) return fail([memberDiag]);

  const connector = input.payload.connector;
  if (
    connector !== "none" &&
    connector !== "bracket" &&
    connector !== "brace" &&
    connector !== "subBracket"
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_MEMBERS_INVALID,
        "error",
        "Invalid staff group connector"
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
      `sgroup-${members.map(String).join("-")}`
    );

  const payload: StaffGroupOverridePayload = {
    memberStaffIds: [...members],
    connector,
    label: input.payload.label,
    shortLabel: input.payload.shortLabel,
    barlinePolicy: input.payload.barlinePolicy ?? "connectMembers",
  };

  const withoutSame = existing.filter(
    (d) => String(d.id) !== String(directiveId)
  );
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "staffGroupOverride",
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
      topologyUnchanged: true,
      staffOwnershipUnchanged: true,
      staffOrderUnchanged: true,
      repeatSemanticsUnchanged: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: groupChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      staffIds: [...members],
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planUpdateStaffGroupOverride(input: {
  state: CommandBusHistoryState;
  payload: UpdateStaffGroupOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanStaffGroupResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isStaffGroupOverrideDirective(d)
  );
  if (!target || !isStaffGroupOverrideDirective(target)) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Staff group override not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }

  const nextMembers =
    input.payload.memberStaffIds ?? target.payload.memberStaffIds;
  const memberDiag = validateMembers(
    input.state,
    nextMembers,
    input.payload.layoutProfileId,
    input.payload.directiveId
  );
  if (memberDiag) return fail([memberDiag]);

  const payload: StaffGroupOverridePayload = {
    memberStaffIds: [...nextMembers],
    connector: input.payload.connector ?? target.payload.connector,
    label:
      input.payload.label === null
        ? undefined
        : (input.payload.label ?? target.payload.label),
    shortLabel:
      input.payload.shortLabel === null
        ? undefined
        : (input.payload.shortLabel ?? target.payload.shortLabel),
    barlinePolicy:
      input.payload.barlinePolicy ?? target.payload.barlinePolicy,
  };

  const directive: EngravingDirective = {
    ...target,
    enabled:
      input.payload.enabled !== undefined
        ? input.payload.enabled
        : target.enabled,
    payload,
  };

  return {
    ok: true,
    details: {
      nextDirectives: existing.map((d) =>
        String(d.id) === String(directive.id) ? directive : d
      ),
      layoutProfiles: [...(input.state.layoutProfiles ?? [])],
      noteIdsUnchanged: true,
      topologyUnchanged: true,
      staffOwnershipUnchanged: true,
      staffOrderUnchanged: true,
      repeatSemanticsUnchanged: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: groupChangeSet({
      updated: [directive.id],
      profileId: input.payload.layoutProfileId,
      staffIds: [...nextMembers],
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemoveStaffGroupOverride(input: {
  state: CommandBusHistoryState;
  payload: RemoveStaffGroupOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanStaffGroupResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isStaffGroupOverrideDirective(d)
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Staff group override not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }
  const staffIds = isStaffGroupOverrideDirective(target)
    ? target.payload.memberStaffIds
    : [];
  return {
    ok: true,
    details: {
      nextDirectives: existing.filter(
        (d) => String(d.id) !== String(input.payload.directiveId)
      ),
      layoutProfiles: [...(input.state.layoutProfiles ?? [])],
      noteIdsUnchanged: true,
      topologyUnchanged: true,
      staffOwnershipUnchanged: true,
      staffOrderUnchanged: true,
      repeatSemanticsUnchanged: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: groupChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
      staffIds: [...staffIds],
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetBarlineOverride(input: {
  state: CommandBusHistoryState;
  payload: SetBarlineOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanStaffGroupResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const mode = input.payload.mode;
  if (
    mode !== "independent" &&
    mode !== "connectMembers" &&
    mode !== "connectThroughFamily" &&
    mode !== "breakBefore" &&
    mode !== "breakAfter"
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_BARLINE_OVERRIDE_INVALID,
        "error",
        "Invalid barline connection mode"
      ),
    ]);
  }

  if (
    input.payload.groupDirectiveId &&
    !(input.state.engravingDirectives ?? []).some(
      (d) =>
        String(d.id) === String(input.payload.groupDirectiveId) &&
        isStaffGroupOverrideDirective(d)
    )
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_BARLINE_OVERRIDE_INVALID,
        "error",
        "Barline override groupDirectiveId not found",
        [String(input.payload.groupDirectiveId)]
      ),
    ]);
  }

  if (input.payload.range?.type === "measureRange") {
    const range = input.payload.range;
    const measures = input.state.timeline?.measures ?? [];
    if (measures.length > 0) {
      const startOk = measures.some(
        (m) => String(m.id) === String(range.startMeasureId)
      );
      const endOk = measures.some(
        (m) => String(m.id) === String(range.endMeasureId)
      );
      if (!startOk || !endOk) {
        return fail([
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_BARLINE_OVERRIDE_INVALID,
            "error",
            "Barline override measure range is invalid"
          ),
        ]);
      }
    }
  }

  const staffIds = input.payload.staffIds ?? [];
  if (staffIds.length > 0 && hasDuplicateStaffIds(staffIds)) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_BARLINE_OVERRIDE_INVALID,
        "error",
        "Barline override staff ids must be unique"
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
    asEngravingDirectiveId(`barline-${mode}`);

  const payload: BarlineOverridePayload = {
    mode,
    staffIds: staffIds.length > 0 ? [...staffIds] : undefined,
    groupDirectiveId: input.payload.groupDirectiveId,
    range: input.payload.range ?? { type: "entireScore" },
  };

  const withoutSame = existing.filter(
    (d) => String(d.id) !== String(directiveId)
  );
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "barlineOverride",
    scope:
      input.payload.range?.type === "measureRange"
        ? {
            type: "measureRange",
            startMeasureId: input.payload.range.startMeasureId,
            endMeasureId: input.payload.range.endMeasureId,
          }
        : { type: "document" },
    payload,
  };

  const updating = existing.some((d) => String(d.id) === String(directiveId));
  return {
    ok: true,
    details: {
      nextDirectives: [...withoutSame, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      topologyUnchanged: true,
      staffOwnershipUnchanged: true,
      staffOrderUnchanged: true,
      repeatSemanticsUnchanged: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: groupChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      staffIds,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemoveBarlineOverride(input: {
  state: CommandBusHistoryState;
  payload: RemoveBarlineOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanStaffGroupResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isBarlineOverrideDirective(d)
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Barline override not found",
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
      topologyUnchanged: true,
      staffOwnershipUnchanged: true,
      staffOrderUnchanged: true,
      repeatSemanticsUnchanged: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: groupChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
    }),
    diagnostics: Object.freeze([]),
  };
}
