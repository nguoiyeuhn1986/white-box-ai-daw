/**
 * Phase 3J.7 — Pure planners for multimeasure-rest and part-layout directives.
 * Never creates canonical rest notes or copies musical content into profiles.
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
  RemoveMultimeasureRestRangeOverridePayloadV1,
  RemovePartLayoutDirectivePayloadV1,
  SetMultimeasureRestPolicyPayloadV1,
  SetMultimeasureRestRangeOverridePayloadV1,
  SetPartLayoutDirectivePayloadV1,
} from "./commands";
import type {
  EngravingDirective,
  EngravingDirectiveChangeSet,
  LayoutProfile,
  MultimeasureRestPolicy,
  MultimeasureRestRangeOverridePayload,
  PartLayoutDirectivePayload,
} from "./types";
import {
  DEFAULT_MULTIMEASURE_REST_SPLIT_AT,
  isForceCombineRangeSafe,
  isMultimeasureRestPolicyDirective,
  isMultimeasureRestRangeOverrideDirective,
  isPartLayoutDirective,
} from "./resolveMultimeasureRests";

export type MultimeasureRestPlanDetails = {
  nextDirectives: EngravingDirective[];
  layoutProfiles: LayoutProfile[];
  noteIdsUnchanged: true;
  topologyUnchanged: true;
  measuresUnchanged: true;
  scoreEventsUnchanged: true;
  noCanonicalRestsCreated: true;
  noContentCopiedIntoProfile: true;
  noSvgGeometryPersisted: true;
};

export type PlanMultimeasureRestResult =
  | {
      ok: true;
      details: MultimeasureRestPlanDetails;
      changeSet: EngravingDirectiveChangeSet;
      diagnostics: readonly EngravingDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly EngravingDiagnostic[];
    };

function fail(diagnostics: EngravingDiagnostic[]): PlanMultimeasureRestResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze(diagnostics),
  };
}

function ensureProfile(
  state: CommandBusHistoryState,
  layoutProfileId: LayoutProfileId,
  kind: LayoutProfile["kind"] = "fullScore"
): { profiles: LayoutProfile[] } {
  const profiles = [...(state.layoutProfiles ?? [])];
  if (profiles.some((p) => String(p.id) === String(layoutProfileId))) {
    return { profiles };
  }
  profiles.push({
    id: layoutProfileId,
    kind,
    name: String(layoutProfileId),
    target:
      kind === "fullScore"
        ? { type: "fullScore" }
        : { type: "custom" },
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

function mmrChangeSet(input: {
  created?: EngravingDirectiveId[];
  updated?: EngravingDirectiveId[];
  removed?: EngravingDirectiveId[];
  profileId: LayoutProfileId;
  measureIds?: MeasureId[];
  partLayout?: boolean;
}): EngravingDirectiveChangeSet {
  return normalizeEngravingChangeSet({
    createdDirectiveIds: input.created,
    updatedDirectiveIds: input.updated,
    removedDirectiveIds: input.removed,
    affectedLayoutProfileIds: [input.profileId],
    affectedMeasureIds: input.measureIds,
    horizontalLayoutChanged: true,
    systemPackingChanged: true,
    partLayoutContextChanged: input.partLayout === true,
    viewportAnchorRevalidationRequired: true,
  });
}

function validatePolicy(
  policy: MultimeasureRestPolicy
): EngravingDiagnostic | null {
  if (
    typeof policy.enabled !== "boolean" ||
    typeof policy.minimumMeasureCount !== "number" ||
    !Number.isFinite(policy.minimumMeasureCount) ||
    policy.minimumMeasureCount < 1 ||
    typeof policy.showCount !== "boolean" ||
    (policy.countStyle !== "number" && policy.countStyle !== "range") ||
    !policy.splitAt ||
    typeof policy.splitAt !== "object"
  ) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MMR_POLICY_INVALID,
      "error",
      "Multimeasure rest policy is invalid"
    );
  }
  const keys = [
    "rehearsalMarks",
    "tempoChanges",
    "keyChanges",
    "meterChanges",
    "navigationMarks",
    "instrumentChanges",
    "systemBreaks",
    "pageBreaks",
  ] as const;
  for (const key of keys) {
    if (typeof policy.splitAt[key] !== "boolean") {
      return engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MMR_POLICY_INVALID,
        "error",
        `Multimeasure rest splitAt.${key} must be boolean`
      );
    }
  }
  return null;
}

function validateMeasureRange(
  state: CommandBusHistoryState,
  startMeasureId: MeasureId,
  endMeasureId: MeasureId
): EngravingDiagnostic | null {
  const measures = state.timeline?.measures ?? [];
  if (measures.length === 0) return null;
  const start = measures.find((m) => String(m.id) === String(startMeasureId));
  const end = measures.find((m) => String(m.id) === String(endMeasureId));
  if (!start || !end) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MMR_RANGE_INVALID,
      "error",
      "Multimeasure rest range measure ids are invalid"
    );
  }
  if (start.order > end.order) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MMR_RANGE_INVALID,
      "error",
      "Multimeasure rest range is reversed"
    );
  }
  return null;
}

export function planSetMultimeasureRestPolicy(input: {
  state: CommandBusHistoryState;
  payload: SetMultimeasureRestPolicyPayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanMultimeasureRestResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const policy: MultimeasureRestPolicy = {
    enabled: input.payload.policy.enabled === true,
    minimumMeasureCount: Math.max(
      1,
      Math.floor(input.payload.policy.minimumMeasureCount)
    ),
    splitAt: {
      ...DEFAULT_MULTIMEASURE_REST_SPLIT_AT,
      ...input.payload.policy.splitAt,
    },
    showCount: input.payload.policy.showCount !== false,
    countStyle:
      input.payload.policy.countStyle === "range" ? "range" : "number",
  };
  const policyDiag = validatePolicy(policy);
  if (policyDiag) return fail([policyDiag]);

  const { profiles } = ensureProfile(
    input.state,
    input.payload.layoutProfileId
  );
  const existing = input.state.engravingDirectives ?? [];
  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;

  const existingPolicy = existing.find(
    (d) =>
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isMultimeasureRestPolicyDirective(d)
  );
  const directiveId =
    input.payload.directiveId ??
    existingPolicy?.id ??
    ids?.nextEngravingDirectiveId() ??
    asEngravingDirectiveId(`mmr-policy-${input.payload.layoutProfileId}`);

  const withoutSame = existing.filter(
    (d) => String(d.id) !== String(directiveId)
  );
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "multimeasureRestPolicy",
    scope: { type: "document" },
    payload: { policy },
  };
  const updating = existing.some((d) => String(d.id) === String(directiveId));

  return {
    ok: true,
    details: {
      nextDirectives: [...withoutSame, directive],
      layoutProfiles: profiles,
      noteIdsUnchanged: true,
      topologyUnchanged: true,
      measuresUnchanged: true,
      scoreEventsUnchanged: true,
      noCanonicalRestsCreated: true,
      noContentCopiedIntoProfile: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: mmrChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetMultimeasureRestRangeOverride(input: {
  state: CommandBusHistoryState;
  payload: SetMultimeasureRestRangeOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanMultimeasureRestResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const kind = input.payload.kind;
  if (
    kind !== "forceSplit" &&
    kind !== "forceCombine" &&
    kind !== "preventCombine" &&
    kind !== "customDisplayedCount"
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MMR_RANGE_INVALID,
        "error",
        "Invalid multimeasure rest range override kind"
      ),
    ]);
  }

  const rangeDiag = validateMeasureRange(
    input.state,
    input.payload.startMeasureId,
    input.payload.endMeasureId
  );
  if (rangeDiag) return fail([rangeDiag]);

  if (kind === "forceCombine") {
    const safety = isForceCombineRangeSafe({
      state: input.state,
      layoutProfileId: input.payload.layoutProfileId,
      startMeasureId: input.payload.startMeasureId,
      endMeasureId: input.payload.endMeasureId,
    });
    if (!safety.safe) {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MMR_UNSAFE_COMBINE_REJECTED,
          "error",
          `Unsafe forceCombine rejected: ${safety.reasons.join(", ")}`,
          [
            String(input.payload.startMeasureId),
            String(input.payload.endMeasureId),
          ]
        ),
      ]);
    }
  }

  if (kind === "customDisplayedCount") {
    const measures = [...(input.state.timeline?.measures ?? [])].sort(
      (a, b) => a.order - b.order
    );
    const start = measures.find(
      (m) => String(m.id) === String(input.payload.startMeasureId)
    );
    const end = measures.find(
      (m) => String(m.id) === String(input.payload.endMeasureId)
    );
    const count =
      start && end ? end.order - start.order + 1 : input.payload.displayedCount;
    if (
      input.payload.displayedCount === undefined ||
      input.payload.displayedCount !== count
    ) {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MMR_RANGE_INVALID,
          "error",
          "customDisplayedCount must equal the truthful measure count"
        ),
      ]);
    }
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
      `mmr-range-${kind}-${input.payload.startMeasureId}-${input.payload.endMeasureId}`
    );

  const payload: MultimeasureRestRangeOverridePayload = {
    startMeasureId: input.payload.startMeasureId,
    endMeasureId: input.payload.endMeasureId,
    kind,
    displayedCount:
      kind === "customDisplayedCount"
        ? input.payload.displayedCount
        : undefined,
  };

  const withoutSame = existing.filter(
    (d) => String(d.id) !== String(directiveId)
  );
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "multimeasureRestRangeOverride",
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
      topologyUnchanged: true,
      measuresUnchanged: true,
      scoreEventsUnchanged: true,
      noCanonicalRestsCreated: true,
      noContentCopiedIntoProfile: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: mmrChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      measureIds: [
        input.payload.startMeasureId,
        input.payload.endMeasureId,
      ],
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemoveMultimeasureRestRangeOverride(input: {
  state: CommandBusHistoryState;
  payload: RemoveMultimeasureRestRangeOverridePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanMultimeasureRestResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isMultimeasureRestRangeOverrideDirective(d)
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Multimeasure rest range override not found",
        [String(input.payload.directiveId)]
      ),
    ]);
  }
  const measureIds = isMultimeasureRestRangeOverrideDirective(target)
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
      topologyUnchanged: true,
      measuresUnchanged: true,
      scoreEventsUnchanged: true,
      noCanonicalRestsCreated: true,
      noContentCopiedIntoProfile: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: mmrChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
      measureIds,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planSetPartLayoutDirective(input: {
  state: CommandBusHistoryState;
  payload: SetPartLayoutDirectivePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanMultimeasureRestResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const profiles = [...(input.state.layoutProfiles ?? [])];
  let profile = profiles.find(
    (p) => String(p.id) === String(input.payload.layoutProfileId)
  );
  if (!profile) {
    profile = {
      id: input.payload.layoutProfileId,
      kind: "part",
      name: String(input.payload.layoutProfileId),
      target: {
        type: "part",
        projectInstrumentId: input.payload.projectInstrumentId,
      },
      enabled: true,
    };
    profiles.push(profile);
  }

  if (profile.kind === "fullScore" || profile.target.type === "fullScore") {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PART_LAYOUT_INVALID,
        "error",
        "Part layout directives require a part (or custom) layout profile"
      ),
    ]);
  }

  if (input.payload.reserveCueSpace === true) {
    const tracks = input.state.tracks;
    const notes = tracks
      ? [
          ...tracks.strings,
          ...tracks.woodwinds,
          ...tracks.brass,
          ...tracks.percussion,
        ]
      : [];
    const hasCue = notes.some(
      (n) =>
        (n as { isCue?: boolean; cue?: boolean }).isCue === true ||
        (n as { isCue?: boolean; cue?: boolean }).cue === true
    );
    if (!hasCue) {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PART_LAYOUT_INVALID,
          "error",
          "reserveCueSpace requires existing cue notes in canonical content"
        ),
      ]);
    }
  }

  const existing = input.state.engravingDirectives ?? [];
  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;
  const existingPart = existing.find(
    (d) =>
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isPartLayoutDirective(d) &&
      String(d.payload.projectInstrumentId) ===
        String(input.payload.projectInstrumentId)
  );
  const directiveId =
    input.payload.directiveId ??
    existingPart?.id ??
    ids?.nextEngravingDirectiveId() ??
    asEngravingDirectiveId(
      `part-layout-${input.payload.projectInstrumentId}`
    );

  const payload: PartLayoutDirectivePayload = {
    projectInstrumentId: input.payload.projectInstrumentId,
    enableMultimeasureRests: input.payload.enableMultimeasureRests,
    allowPartOnlySystemBreaks: input.payload.allowPartOnlySystemBreaks,
    allowPartOnlyStaffVisibility: input.payload.allowPartOnlyStaffVisibility,
    allowPartOnlySpacing: input.payload.allowPartOnlySpacing,
    allowPartOnlyMeasureWidth: input.payload.allowPartOnlyMeasureWidth,
    reserveCueSpace: input.payload.reserveCueSpace,
  };

  // Never copy musical content into the directive or profile.
  const forbiddenKeys = [
    "notes",
    "tracks",
    "scoreEvents",
    "measures",
    "copiedNotes",
  ];
  for (const key of forbiddenKeys) {
    if (key in (payload as Record<string, unknown>)) {
      return fail([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PART_LAYOUT_INVALID,
          "error",
          "Part layout directive must not copy musical content"
        ),
      ]);
    }
  }

  const withoutSame = existing.filter(
    (d) => String(d.id) !== String(directiveId)
  );
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: input.payload.enabled !== false,
    family: "partLayoutDirective",
    scope: {
      type: "instrument",
      instrumentId: input.payload.projectInstrumentId,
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
      topologyUnchanged: true,
      measuresUnchanged: true,
      scoreEventsUnchanged: true,
      noCanonicalRestsCreated: true,
      noContentCopiedIntoProfile: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: mmrChangeSet({
      created: updating ? undefined : [directiveId],
      updated: updating ? [directiveId] : undefined,
      profileId: input.payload.layoutProfileId,
      partLayout: true,
    }),
    diagnostics: Object.freeze([]),
  };
}

export function planRemovePartLayoutDirective(input: {
  state: CommandBusHistoryState;
  payload: RemovePartLayoutDirectivePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanMultimeasureRestResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = input.state.engravingDirectives ?? [];
  const target = existing.find(
    (d) =>
      String(d.id) === String(input.payload.directiveId) &&
      String(d.layoutProfileId) === String(input.payload.layoutProfileId) &&
      isPartLayoutDirective(d)
  );
  if (!target) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_NOT_FOUND,
        "error",
        "Part layout directive not found",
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
      measuresUnchanged: true,
      scoreEventsUnchanged: true,
      noCanonicalRestsCreated: true,
      noContentCopiedIntoProfile: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: mmrChangeSet({
      removed: [input.payload.directiveId],
      profileId: input.payload.layoutProfileId,
      partLayout: true,
    }),
    diagnostics: Object.freeze([]),
  };
}
