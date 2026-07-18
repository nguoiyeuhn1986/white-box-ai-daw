/**
 * Phase 3J.4 — Resolve semantic vertical spacing for a layout profile.
 *
 * Precedence:
 * 1. explicit profile-scoped pair override (betweenStaves)
 * 2. explicit staff / family override
 * 3. profile spacing policy (systemSpacingPolicy)
 * 4. canonical engraving defaults
 *
 * Never persists y-coordinates. Hidden staves do not create phantom gaps.
 */

import type { LayoutProfileId, MeasureId, StaffId } from "@/types/orchestralScore";
import type {
  EngravingDirective,
  EngravingUnit,
  FamilySpacingOverridePayload,
  SpacingCollisionPolicy,
  SpacingOverrideMode,
  SystemSpacingPolicy,
  SystemSpacingPolicyPayload,
  VerticalSpacingOverridePayload,
  VerticalSpacingTarget,
} from "./types";

/** Canonical defaults in staff-space (semantic — not pixels). */
export const CANONICAL_VERTICAL_SPACING_DEFAULTS: Readonly<{
  afterStaff: number;
  beforeStaff: number;
  betweenStaves: number;
  afterFamily: number;
  betweenSystems: number;
  firstSystemTop: number;
  finalSystemBottom: number;
  minimumSafeStaffGap: number;
  minimumSafeSystemGap: number;
  minimumSafeFamilyGap: number;
}> = Object.freeze({
  afterStaff: 2,
  beforeStaff: 0,
  betweenStaves: 2,
  afterFamily: 3.5,
  betweenSystems: 7,
  firstSystemTop: 4,
  finalSystemBottom: 4,
  /** Absolute floor for inter-staff gap under collision safety. */
  minimumSafeStaffGap: 1.5,
  minimumSafeSystemGap: 4,
  minimumSafeFamilyGap: 2,
});

/** Semantic conversion for packing helpers — never stored as y. */
export const STAFF_SPACE_TO_MM = 1;

export type SpacingStaffCandidate = {
  staffId: StaffId;
  family: string;
  role?: string;
};

export type ResolvedSpacingGap = {
  valueStaffSpace: number;
  source:
    | "pairOverride"
    | "staffOverride"
    | "familyOverride"
    | "systemPolicy"
    | "canonicalDefault";
  clamped: boolean;
};

function isVerticalSpacingPayload(
  payload: EngravingDirective["payload"]
): payload is VerticalSpacingOverridePayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "target" in payload &&
    "spacing" in payload &&
    "mode" in payload
  );
}

function isFamilySpacingPayload(
  payload: EngravingDirective["payload"]
): payload is FamilySpacingOverridePayload {
  return (
    !!payload &&
    typeof payload === "object" &&
    "familyId" in payload &&
    "spacing" in payload &&
    "mode" in payload &&
    !("target" in payload) &&
    !("policy" in payload)
  );
}

function isSystemSpacingPayload(
  payload: EngravingDirective["payload"]
): payload is SystemSpacingPolicyPayload {
  if (!payload || typeof payload !== "object" || !("policy" in payload)) {
    return false;
  }
  const policy = (payload as SystemSpacingPolicyPayload).policy;
  if (!policy || typeof policy !== "object") return false;
  // Distinguish from HideEmptyStavesPolicyPayload.policy (has mode off|system|page).
  if (
    "mode" in policy &&
    (policy.mode === "off" ||
      policy.mode === "system" ||
      policy.mode === "page")
  ) {
    return false;
  }
  return true;
}

export function isVerticalSpacingDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: VerticalSpacingOverridePayload } {
  return d.family === "verticalSpacing" && isVerticalSpacingPayload(d.payload);
}

export function isFamilySpacingDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: FamilySpacingOverridePayload } {
  return d.family === "familySpacing" && isFamilySpacingPayload(d.payload);
}

export function isSystemSpacingPolicyDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: SystemSpacingPolicyPayload } {
  return (
    d.family === "systemSpacingPolicy" && isSystemSpacingPayload(d.payload)
  );
}

export function engravingUnitToStaffSpace(unit: EngravingUnit): number {
  if (unit.unit === "staffSpace") return unit.value;
  return unit.value / STAFF_SPACE_TO_MM;
}

export function engravingUnitToMillimeters(unit: EngravingUnit): number {
  if (unit.unit === "millimeter") return unit.value;
  return unit.value * STAFF_SPACE_TO_MM;
}

function applyMode(
  base: number,
  spacing: EngravingUnit,
  mode: SpacingOverrideMode
): number {
  const v = engravingUnitToStaffSpace(spacing);
  return mode === "add" ? base + v : v;
}

function sameTarget(
  a: VerticalSpacingTarget,
  b: VerticalSpacingTarget
): boolean {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case "afterStaff":
    case "beforeStaff":
      return (
        b.type === a.type && String(a.staffId) === String(b.staffId)
      );
    case "betweenStaves":
      return (
        b.type === "betweenStaves" &&
        String(a.upperStaffId) === String(b.upperStaffId) &&
        String(a.lowerStaffId) === String(b.lowerStaffId)
      );
    case "afterFamily":
      return b.type === "afterFamily" && a.familyId === b.familyId;
    case "betweenSystems":
      return (
        b.type === "betweenSystems" &&
        String(a.boundaryMeasureId) === String(b.boundaryMeasureId)
      );
    case "firstSystemTop":
    case "finalSystemBottom":
      return true;
  }
}

export function resolveSystemSpacingPolicyForProfile(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
}): SystemSpacingPolicy | null {
  const matches = input.directives.filter(
    (d) =>
      d.enabled &&
      String(d.layoutProfileId) === String(input.layoutProfileId) &&
      isSystemSpacingPolicyDirective(d)
  );
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1]!;
  return isSystemSpacingPolicyDirective(last) ? last.payload.policy : null;
}

/**
 * Mark presence flags that raise the collision-safe minimum.
 * Pure semantic — not glyph extents.
 */
export type SpacingCollisionContext = {
  hasDynamicsOrText?: boolean;
  hasHairpins?: boolean;
  hasPedalOrOttava?: boolean;
  hasAnnotations?: boolean;
  hasBracketsOrLabels?: boolean;
};

export function computeSafeMinimumStaffSpace(
  base: number,
  context?: SpacingCollisionContext
): number {
  let min = base;
  if (context?.hasDynamicsOrText) min = Math.max(min, base + 0.5);
  if (context?.hasHairpins) min = Math.max(min, base + 0.75);
  if (context?.hasPedalOrOttava) min = Math.max(min, base + 1);
  if (context?.hasAnnotations) min = Math.max(min, base + 0.5);
  if (context?.hasBracketsOrLabels) min = Math.max(min, base + 0.25);
  return min;
}

export function applyCollisionPolicy(input: {
  requested: number;
  safeMinimum: number;
  policy: SpacingCollisionPolicy;
}):
  | { ok: true; value: number; clamped: boolean }
  | { ok: false; value: number; clamped: false } {
  if (input.requested >= input.safeMinimum) {
    return { ok: true, value: input.requested, clamped: false };
  }
  if (input.policy === "minimumSafe") {
    return { ok: true, value: input.safeMinimum, clamped: true };
  }
  return { ok: false, value: input.requested, clamped: false };
}

/**
 * Resolve a single semantic gap for a target against profile directives.
 */
export function resolveVerticalSpacingGap(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
  target: VerticalSpacingTarget;
  collisionContext?: SpacingCollisionContext;
  /** Override collision policy for this resolve (defaults from directive/policy). */
  collisionPolicy?: SpacingCollisionPolicy;
}): ResolvedSpacingGap & { collisionRejected?: boolean } {
  const profileDirs = input.directives.filter(
    (d) =>
      d.enabled &&
      String(d.layoutProfileId) === String(input.layoutProfileId)
  );

  const defaults = CANONICAL_VERTICAL_SPACING_DEFAULTS;
  let base = defaults.betweenStaves;
  let safeFloor = defaults.minimumSafeStaffGap;
  switch (input.target.type) {
    case "afterStaff":
      base = defaults.afterStaff;
      break;
    case "beforeStaff":
      base = defaults.beforeStaff;
      safeFloor = 0;
      break;
    case "betweenStaves":
      base = defaults.betweenStaves;
      break;
    case "afterFamily":
      base = defaults.afterFamily;
      safeFloor = defaults.minimumSafeFamilyGap;
      break;
    case "betweenSystems":
      base = defaults.betweenSystems;
      safeFloor = defaults.minimumSafeSystemGap;
      break;
    case "firstSystemTop":
      base = defaults.firstSystemTop;
      safeFloor = 0;
      break;
    case "finalSystemBottom":
      base = defaults.finalSystemBottom;
      safeFloor = 0;
      break;
  }

  let value = base;
  let source: ResolvedSpacingGap["source"] = "canonicalDefault";
  let collisionPolicy: SpacingCollisionPolicy =
    input.collisionPolicy ?? "strict";

  const systemPolicy = resolveSystemSpacingPolicyForProfile({
    layoutProfileId: input.layoutProfileId,
    directives: profileDirs,
  });
  if (systemPolicy) {
    collisionPolicy = systemPolicy.collisionPolicy ?? collisionPolicy;
    if (
      input.target.type === "betweenSystems" &&
      systemPolicy.betweenSystems
    ) {
      value = engravingUnitToStaffSpace(systemPolicy.betweenSystems);
      source = "systemPolicy";
    } else if (
      input.target.type === "firstSystemTop" &&
      systemPolicy.firstSystemTop
    ) {
      value = engravingUnitToStaffSpace(systemPolicy.firstSystemTop);
      source = "systemPolicy";
    } else if (
      input.target.type === "finalSystemBottom" &&
      systemPolicy.finalSystemBottom
    ) {
      value = engravingUnitToStaffSpace(systemPolicy.finalSystemBottom);
      source = "systemPolicy";
    }
  }

  // Family overrides (afterFamily or gap after last staff of family).
  for (const d of profileDirs) {
    if (!isFamilySpacingDirective(d)) continue;
    if (input.target.type === "afterFamily") {
      if (d.payload.familyId !== input.target.familyId) continue;
      value = applyMode(base, d.payload.spacing, d.payload.mode);
      source = "familyOverride";
      collisionPolicy = d.payload.collisionPolicy ?? collisionPolicy;
    }
  }

  // Staff-level after/before (not pair).
  for (const d of profileDirs) {
    if (!isVerticalSpacingDirective(d)) continue;
    const t = d.payload.target;
    if (t.type === "betweenStaves") continue;
    if (!sameTarget(t, input.target)) continue;
    value = applyMode(base, d.payload.spacing, d.payload.mode);
    source = "staffOverride";
    collisionPolicy = d.payload.collisionPolicy ?? collisionPolicy;
  }

  // Pair overrides win.
  for (const d of profileDirs) {
    if (!isVerticalSpacingDirective(d)) continue;
    if (d.payload.target.type !== "betweenStaves") continue;
    if (!sameTarget(d.payload.target, input.target)) continue;
    value = applyMode(base, d.payload.spacing, d.payload.mode);
    source = "pairOverride";
    collisionPolicy = d.payload.collisionPolicy ?? collisionPolicy;
  }

  const safeMinimum = computeSafeMinimumStaffSpace(
    safeFloor,
    input.collisionContext
  );
  const applied = applyCollisionPolicy({
    requested: value,
    safeMinimum,
    policy: collisionPolicy,
  });
  if (!applied.ok) {
    return {
      valueStaffSpace: value,
      source,
      clamped: false,
      collisionRejected: true,
    };
  }
  return {
    valueStaffSpace: applied.value,
    source,
    clamped: applied.clamped,
  };
}

/**
 * Resolve inter-staff gaps for a visible staff sequence.
 * Hidden staves must already be excluded from `visibleStaves`.
 */
export function resolveVisibleStaffGaps(input: {
  layoutProfileId: LayoutProfileId;
  directives: readonly EngravingDirective[];
  visibleStaves: readonly SpacingStaffCandidate[];
  collisionContext?: SpacingCollisionContext;
}): {
  gapsAfterStaff: ReadonlyMap<string, ResolvedSpacingGap>;
  /** Ordered gaps between consecutive visible staves (length = n-1). */
  betweenGaps: readonly ResolvedSpacingGap[];
} {
  const gapsAfterStaff = new Map<string, ResolvedSpacingGap>();
  const betweenGaps: ResolvedSpacingGap[] = [];
  const staves = input.visibleStaves;

  for (let i = 0; i < staves.length; i++) {
    const upper = staves[i]!;
    const after = resolveVerticalSpacingGap({
      layoutProfileId: input.layoutProfileId,
      directives: input.directives,
      target: { type: "afterStaff", staffId: upper.staffId },
      collisionContext: input.collisionContext,
    });
    gapsAfterStaff.set(String(upper.staffId), after);

    if (i >= staves.length - 1) continue;
    const lower = staves[i + 1]!;
    const familyChange = upper.family !== lower.family;

    let gap: ResolvedSpacingGap;
    const pair = resolveVerticalSpacingGap({
      layoutProfileId: input.layoutProfileId,
      directives: input.directives,
      target: {
        type: "betweenStaves",
        upperStaffId: upper.staffId,
        lowerStaffId: lower.staffId,
      },
      collisionContext: input.collisionContext,
    });
    if (pair.source === "pairOverride") {
      gap = pair;
    } else if (familyChange) {
      const familyGap = resolveVerticalSpacingGap({
        layoutProfileId: input.layoutProfileId,
        directives: input.directives,
        target: { type: "afterFamily", familyId: upper.family },
        collisionContext: input.collisionContext,
      });
      gap = familyGap;
    } else {
      gap = after.source !== "canonicalDefault" ? after : pair;
    }
    betweenGaps.push(gap);
  }

  return { gapsAfterStaff, betweenGaps };
}

/**
 * Pure packing impact from resolved system heights + system gap.
 * Does not mutate musical content or persist y.
 */
export function recalculatePageCountFromVerticalSpacing(input: {
  systemHeightsStaffSpace: readonly number[];
  betweenSystemGapsStaffSpace: readonly number[];
  firstSystemTopStaffSpace: number;
  finalSystemBottomStaffSpace: number;
  usablePageHeightStaffSpace: number;
}): { pageCount: number; systemsPerPage: number[] } {
  const pages: number[] = [];
  let pageUsed =
    input.firstSystemTopStaffSpace + input.finalSystemBottomStaffSpace;
  let onPage = 0;

  for (let i = 0; i < input.systemHeightsStaffSpace.length; i++) {
    const height = input.systemHeightsStaffSpace[i]!;
    const gapBefore =
      onPage === 0 ? 0 : (input.betweenSystemGapsStaffSpace[i - 1] ?? 0);
    const needed = gapBefore + height;
    if (onPage > 0 && pageUsed + needed > input.usablePageHeightStaffSpace) {
      pages.push(onPage);
      pageUsed =
        input.firstSystemTopStaffSpace +
        input.finalSystemBottomStaffSpace +
        height;
      onPage = 1;
    } else {
      pageUsed += needed;
      onPage += 1;
    }
  }
  if (onPage > 0) pages.push(onPage);
  return {
    pageCount: Math.max(pages.length, input.systemHeightsStaffSpace.length > 0 ? 1 : 0),
    systemsPerPage: pages,
  };
}

export function recalculateContinuousExtentFromVerticalSpacing(input: {
  systemHeightsStaffSpace: readonly number[];
  betweenSystemGapsStaffSpace: readonly number[];
  firstSystemTopStaffSpace: number;
  finalSystemBottomStaffSpace: number;
}): { extentStaffSpace: number; extentMillimeters: number } {
  let extent = input.firstSystemTopStaffSpace + input.finalSystemBottomStaffSpace;
  for (let i = 0; i < input.systemHeightsStaffSpace.length; i++) {
    extent += input.systemHeightsStaffSpace[i]!;
    if (i < input.systemHeightsStaffSpace.length - 1) {
      extent += input.betweenSystemGapsStaffSpace[i] ?? 0;
    }
  }
  return {
    extentStaffSpace: extent,
    extentMillimeters: extent * STAFF_SPACE_TO_MM,
  };
}

/** System height from staff slot + gaps — semantic staff-space, not y. */
export function estimateSystemHeightStaffSpace(input: {
  visibleStaffCount: number;
  betweenGaps: readonly ResolvedSpacingGap[];
  staffSlotStaffSpace?: number;
}): number {
  const slot = input.staffSlotStaffSpace ?? 6.5;
  if (input.visibleStaffCount <= 0) return 0;
  const gaps = input.betweenGaps.reduce(
    (sum, g) => sum + g.valueStaffSpace,
    0
  );
  return input.visibleStaffCount * slot + gaps;
}

export function targetKey(target: VerticalSpacingTarget): string {
  switch (target.type) {
    case "afterStaff":
      return `afterStaff:${String(target.staffId)}`;
    case "beforeStaff":
      return `beforeStaff:${String(target.staffId)}`;
    case "betweenStaves":
      return `betweenStaves:${String(target.upperStaffId)}:${String(target.lowerStaffId)}`;
    case "afterFamily":
      return `afterFamily:${target.familyId}`;
    case "betweenSystems":
      return `betweenSystems:${String(target.boundaryMeasureId)}`;
    case "firstSystemTop":
      return "firstSystemTop";
    case "finalSystemBottom":
      return "finalSystemBottom";
  }
}

export function staffIdsFromTarget(
  target: VerticalSpacingTarget
): StaffId[] {
  switch (target.type) {
    case "afterStaff":
    case "beforeStaff":
      return [target.staffId];
    case "betweenStaves":
      return [target.upperStaffId, target.lowerStaffId];
    default:
      return [];
  }
}

export function measureIdsFromTarget(
  target: VerticalSpacingTarget
): MeasureId[] {
  if (target.type === "betweenSystems") {
    return [target.boundaryMeasureId];
  }
  return [];
}
