/**
 * Phase 3J.3 — Resolve engraved staff visibility for a layout profile.
 *
 * Profile-scoped directive layer. Does not mutate topology or Phase 3H
 * project-instrument visibility. Does not use glyph counts.
 *
 * Page-mode Continuous fallback: when scrollMode is "continuous" and the
 * hide-empty policy mode is "page", treat as "system" deterministically
 * (no canonical page object in continuous view).
 */

import type {
  GroupId,
  InstrumentId,
  LayoutProfileId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import type {
  EngravingDirective,
  HideEmptyStavesPolicy,
  HideEmptyStavesPolicyPayload,
  InstrumentVisibilityLayoutOverridePayload,
  LayoutProfile,
  StaffVisibilityOverridePayload,
  StaffVisibilityRange,
} from "./types";
import {
  resolveStaffSemanticEmptiness,
  type StaffEmptinessStateSlices,
} from "./staffEmptiness";

export type StaffVisibilityCandidate = {
  staffId: StaffId;
  instrumentId: InstrumentId;
  family: string;
  role?: string;
  displayName?: string;
  shortName?: string;
  /** True for the instrument's primary/main staff. */
  isPrimary?: boolean;
};

export type ScoreGroupMembership = {
  id: GroupId | string;
  staffIds: readonly StaffId[];
  connector?: string;
  name?: string;
};

function isStaffVisibilityPayload(
  payload: EngravingDirective["payload"]
): payload is StaffVisibilityOverridePayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "staffId" in payload &&
    "visibility" in payload &&
    "range" in payload
  );
}

function isInstrumentVisibilityPayload(
  payload: EngravingDirective["payload"]
): payload is InstrumentVisibilityLayoutOverridePayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "instrumentId" in payload &&
    "visibility" in payload &&
    !("staffId" in payload)
  );
}

function isHideEmptyPayload(
  payload: EngravingDirective["payload"]
): payload is HideEmptyStavesPolicyPayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "policy" in payload &&
    typeof (payload as HideEmptyStavesPolicyPayload).policy === "object"
  );
}

export function isStaffVisibilityDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: StaffVisibilityOverridePayload } {
  return d.family === "staffVisibility" && isStaffVisibilityPayload(d.payload);
}

export function isInstrumentVisibilityLayoutDirective(
  d: EngravingDirective
): d is EngravingDirective & {
  payload: InstrumentVisibilityLayoutOverridePayload;
} {
  return (
    d.family === "staffVisibility" &&
    isInstrumentVisibilityPayload(d.payload)
  );
}

export function isHideEmptyStavesPolicyDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: HideEmptyStavesPolicyPayload } {
  return (
    d.family === "hideEmptyStavesPolicy" && isHideEmptyPayload(d.payload)
  );
}

function rangeCoversUnit(
  range: StaffVisibilityRange | undefined,
  unitMeasureIds: readonly MeasureId[],
  timelineOrders: Map<string, number>
): boolean {
  if (!range || range.type === "entireScore") return true;
  if (unitMeasureIds.length === 0) return true;
  const start = timelineOrders.get(String(range.startMeasureId));
  const end = timelineOrders.get(String(range.endMeasureId));
  if (start === undefined || end === undefined) return false;
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  return unitMeasureIds.some((id) => {
    const order = timelineOrders.get(String(id));
    return order !== undefined && order >= lo && order <= hi;
  });
}

function unitRange(
  unitMeasureIds: readonly MeasureId[]
): StaffVisibilityRange {
  if (unitMeasureIds.length === 0) return { type: "entireScore" };
  return {
    type: "measureRange",
    startMeasureId: unitMeasureIds[0]!,
    endMeasureId: unitMeasureIds[unitMeasureIds.length - 1]!,
  };
}

/**
 * Effective hide-empty mode after Continuous page→system fallback.
 */
export function effectiveHideEmptyMode(input: {
  policy: HideEmptyStavesPolicy;
  scrollMode?: "page" | "continuous";
}): HideEmptyStavesPolicy["mode"] {
  if (input.policy.mode === "page" && input.scrollMode === "continuous") {
    return "system";
  }
  return input.policy.mode;
}

export function resolveHideEmptyPolicyForProfile(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
}): HideEmptyStavesPolicy | null {
  const matches = input.directives.filter(
    (d) =>
      d.enabled &&
      String(d.layoutProfileId) === String(input.layoutProfileId) &&
      isHideEmptyStavesPolicyDirective(d)
  );
  if (matches.length === 0) return null;
  // Last enabled policy wins (deterministic by collection order).
  const last = matches[matches.length - 1]!;
  if (!isHideEmptyStavesPolicyDirective(last)) return null;
  return last.payload.policy;
}

export type ResolveStaffVisibilityResult = {
  visibleStaffIds: StaffId[];
  hiddenStaffIds: StaffId[];
  /** staffId → reason code */
  reasons: Readonly<Record<string, string>>;
  effectiveMode: HideEmptyStavesPolicy["mode"] | "off";
};

/**
 * Resolve which candidate staves are engraved for a layout unit (system/page).
 */
export function resolveStaffVisibility(input: {
  layoutProfileId: LayoutProfileId;
  layoutProfiles?: readonly LayoutProfile[];
  directives: readonly EngravingDirective[];
  candidates: readonly StaffVisibilityCandidate[];
  state: StaffEmptinessStateSlices;
  /** Measure ids in the engraved unit (system or page slice). */
  unitMeasureIds: readonly MeasureId[];
  isFirstSystem?: boolean;
  scrollMode?: "page" | "continuous";
  surface?: "fullScore" | "currentPart";
  activeInstrumentId?: InstrumentId;
}): ResolveStaffVisibilityResult {
  const reasons: Record<string, string> = {};
  const orders = new Map<string, number>();
  for (const m of input.state.timeline?.measures ?? []) {
    orders.set(String(m.id), m.order);
  }

  const policy =
    resolveHideEmptyPolicyForProfile({
      layoutProfileId: input.layoutProfileId,
      directives: input.directives,
    }) ??
    ({
      mode: "off",
      preserveFirstSystem: "automatic",
      showWhenContextEventPresent: false,
    } satisfies HideEmptyStavesPolicy);

  const effectiveMode = effectiveHideEmptyMode({
    policy,
    scrollMode: input.scrollMode,
  });

  const profile = input.layoutProfiles?.find(
    (p) => String(p.id) === String(input.layoutProfileId)
  );

  const forceShow = new Set<string>();
  const forceHide = new Set<string>();

  for (const d of input.directives) {
    if (!d.enabled) continue;
    if (String(d.layoutProfileId) !== String(input.layoutProfileId)) continue;

    if (isStaffVisibilityDirective(d)) {
      if (!rangeCoversUnit(d.payload.range, input.unitMeasureIds, orders)) {
        continue;
      }
      const key = String(d.payload.staffId);
      if (d.payload.visibility === "forceShow") {
        forceShow.add(key);
        forceHide.delete(key);
      } else if (d.payload.visibility === "forceHide") {
        forceHide.add(key);
        forceShow.delete(key);
      } else {
        forceShow.delete(key);
        forceHide.delete(key);
      }
    }

    if (isInstrumentVisibilityLayoutDirective(d)) {
      if (
        !rangeCoversUnit(
          d.payload.range ?? { type: "entireScore" },
          input.unitMeasureIds,
          orders
        )
      ) {
        continue;
      }
      for (const c of input.candidates) {
        if (String(c.instrumentId) !== String(d.payload.instrumentId)) {
          continue;
        }
        const key = String(c.staffId);
        if (d.payload.visibility === "forceShow") {
          forceShow.add(key);
          forceHide.delete(key);
        } else if (d.payload.visibility === "forceHide") {
          forceHide.add(key);
          forceShow.delete(key);
        }
      }
    }
  }

  const range = unitRange(input.unitMeasureIds);
  const emptiness = new Map<string, boolean>();
  const pairedKeep = new Set<string>();

  for (const c of input.candidates) {
    const result = resolveStaffSemanticEmptiness({
      state: input.state,
      staffId: c.staffId,
      instrumentId: c.instrumentId,
      range,
      showWhenContextEventPresent: policy.showWhenContextEventPresent,
    });
    emptiness.set(String(c.staffId), result.empty);
  }

  // Hide-empty pairing for Piano/Harp-style upper/lower only — not divisi extras.
  if (effectiveMode !== "off") {
    const byInstrument = new Map<string, StaffVisibilityCandidate[]>();
    for (const c of input.candidates) {
      const key = String(c.instrumentId);
      const bucket = byInstrument.get(key) ?? [];
      bucket.push(c);
      byInstrument.set(key, bucket);
    }
    for (const siblings of byInstrument.values()) {
      const paired = siblings.filter(
        (s) => s.role === "upper" || s.role === "lower"
      );
      if (paired.length < 2) continue;
      const anyPopulated = paired.some(
        (s) => emptiness.get(String(s.staffId)) === false
      );
      if (anyPopulated) {
        for (const s of paired) pairedKeep.add(String(s.staffId));
      }
    }
  }

  const visible: StaffId[] = [];
  const hidden: StaffId[] = [];

  const preserveFirst =
    input.isFirstSystem === true &&
    (policy.preserveFirstSystem === "allStaves" ||
      policy.preserveFirstSystem === "automatic");

  const preserveFamilySet = new Set(
    (policy.preserveFamilies ?? []).map(String)
  );

  // First pass: decide visibility ignoring family minimums.
  const tentativeVisible = new Set<string>();

  for (const c of input.candidates) {
    const key = String(c.staffId);
    let show = true;
    let reason = "automatic";

    if (forceShow.has(key)) {
      show = true;
      reason = "forceShow";
    } else if (forceHide.has(key)) {
      show = false;
      reason = "forceHide";
    } else if (effectiveMode === "off") {
      show = true;
      reason = "policyOff";
    } else if (preserveFirst) {
      show = true;
      reason = "preserveFirstSystem";
    } else if (preserveFamilySet.has(String(c.family))) {
      show = true;
      reason = "preserveFamily";
    } else if (pairedKeep.has(key)) {
      show = true;
      reason = "pairedNonEmpty";
    } else if (emptiness.get(key) === false) {
      show = true;
      reason = "populated";
    } else {
      show = false;
      reason = "hideEmpty";
    }

    // Current Part: never hide the only primary staff of the active instrument.
    const partInstrumentId =
      input.activeInstrumentId ??
      (profile?.target.type === "part"
        ? profile.target.projectInstrumentId
        : undefined);
    if (
      (input.surface === "currentPart" || profile?.kind === "part") &&
      partInstrumentId &&
      String(c.instrumentId) === String(partInstrumentId) &&
      (c.isPrimary !== false && (c.role === "main" || c.isPrimary === true || c.role === undefined))
    ) {
      const primaryPeers = input.candidates.filter(
        (x) =>
          String(x.instrumentId) === String(partInstrumentId) &&
          (x.isPrimary === true ||
            x.role === "main" ||
            (x.isPrimary === undefined && x.role === undefined))
      );
      if (
        primaryPeers.length <= 1 ||
        primaryPeers.every((p) => String(p.staffId) === key)
      ) {
        if (!show && !forceShow.has(key)) {
          // Explicit forceHide on primary still blocked at command time;
          // at resolve time keep visible unless forceHide somehow present.
          if (!forceHide.has(key)) {
            show = true;
            reason = "primaryPartStaff";
          } else {
            show = true;
            reason = "primaryPartStaff";
          }
        }
      }
    }

    reasons[key] = reason;
    if (show) tentativeVisible.add(key);
  }

  // Enforce minimumVisibleStavesPerFamily.
  const minPerFamily = policy.minimumVisibleStavesPerFamily;
  if (minPerFamily && minPerFamily > 0 && effectiveMode !== "off") {
    const byFamily = new Map<string, StaffVisibilityCandidate[]>();
    for (const c of input.candidates) {
      const fam = String(c.family);
      const bucket = byFamily.get(fam) ?? [];
      bucket.push(c);
      byFamily.set(fam, bucket);
    }
    for (const [, members] of byFamily) {
      const visibleMembers = members.filter((m) =>
        tentativeVisible.has(String(m.staffId))
      );
      if (visibleMembers.length >= minPerFamily) continue;
      const needed = minPerFamily - visibleMembers.length;
      const fillers = members
        .filter((m) => !tentativeVisible.has(String(m.staffId)))
        .slice(0, needed);
      for (const f of fillers) {
        tentativeVisible.add(String(f.staffId));
        reasons[String(f.staffId)] = "minimumVisibleStavesPerFamily";
      }
    }
  }

  for (const c of input.candidates) {
    const key = String(c.staffId);
    if (tentativeVisible.has(key)) {
      visible.push(c.staffId);
    } else {
      hidden.push(c.staffId);
    }
  }

  return {
    visibleStaffIds: visible,
    hiddenStaffIds: hidden,
    reasons: Object.freeze({ ...reasons }),
    effectiveMode,
  };
}

/** Visible staff membership for a score group / bracket. */
export function visibleStaffIdsForGroup(
  groupStaffIds: readonly StaffId[],
  visibleStaffIds: readonly StaffId[]
): StaffId[] {
  const visible = new Set(visibleStaffIds.map(String));
  return groupStaffIds.filter((id) => visible.has(String(id)));
}

/**
 * Connector membership after hide-empty / visibility — pure helper.
 * One surviving staff keeps the group id but connector may become "none".
 */
export function resolveConnectorMembership(input: {
  groups: readonly ScoreGroupMembership[];
  visibleStaffIds: readonly StaffId[];
}): readonly {
  groupId: string;
  visibleStaffIds: StaffId[];
  connector: string;
  name?: string;
}[] {
  return input.groups.map((g) => {
    const members = visibleStaffIdsForGroup(g.staffIds, input.visibleStaffIds);
    const connector =
      members.length <= 1 ? "none" : (g.connector ?? "bracket");
    return {
      groupId: String(g.id),
      visibleStaffIds: members,
      connector,
      name: g.name,
    };
  });
}

/** Staff label list derived from visible membership (not React). */
export function resolveStaffLabelMembership(input: {
  candidates: readonly StaffVisibilityCandidate[];
  visibleStaffIds: readonly StaffId[];
}): readonly {
  staffId: StaffId;
  instrumentId: InstrumentId;
  label: string;
}[] {
  const visible = new Set(input.visibleStaffIds.map(String));
  return input.candidates
    .filter((c) => visible.has(String(c.staffId)))
    .map((c) => ({
      staffId: c.staffId,
      instrumentId: c.instrumentId,
      label: c.shortName ?? c.displayName ?? String(c.staffId),
    }));
}
