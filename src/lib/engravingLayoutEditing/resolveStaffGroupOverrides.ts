/**
 * Phase 3J.6 — Resolve profile-scoped staff-group / barline overrides.
 *
 * Precedence:
 * 1. explicit profile group override
 * 2. explicit barline override
 * 3. Phase 3H instrument/divisi topology (caller-supplied defaults)
 * 4. canonical family grouping defaults
 *
 * Never mutates instrument/staff ownership or staff order.
 * Never persists SVG / barline geometry.
 */

import type {
  EngravingDirectiveId,
  LayoutProfileId,
  StaffId,
} from "@/types/orchestralScore";
import type {
  BarlineOverridePayload,
  EngravingDirective,
  StaffGroupBarlinePolicy,
  StaffGroupConnectorKind,
  StaffGroupOverridePayload,
} from "./types";

export type OrderedStaffRef = {
  staffId: StaffId;
  instrumentId?: string;
  family?: string;
  role?: string;
};

export type ResolvedStaffGroupConnector = {
  directiveId: EngravingDirectiveId;
  memberStaffIds: StaffId[];
  /** Members still visible after hide-empty / visibility. */
  visibleMemberStaffIds: StaffId[];
  connector: StaffGroupConnectorKind;
  /** Effective connector after visibility (may be none for single survivor). */
  effectiveConnector: StaffGroupConnectorKind;
  label?: string;
  shortLabel?: string;
  barlinePolicy: StaffGroupBarlinePolicy;
  suppressedForSingleSurvivor: boolean;
};

export type ResolvedBarlineConnection = {
  directiveId: EngravingDirectiveId;
  mode: BarlineOverridePayload["mode"];
  staffIds: StaffId[];
  /** Surviving visible members for connection. */
  visibleStaffIds: StaffId[];
  connects: boolean;
  breakBeforeStaffId?: StaffId;
  breakAfterStaffId?: StaffId;
};

function isStaffGroupPayload(
  payload: EngravingDirective["payload"]
): payload is StaffGroupOverridePayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "memberStaffIds" in payload &&
    "connector" in payload &&
    "barlinePolicy" in payload &&
    Array.isArray((payload as StaffGroupOverridePayload).memberStaffIds)
  );
}

function isBarlinePayload(
  payload: EngravingDirective["payload"]
): payload is BarlineOverridePayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "mode" in payload &&
    !("memberStaffIds" in payload) &&
    !("policy" in payload)
  );
}

export function isStaffGroupOverrideDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: StaffGroupOverridePayload } {
  return d.family === "staffGroupOverride" && isStaffGroupPayload(d.payload);
}

export function isBarlineOverrideDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: BarlineOverridePayload } {
  return d.family === "barlineOverride" && isBarlinePayload(d.payload);
}

export function hasDuplicateStaffIds(
  staffIds: readonly StaffId[]
): boolean {
  const seen = new Set<string>();
  for (const id of staffIds) {
    const key = String(id);
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

/**
 * Members are contiguous when their indices in ordered staff list form
 * an unbroken ascending sequence (order of memberStaffIds need not match
 * score order — we sort by score order for the check).
 */
export function areStaffIdsContiguousInOrder(
  memberStaffIds: readonly StaffId[],
  orderedStaffIds: readonly StaffId[]
): boolean {
  if (memberStaffIds.length === 0) return false;
  const indexById = new Map(
    orderedStaffIds.map((id, index) => [String(id), index])
  );
  const indices: number[] = [];
  for (const id of memberStaffIds) {
    const idx = indexById.get(String(id));
    if (idx === undefined) return false;
    indices.push(idx);
  }
  indices.sort((a, b) => a - b);
  for (let i = 1; i < indices.length; i++) {
    if (indices[i]! !== indices[i - 1]! + 1) return false;
  }
  return true;
}

/** Incompatible overlap: shared members but not identical member sets. */
export function staffGroupsOverlapIncompatibly(
  a: readonly StaffId[],
  b: readonly StaffId[]
): boolean {
  const setA = new Set(a.map(String));
  const setB = new Set(b.map(String));
  let shared = 0;
  for (const id of setA) {
    if (setB.has(id)) shared += 1;
  }
  if (shared === 0) return false;
  if (setA.size === setB.size && shared === setA.size) return false;
  return true;
}

export function resolveStaffGroupOverrides(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
  /** Visible staff order for the engraved unit (never DOM order). */
  orderedVisibleStaves: readonly OrderedStaffRef[];
  /**
   * When false, connectors may still resolve across surviving members.
   * Default true suppresses bracket/brace for a single survivor.
   */
  suppressSingleSurvivorConnector?: boolean;
}): ResolvedStaffGroupConnector[] {
  const visibleIds = input.orderedVisibleStaves.map((s) => s.staffId);
  const visibleSet = new Set(visibleIds.map(String));
  const suppressSingle = input.suppressSingleSurvivorConnector !== false;

  const results: ResolvedStaffGroupConnector[] = [];
  for (const d of input.directives) {
    if (!d.enabled) continue;
    if (String(d.layoutProfileId) !== String(input.layoutProfileId)) continue;
    if (!isStaffGroupOverrideDirective(d)) continue;

    const members = d.payload.memberStaffIds;
    const visibleMembers = members.filter((id) => visibleSet.has(String(id)));
    // Sort visible members by resolved order — never invent new order.
    const orderIndex = new Map(
      visibleIds.map((id, i) => [String(id), i])
    );
    const sortedVisible = [...visibleMembers].sort(
      (a, b) =>
        (orderIndex.get(String(a)) ?? 0) - (orderIndex.get(String(b)) ?? 0)
    );

    const singleSurvivor =
      sortedVisible.length < 2 && suppressSingle;
    const effectiveConnector: StaffGroupConnectorKind = singleSurvivor
      ? "none"
      : d.payload.connector;

    results.push({
      directiveId: d.id,
      memberStaffIds: [...members],
      visibleMemberStaffIds: sortedVisible,
      connector: d.payload.connector,
      effectiveConnector,
      label: d.payload.label,
      shortLabel: d.payload.shortLabel,
      barlinePolicy: d.payload.barlinePolicy,
      suppressedForSingleSurvivor: singleSurvivor && d.payload.connector !== "none",
    });
  }
  return results;
}

export function resolveBarlineOverrides(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
  orderedVisibleStaves: readonly OrderedStaffRef[];
}): ResolvedBarlineConnection[] {
  const visibleIds = input.orderedVisibleStaves.map((s) => s.staffId);
  const visibleSet = new Set(visibleIds.map(String));
  const results: ResolvedBarlineConnection[] = [];

  for (const d of input.directives) {
    if (!d.enabled) continue;
    if (String(d.layoutProfileId) !== String(input.layoutProfileId)) continue;
    if (!isBarlineOverrideDirective(d)) continue;

    let staffIds = d.payload.staffIds ?? [];
    if (d.payload.groupDirectiveId) {
      const group = input.directives.find(
        (g) =>
          String(g.id) === String(d.payload.groupDirectiveId) &&
          isStaffGroupOverrideDirective(g)
      );
      if (group && isStaffGroupOverrideDirective(group)) {
        staffIds = group.payload.memberStaffIds;
      }
    }

    const visibleStaffIds = staffIds.filter((id) =>
      visibleSet.has(String(id))
    );
    const mode = d.payload.mode;
    let connects = false;
    let breakBeforeStaffId: StaffId | undefined;
    let breakAfterStaffId: StaffId | undefined;

    if (mode === "independent") {
      connects = false;
    } else if (mode === "connectMembers" || mode === "connectThroughFamily") {
      connects = visibleStaffIds.length >= 2;
    } else if (mode === "breakBefore" && staffIds[0]) {
      breakBeforeStaffId = staffIds[0];
      connects = false;
    } else if (mode === "breakAfter" && staffIds[staffIds.length - 1]) {
      breakAfterStaffId = staffIds[staffIds.length - 1];
      connects = false;
    }

    results.push({
      directiveId: d.id,
      mode,
      staffIds: [...staffIds],
      visibleStaffIds,
      connects,
      breakBeforeStaffId,
      breakAfterStaffId,
    });
  }
  return results;
}

/**
 * Merge profile group overrides over topology default groups for engraving.
 * Does not mutate topology — returns an engraving-only membership list.
 */
export function mergeStaffGroupsForEngraving(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
  orderedVisibleStaves: readonly OrderedStaffRef[];
  /** Phase 3H topology defaults (ownership unchanged). */
  topologyDefaults?: readonly {
    id: string;
    staffIds: readonly StaffId[];
    connector: StaffGroupConnectorKind;
    barlinePolicy?: StaffGroupBarlinePolicy;
    label?: string;
  }[];
}): ResolvedStaffGroupConnector[] {
  const overrides = resolveStaffGroupOverrides({
    layoutProfileId: input.layoutProfileId,
    directives: input.directives,
    orderedVisibleStaves: input.orderedVisibleStaves,
  });
  if (overrides.length > 0) {
    return overrides;
  }

  // Fall through to topology defaults (precedence 3), then empty (4 handled by caller).
  const visibleSet = new Set(
    input.orderedVisibleStaves.map((s) => String(s.staffId))
  );
  const orderIndex = new Map(
    input.orderedVisibleStaves.map((s, i) => [String(s.staffId), i])
  );
  return (input.topologyDefaults ?? []).map((g) => {
    const visible = g.staffIds
      .filter((id) => visibleSet.has(String(id)))
      .slice()
      .sort(
        (a, b) =>
          (orderIndex.get(String(a)) ?? 0) - (orderIndex.get(String(b)) ?? 0)
      );
    const single = visible.length < 2;
    return {
      directiveId: g.id as EngravingDirectiveId,
      memberStaffIds: [...g.staffIds],
      visibleMemberStaffIds: visible,
      connector: g.connector,
      effectiveConnector: single ? "none" : g.connector,
      label: g.label,
      barlinePolicy: g.barlinePolicy ?? "connectMembers",
      suppressedForSingleSurvivor: single && g.connector !== "none",
    };
  });
}

/** Assert ownership map unchanged — pure comparison helper for tests/gates. */
export function staffOwnershipFingerprint(
  staves: readonly { id: StaffId; instrumentId: string }[]
): string {
  return [...staves]
    .map((s) => `${String(s.id)}:${s.instrumentId}`)
    .sort()
    .join("|");
}

export function staffOrderFingerprint(
  orderedStaffIds: readonly StaffId[]
): string {
  return orderedStaffIds.map(String).join(",");
}
