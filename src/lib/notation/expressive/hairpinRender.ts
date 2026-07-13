/**
 * Phase 2F.5D — Explicit hairpin rendering helpers.
 * One canonical hairpin ID → system/measure-local visual fragments.
 * Never persists fragment coordinates. Never infers hairpins from dynamics.
 */

import type { Stave } from "vexflow";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { Rational } from "@/types/scorePosition";
import {
  emptyExpressiveMarkState,
  type ExpressiveMarkDiagnostic,
  type ExpressiveMarkState,
  type HairpinKind,
  type HairpinSpan,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";

export type HairpinFragmentKind = "full" | "start" | "middle" | "end";

export type HairpinSide = "above" | "below";

export type PreparedHairpin = {
  id: string;
  kind: HairpinKind;
  placement: MarkPlacement;
  instrumentId: string;
  staffId: string;
  startMeasureId: string;
  endMeasureId: string;
  startMeasureIndex: number;
  endMeasureIndex: number;
  startPosition: Rational;
  endPosition: Rational;
  startBeatInMeasure: number;
  endBeatInMeasure: number;
};

export type HairpinVisualFragment = {
  hairpinId: string;
  kind: HairpinKind;
  placement: MarkPlacement;
  fragment: HairpinFragmentKind;
  staffId: string;
  measureIndex: number;
  startBeatInMeasure: number;
  endBeatInMeasure: number;
};

/** Auto defaults below the staff. */
export function resolveHairpinSide(placement: MarkPlacement): HairpinSide {
  if (placement === "above") return "above";
  return "below";
}

function parseMeasureOrderFallback(measureId: string): number | null {
  const match = /(?:^|[^0-9])m(\d+)$/i.exec(measureId);
  if (match) return Number(match[1]);
  const trailing = /(\d+)$/.exec(measureId);
  if (trailing) return Number(trailing[1]);
  return null;
}

export function prepareHairpinsFromState(
  state: ExpressiveMarkState | null | undefined,
  options?: {
    measureOrderById?: ReadonlyMap<string, number>;
    staffIds?: ReadonlySet<string>;
    measureIds?: ReadonlySet<string>;
    measureIndices?: ReadonlySet<number>;
  }
): {
  prepared: PreparedHairpin[];
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const prepared: PreparedHairpin[] = [];
  if (!state) return { prepared, diagnostics };

  for (const mark of Object.values(state.hairpins)) {
    const staffId = String(mark.staffId);
    const startMeasureId = String(mark.start.measureId);
    const endMeasureId = String(mark.end.measureId);
    const startMeasureIndex =
      options?.measureOrderById?.get(startMeasureId) ??
      parseMeasureOrderFallback(startMeasureId);
    const endMeasureIndex =
      options?.measureOrderById?.get(endMeasureId) ??
      parseMeasureOrderFallback(endMeasureId);

    if (options?.staffIds && !options.staffIds.has(staffId)) continue;

    if (
      startMeasureIndex == null ||
      endMeasureIndex == null ||
      !Number.isFinite(mark.start.position.numerator) ||
      !Number.isFinite(mark.start.position.denominator) ||
      mark.start.position.denominator === 0 ||
      !Number.isFinite(mark.end.position.numerator) ||
      !Number.isFinite(mark.end.position.denominator) ||
      mark.end.position.denominator === 0
    ) {
      diagnostics.push({
        code: "HAIRPIN_RENDER_RANGE_INVALID",
        markId: String(mark.id),
        message: `Hairpin ${String(mark.id)} has an unusable render range`,
      });
      continue;
    }

    if (options?.measureIds) {
      const intersects =
        options.measureIds.has(startMeasureId) ||
        options.measureIds.has(endMeasureId) ||
        [...options.measureIds].some((id) => {
          const order =
            options.measureOrderById?.get(id) ?? parseMeasureOrderFallback(id);
          return (
            order != null &&
            order >= startMeasureIndex &&
            order <= endMeasureIndex
          );
        });
      if (!intersects) continue;
    }

    if (options?.measureIndices) {
      const intersects = [...options.measureIndices].some(
        (index) => index >= startMeasureIndex && index <= endMeasureIndex
      );
      if (!intersects) continue;
    }

    prepared.push({
      id: String(mark.id),
      kind: mark.kind,
      placement: mark.placement,
      instrumentId: String(mark.instrumentId),
      staffId,
      startMeasureId,
      endMeasureId,
      startMeasureIndex,
      endMeasureIndex,
      startPosition: normalizeRational(mark.start.position),
      endPosition: normalizeRational(mark.end.position),
      startBeatInMeasure: rationalToBeatInMeasure(mark.start.position),
      endBeatInMeasure: rationalToBeatInMeasure(mark.end.position),
    });
  }

  prepared.sort((a, b) => {
    const mi = a.startMeasureIndex - b.startMeasureIndex;
    if (mi !== 0) return mi;
    if (a.startBeatInMeasure !== b.startBeatInMeasure) {
      return a.startBeatInMeasure - b.startBeatInMeasure;
    }
    return a.id.localeCompare(b.id);
  });

  return { prepared, diagnostics };
}

/**
 * Split one prepared hairpin into the fragment that belongs to a measure.
 * Returns null when the hairpin does not intersect the measure.
 */
export function fragmentHairpinForMeasure(
  hairpin: PreparedHairpin,
  measureIndex: number,
  measureBeats: number
): HairpinVisualFragment | null {
  if (
    measureIndex < hairpin.startMeasureIndex ||
    measureIndex > hairpin.endMeasureIndex
  ) {
    return null;
  }

  const sameMeasure =
    hairpin.startMeasureIndex === hairpin.endMeasureIndex;
  if (sameMeasure) {
    if (!(hairpin.endBeatInMeasure > hairpin.startBeatInMeasure)) {
      return null;
    }
    return {
      hairpinId: hairpin.id,
      kind: hairpin.kind,
      placement: hairpin.placement,
      fragment: "full",
      staffId: hairpin.staffId,
      measureIndex,
      startBeatInMeasure: hairpin.startBeatInMeasure,
      endBeatInMeasure: hairpin.endBeatInMeasure,
    };
  }

  if (measureIndex === hairpin.startMeasureIndex) {
    const endBeat = measureBeats;
    if (!(endBeat > hairpin.startBeatInMeasure)) return null;
    return {
      hairpinId: hairpin.id,
      kind: hairpin.kind,
      placement: hairpin.placement,
      fragment: "start",
      staffId: hairpin.staffId,
      measureIndex,
      startBeatInMeasure: hairpin.startBeatInMeasure,
      endBeatInMeasure: endBeat,
    };
  }

  if (measureIndex === hairpin.endMeasureIndex) {
    const startBeat = 0;
    if (!(hairpin.endBeatInMeasure > startBeat)) return null;
    return {
      hairpinId: hairpin.id,
      kind: hairpin.kind,
      placement: hairpin.placement,
      fragment: "end",
      staffId: hairpin.staffId,
      measureIndex,
      startBeatInMeasure: startBeat,
      endBeatInMeasure: hairpin.endBeatInMeasure,
    };
  }

  // Middle measure between start and end.
  return {
    hairpinId: hairpin.id,
    kind: hairpin.kind,
    placement: hairpin.placement,
    fragment: "middle",
    staffId: hairpin.staffId,
    measureIndex,
    startBeatInMeasure: 0,
    endBeatInMeasure: measureBeats,
  };
}

export function hairpinFragmentsForMeasureStaff(
  prepared: readonly PreparedHairpin[],
  measureIndex: number,
  staffId: string,
  measureBeats: number
): HairpinVisualFragment[] {
  const fragments: HairpinVisualFragment[] = [];
  for (const hairpin of prepared) {
    if (String(hairpin.staffId) !== staffId) continue;
    const fragment = fragmentHairpinForMeasure(
      hairpin,
      measureIndex,
      measureBeats
    );
    if (fragment) fragments.push(fragment);
  }
  return fragments;
}

export function hairpinYOnStave(
  stave: Stave,
  side: HairpinSide,
  /** Nudge away from dynamics when both occupy the same side. */
  dynamicsOnSide = false
): number {
  const spacing = stave.getSpacingBetweenLines?.() ?? 10;
  if (side === "above") {
    return stave.getYForLine(-1) - (dynamicsOnSide ? spacing * 0.85 : 0);
  }
  // Default below: slightly under the usual dynamic line (10).
  return stave.getYForLine(10) + (dynamicsOnSide ? spacing * 0.95 : spacing * 0.35);
}

function beatToX(
  beat: number,
  stave: Stave,
  measureBeats: number,
  formatWidth: number
): number {
  const noteStart = stave.getNoteStartX();
  const width = Math.max(1, formatWidth);
  const clamped = Math.max(0, Math.min(measureBeats, beat));
  const ratio = measureBeats > 0 ? clamped / measureBeats : 0;
  return noteStart + ratio * width;
}

/**
 * Draw hairpin wedge paths. Continuation fragments stay visually continuous:
 * open edges meet at system/measure boundaries.
 */
export function drawHairpinFragmentsOnStave(input: {
  fragments: readonly HairpinVisualFragment[];
  stave: Stave;
  ctx: {
    beginPath: () => void;
    moveTo: (x: number, y: number) => void;
    lineTo: (x: number, y: number) => void;
    stroke: () => void;
    setStrokeStyle?: (style: string) => void;
    setLineWidth?: (width: number) => void;
    openGroup?: (name?: string, id?: string) => void;
    closeGroup?: () => void;
  };
  measureBeats: number;
  formatWidth: number;
  /** Beat keys (toFixed 6) that already have dynamics on the same side. */
  dynamicBeatsBySide?: Partial<Record<HairpinSide, ReadonlySet<string>>>;
}): ExpressiveMarkDiagnostic[] {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const halfOpen = 4.5;

  for (const fragment of input.fragments) {
    if (!(fragment.endBeatInMeasure > fragment.startBeatInMeasure)) {
      diagnostics.push({
        code: "HAIRPIN_RENDER_RANGE_INVALID",
        markId: fragment.hairpinId,
        message: `Hairpin fragment ${fragment.hairpinId} has zero local duration`,
      });
      continue;
    }

    const side = resolveHairpinSide(fragment.placement);
    const dynSet = input.dynamicBeatsBySide?.[side];
    const dynamicsOnSide = Boolean(
      dynSet &&
        [...dynSet].some((beatKey) => {
          const beat = Number(beatKey);
          return (
            Number.isFinite(beat) &&
            beat >= fragment.startBeatInMeasure &&
            beat <= fragment.endBeatInMeasure
          );
        })
    );
    const y = hairpinYOnStave(input.stave, side, dynamicsOnSide);
    const x1 = beatToX(
      fragment.startBeatInMeasure,
      input.stave,
      input.measureBeats,
      input.formatWidth
    );
    const x2 = beatToX(
      fragment.endBeatInMeasure,
      input.stave,
      input.measureBeats,
      input.formatWidth
    );
    if (!(x2 > x1)) {
      diagnostics.push({
        code: "HAIRPIN_FRAGMENT_UNAVAILABLE",
        markId: fragment.hairpinId,
        message: `Hairpin fragment ${fragment.hairpinId} has no drawable width`,
      });
      continue;
    }

    try {
      input.ctx.openGroup?.(
        "hairpin",
        `${fragment.hairpinId}:${fragment.fragment}:${fragment.measureIndex}`
      );
      input.ctx.setStrokeStyle?.("#111");
      input.ctx.setLineWidth?.(1.15);
      input.ctx.beginPath();

      const crescendo = fragment.kind === "crescendo";
      if (fragment.fragment === "full") {
        if (crescendo) {
          input.ctx.moveTo(x1, y);
          input.ctx.lineTo(x2, y - halfOpen);
          input.ctx.moveTo(x1, y);
          input.ctx.lineTo(x2, y + halfOpen);
        } else {
          input.ctx.moveTo(x1, y - halfOpen);
          input.ctx.lineTo(x2, y);
          input.ctx.moveTo(x1, y + halfOpen);
          input.ctx.lineTo(x2, y);
        }
      } else if (fragment.fragment === "start") {
        if (crescendo) {
          input.ctx.moveTo(x1, y);
          input.ctx.lineTo(x2, y - halfOpen);
          input.ctx.moveTo(x1, y);
          input.ctx.lineTo(x2, y + halfOpen);
        } else {
          input.ctx.moveTo(x1, y - halfOpen);
          input.ctx.lineTo(x2, y - halfOpen * 0.35);
          input.ctx.moveTo(x1, y + halfOpen);
          input.ctx.lineTo(x2, y + halfOpen * 0.35);
        }
      } else if (fragment.fragment === "middle") {
        input.ctx.moveTo(x1, y - halfOpen);
        input.ctx.lineTo(x2, y - halfOpen);
        input.ctx.moveTo(x1, y + halfOpen);
        input.ctx.lineTo(x2, y + halfOpen);
      } else {
        // end
        if (crescendo) {
          input.ctx.moveTo(x1, y - halfOpen * 0.35);
          input.ctx.lineTo(x2, y - halfOpen);
          input.ctx.moveTo(x1, y + halfOpen * 0.35);
          input.ctx.lineTo(x2, y + halfOpen);
        } else {
          input.ctx.moveTo(x1, y - halfOpen);
          input.ctx.lineTo(x2, y);
          input.ctx.moveTo(x1, y + halfOpen);
          input.ctx.lineTo(x2, y);
        }
      }

      input.ctx.stroke();
      input.ctx.closeGroup?.();
    } catch (error) {
      diagnostics.push({
        code: "HAIRPIN_FRAGMENT_UNAVAILABLE",
        markId: fragment.hairpinId,
        message:
          error instanceof Error
            ? error.message
            : `Failed to draw hairpin ${fragment.hairpinId}`,
      });
    }
  }

  return diagnostics;
}

export function attachmentToPreparedHairpin(
  mark: HairpinSpan,
  startMeasureIndex: number,
  endMeasureIndex: number
): PreparedHairpin {
  return {
    id: String(mark.id),
    kind: mark.kind,
    placement: mark.placement,
    instrumentId: String(mark.instrumentId),
    staffId: String(mark.staffId),
    startMeasureId: String(mark.start.measureId),
    endMeasureId: String(mark.end.measureId),
    startMeasureIndex,
    endMeasureIndex,
    startPosition: normalizeRational(mark.start.position),
    endPosition: normalizeRational(mark.end.position),
    startBeatInMeasure: rationalToBeatInMeasure(mark.start.position),
    endBeatInMeasure: rationalToBeatInMeasure(mark.end.position),
  };
}

export function emptyPreparedHairpins(): PreparedHairpin[] {
  return [];
}

export function hairpinsStateOrEmpty(
  state: ExpressiveMarkState | null | undefined
): ExpressiveMarkState {
  return state ?? emptyExpressiveMarkState();
}
