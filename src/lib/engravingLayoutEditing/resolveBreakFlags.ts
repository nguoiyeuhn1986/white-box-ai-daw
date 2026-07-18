/**
 * Phase 3J.2 — Resolve profile-scoped breaks into measure packing flags.
 * Never persists page/system indices.
 */

import type { LayoutProfileId, MeasureId } from "@/types/orchestralScore";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type {
  EngravingDirective,
  KeepMeasuresTogetherDirectivePayload,
  MeasureBoundaryAnchor,
  PageBreakDirectivePayload,
  SystemBreakDirectivePayload,
} from "./types";

export type ResolvedMeasureBreakFlags = {
  measureId: MeasureId;
  systemBreakBefore: boolean;
  pageBreakBefore: boolean;
  /** Continuous mode: semantic page boundary without creating a rendered page. */
  continuousSemanticPageBoundary: boolean;
};

export type KeepTogetherGroup = {
  directiveId: string;
  startOrder: number;
  endOrder: number;
  strength: "required" | "preferred";
};

function orderedMeasures(
  measures: readonly MeasureDefinition[]
): MeasureDefinition[] {
  return [...measures].sort((a, b) => a.order - b.order);
}

/**
 * Map an anchor to the measure that receives *BreakBefore flags.
 * edge "before" → that measure; edge "after" → the next measure in order.
 */
export function resolveBreakBeforeMeasureId(input: {
  anchor: MeasureBoundaryAnchor;
  measures: readonly MeasureDefinition[];
}): MeasureId | null {
  const ordered = orderedMeasures(input.measures);
  const idx = ordered.findIndex(
    (m) => String(m.id) === String(input.anchor.measureId)
  );
  if (idx < 0) return null;
  if (input.anchor.edge === "before") {
    return ordered[idx]!.id;
  }
  const next = ordered[idx + 1];
  return next ? next.id : null;
}

export function isSystemBreakDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: SystemBreakDirectivePayload } {
  return (
    d.family === "systemBreak" &&
    !!d.payload &&
    typeof d.payload === "object" &&
    "anchor" in d.payload
  );
}

export function isPageBreakDirective(
  d: EngravingDirective
): d is EngravingDirective & { payload: PageBreakDirectivePayload } {
  return (
    d.family === "pageBreak" &&
    !!d.payload &&
    typeof d.payload === "object" &&
    "anchor" in d.payload
  );
}

export function isKeepTogetherDirective(
  d: EngravingDirective
): d is EngravingDirective & {
  payload: KeepMeasuresTogetherDirectivePayload;
} {
  return (
    d.family === "keepMeasuresTogether" &&
    !!d.payload &&
    typeof d.payload === "object" &&
    "startMeasureId" in d.payload &&
    "endMeasureId" in d.payload
  );
}

/**
 * Precedence when materializing flags:
 * 1. page break (implies system)
 * 2. system break
 * (keep-together is applied by packing, not as *BreakBefore flags)
 */
export function resolveBreakFlagsForProfile(input: {
  layoutProfileId: LayoutProfileId;
  measures: readonly MeasureDefinition[];
  directives: readonly EngravingDirective[];
}): ResolvedMeasureBreakFlags[] {
  const ordered = orderedMeasures(input.measures);
  const byId = new Map<string, ResolvedMeasureBreakFlags>();
  for (const m of ordered) {
    byId.set(String(m.id), {
      measureId: m.id,
      systemBreakBefore: false,
      pageBreakBefore: false,
      continuousSemanticPageBoundary: false,
    });
  }

  const profileDirs = input.directives.filter(
    (d) =>
      d.enabled &&
      String(d.layoutProfileId) === String(input.layoutProfileId)
  );

  for (const d of profileDirs) {
    if (isSystemBreakDirective(d)) {
      const mid = resolveBreakBeforeMeasureId({
        anchor: d.payload.anchor,
        measures: ordered,
      });
      if (!mid) continue;
      const flags = byId.get(String(mid));
      if (flags) flags.systemBreakBefore = true;
    }
  }

  for (const d of profileDirs) {
    if (isPageBreakDirective(d)) {
      const mid = resolveBreakBeforeMeasureId({
        anchor: d.payload.anchor,
        measures: ordered,
      });
      if (!mid) continue;
      const flags = byId.get(String(mid));
      if (flags) {
        flags.pageBreakBefore = true;
        flags.systemBreakBefore = true;
        flags.continuousSemanticPageBoundary = true;
      }
    }
  }

  return ordered.map((m) => byId.get(String(m.id))!);
}

/**
 * Materialize profile break directives onto MeasureDefinition clones.
 * Does not mutate input. Does not write page/system indices.
 */
export function materializeMeasureBreakFlags(input: {
  layoutProfileId: LayoutProfileId;
  measures: readonly MeasureDefinition[];
  directives: readonly EngravingDirective[];
}): MeasureDefinition[] {
  const flags = resolveBreakFlagsForProfile(input);
  const byId = new Map(flags.map((f) => [String(f.measureId), f]));
  return input.measures.map((m) => {
    const f = byId.get(String(m.id));
    if (!f) return { ...m };
    return {
      ...m,
      systemBreakBefore: f.systemBreakBefore || undefined,
      pageBreakBefore: f.pageBreakBefore || undefined,
    };
  });
}

export function collectKeepTogetherGroups(input: {
  layoutProfileId: LayoutProfileId;
  measures: readonly MeasureDefinition[];
  directives: readonly EngravingDirective[];
}): KeepTogetherGroup[] {
  const orderById = new Map(
    orderedMeasures(input.measures).map((m) => [String(m.id), m.order])
  );
  const groups: KeepTogetherGroup[] = [];
  for (const d of input.directives) {
    if (
      !d.enabled ||
      String(d.layoutProfileId) !== String(input.layoutProfileId) ||
      !isKeepTogetherDirective(d)
    ) {
      continue;
    }
    const startOrder = orderById.get(String(d.payload.startMeasureId));
    const endOrder = orderById.get(String(d.payload.endMeasureId));
    if (startOrder === undefined || endOrder === undefined) continue;
    groups.push({
      directiveId: String(d.id),
      startOrder: Math.min(startOrder, endOrder),
      endOrder: Math.max(startOrder, endOrder),
      strength: d.payload.strength,
    });
  }
  return groups;
}

/**
 * Precedence for packing decisions (higher wins):
 * 1 page break, 2 system break, 3 required keep, 4 preferred keep, 5 automatic
 */
export const BREAK_PRECEDENCE = Object.freeze({
  pageBreak: 1,
  systemBreak: 2,
  requiredKeepTogether: 3,
  preferredKeepTogether: 4,
  automatic: 5,
} as const);
