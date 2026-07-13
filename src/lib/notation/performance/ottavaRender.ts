/**
 * Phase 2F.6C — Explicit ottava rendering helpers.
 * One canonical OttavaSpan → system/measure-local visual fragments.
 * Never persists fragment coordinates.
 */

import type { Stave } from "vexflow";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { Rational } from "@/types/scorePosition";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";
import {
  emptyPerformanceMarkState,
  type OttavaKind,
  type OttavaPlacement,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
} from "@/types/performanceMarks";

export type OttavaFragmentKind = "full" | "start" | "middle" | "end";

export type OttavaSide = "above" | "below";

export type PreparedOttava = {
  id: string;
  kind: OttavaKind;
  placement: OttavaPlacement;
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
  label: string;
};

export type OttavaVisualFragment = {
  ottavaId: string;
  kind: OttavaKind;
  placement: OttavaPlacement;
  fragment: OttavaFragmentKind;
  staffId: string;
  measureIndex: number;
  startBeatInMeasure: number;
  endBeatInMeasure: number;
  label?: string;
};

/** Auto: 8va/15ma above; 8vb/15mb below. Explicit placement overrides. */
export function resolveOttavaSide(
  kind: OttavaKind,
  placement: OttavaPlacement
): OttavaSide {
  if (placement === "above") return "above";
  if (placement === "below") return "below";
  if (kind === "8va" || kind === "15ma") return "above";
  return "below";
}

export function defaultLabel(kind: OttavaKind, text?: string): string {
  return text ?? kind;
}

function parseMeasureOrderFallback(measureId: string): number | null {
  const match = /(?:^|[^0-9])m(\d+)$/i.exec(measureId);
  if (match) return Number(match[1]);
  const trailing = /(\d+)$/.exec(measureId);
  if (trailing) return Number(trailing[1]);
  return null;
}

export function prepareOttavasFromState(
  state: PerformanceMarkState | null | undefined,
  options?: {
    measureOrderById?: ReadonlyMap<string, number>;
    staffIds?: ReadonlySet<string>;
    measureIds?: ReadonlySet<string>;
    measureIndices?: ReadonlySet<number>;
  }
): {
  prepared: PreparedOttava[];
  diagnostics: PerformanceMarkDiagnostic[];
} {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const prepared: PreparedOttava[] = [];
  const source = state ?? emptyPerformanceMarkState();

  for (const mark of Object.values(source.ottavas)) {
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
        code: "OTTAVA_FRAGMENT_UNAVAILABLE",
        markId: String(mark.id),
        message: `Ottava ${String(mark.id)} has an unusable render range`,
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
      label: defaultLabel(mark.kind, mark.text),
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

export function fragmentOttavaForMeasure(
  ottava: PreparedOttava,
  measureIndex: number,
  measureBeats: number
): OttavaVisualFragment | null {
  if (
    measureIndex < ottava.startMeasureIndex ||
    measureIndex > ottava.endMeasureIndex
  ) {
    return null;
  }

  const sameMeasure = ottava.startMeasureIndex === ottava.endMeasureIndex;
  if (sameMeasure) {
    if (!(ottava.endBeatInMeasure > ottava.startBeatInMeasure)) return null;
    return {
      ottavaId: ottava.id,
      kind: ottava.kind,
      placement: ottava.placement,
      fragment: "full",
      staffId: ottava.staffId,
      measureIndex,
      startBeatInMeasure: ottava.startBeatInMeasure,
      endBeatInMeasure: ottava.endBeatInMeasure,
      label: ottava.label,
    };
  }

  if (measureIndex === ottava.startMeasureIndex) {
    const endBeat = measureBeats;
    if (!(endBeat > ottava.startBeatInMeasure)) return null;
    return {
      ottavaId: ottava.id,
      kind: ottava.kind,
      placement: ottava.placement,
      fragment: "start",
      staffId: ottava.staffId,
      measureIndex,
      startBeatInMeasure: ottava.startBeatInMeasure,
      endBeatInMeasure: endBeat,
      label: ottava.label,
    };
  }

  if (measureIndex === ottava.endMeasureIndex) {
    if (!(ottava.endBeatInMeasure > 0)) return null;
    return {
      ottavaId: ottava.id,
      kind: ottava.kind,
      placement: ottava.placement,
      fragment: "end",
      staffId: ottava.staffId,
      measureIndex,
      startBeatInMeasure: 0,
      endBeatInMeasure: ottava.endBeatInMeasure,
    };
  }

  return {
    ottavaId: ottava.id,
    kind: ottava.kind,
    placement: ottava.placement,
    fragment: "middle",
    staffId: ottava.staffId,
    measureIndex,
    startBeatInMeasure: 0,
    endBeatInMeasure: measureBeats,
  };
}

export function ottavaFragmentsForMeasureStaff(
  prepared: readonly PreparedOttava[],
  measureIndex: number,
  staffId: string,
  measureBeats: number
): OttavaVisualFragment[] {
  const fragments: OttavaVisualFragment[] = [];
  for (const ottava of prepared) {
    if (String(ottava.staffId) !== staffId) continue;
    const fragment = fragmentOttavaForMeasure(ottava, measureIndex, measureBeats);
    if (fragment) fragments.push(fragment);
  }
  return fragments;
}

export function ottavaYOnStave(stave: Stave, side: OttavaSide): number {
  const spacing = stave.getSpacingBetweenLines?.() ?? 10;
  if (side === "above") {
    return stave.getYForLine(-1) - spacing;
  }
  return stave.getYForLine(4) + spacing * 1.2;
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

type DrawCtx = {
  beginPath: () => void;
  moveTo: (x: number, y: number) => void;
  lineTo: (x: number, y: number) => void;
  stroke: () => void;
  fillText?: (text: string, x: number, y: number) => void;
  setStrokeStyle?: (style: string) => void;
  setFillStyle?: (style: string) => void;
  setLineWidth?: (width: number) => void;
  setLineDash?: (segments: number[]) => void;
  setFont?: (font: string) => void;
  openGroup?: (name?: string, id?: string) => void;
  closeGroup?: () => void;
};

function drawTerminalHook(
  ctx: DrawCtx,
  x: number,
  y: number,
  side: OttavaSide,
  hookLength: number
): void {
  const towardStaff = side === "above" ? 1 : -1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y + towardStaff * hookLength);
  ctx.stroke();
}

/**
 * Draw ottava label + dashed horizontal line + terminal hook.
 * Label appears only on full/start fragments (house policy: no continuation text).
 */
export function drawOttavaFragmentsOnStave(input: {
  fragments: readonly OttavaVisualFragment[];
  stave: Stave;
  ctx: DrawCtx;
  measureBeats: number;
  formatWidth: number;
}): PerformanceMarkDiagnostic[] {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const hookLength = 8;

  for (const fragment of input.fragments) {
    if (!(fragment.endBeatInMeasure > fragment.startBeatInMeasure)) {
      diagnostics.push({
        code: "OTTAVA_FRAGMENT_UNAVAILABLE",
        markId: fragment.ottavaId,
        message: `Ottava fragment ${fragment.ottavaId} has zero local duration`,
      });
      continue;
    }

    const side = resolveOttavaSide(fragment.kind, fragment.placement);
    const y = ottavaYOnStave(input.stave, side);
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
        code: "OTTAVA_FRAGMENT_UNAVAILABLE",
        markId: fragment.ottavaId,
        message: `Ottava fragment ${fragment.ottavaId} has non-positive width`,
      });
      continue;
    }

    const showLabel =
      (fragment.fragment === "full" || fragment.fragment === "start") &&
      Boolean(fragment.label);

    input.ctx.openGroup?.("ottava", fragment.ottavaId);
    input.ctx.setStrokeStyle?.("#1a1a1a");
    input.ctx.setFillStyle?.("#1a1a1a");
    input.ctx.setLineWidth?.(1);
    input.ctx.setFont?.("italic 12px serif");

    if (showLabel && fragment.label) {
      if (input.ctx.fillText) {
        input.ctx.fillText(fragment.label, x1, y + (side === "above" ? -4 : -2));
      } else {
        diagnostics.push({
          code: "OTTAVA_RENDER_LABEL_UNAVAILABLE",
          markId: fragment.ottavaId,
          message: `Ottava label for ${fragment.ottavaId} cannot be drawn`,
        });
      }
    }

    input.ctx.setLineDash?.([4, 3]);
    input.ctx.beginPath();
    input.ctx.moveTo(x1, y);
    input.ctx.lineTo(x2, y);
    input.ctx.stroke();
    input.ctx.setLineDash?.([]);

    if (fragment.fragment === "full" || fragment.fragment === "end") {
      drawTerminalHook(input.ctx, x2, y, side, hookLength);
    }

    input.ctx.closeGroup?.();
  }

  return diagnostics;
}
