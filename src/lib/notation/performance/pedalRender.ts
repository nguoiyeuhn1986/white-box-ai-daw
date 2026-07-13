/**
 * Phase 2F.6B — Explicit pedal rendering helpers.
 * One canonical PedalSpan → system/measure-local visual fragments.
 * Never persists fragment coordinates. Pedal stays below the staff.
 */

import type { Stave } from "vexflow";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { Rational } from "@/types/scorePosition";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";
import {
  emptyPerformanceMarkState,
  type PedalKind,
  type PedalStyle,
  type PedalSpan,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
} from "@/types/performanceMarks";

export type PedalFragmentKind = "full" | "start" | "middle" | "end";

export type PreparedPedal = {
  id: string;
  kind: PedalKind;
  style: PedalStyle;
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
  startText: string;
  endText: string;
  changeBeatsByMeasure: ReadonlyMap<number, readonly number[]>;
};

export type PedalVisualFragment = {
  pedalId: string;
  kind: PedalKind;
  style: PedalStyle;
  fragment: PedalFragmentKind;
  staffId: string;
  measureIndex: number;
  startBeatInMeasure: number;
  endBeatInMeasure: number;
  startText?: string;
  endText?: string;
  changeBeats: readonly number[];
};

function parseMeasureOrderFallback(measureId: string): number | null {
  const match = /(?:^|[^0-9])m(\d+)$/i.exec(measureId);
  if (match) return Number(match[1]);
  const trailing = /(\d+)$/.exec(measureId);
  if (trailing) return Number(trailing[1]);
  return null;
}

function defaultStartText(mark: PedalSpan): string {
  if (mark.startText) return mark.startText;
  if (mark.kind === "sostenuto") return "Sost.";
  if (mark.kind === "unaCorda") return "una corda";
  return "Ped.";
}

function defaultEndText(mark: PedalSpan): string {
  if (mark.endText) return mark.endText;
  if (mark.kind === "unaCorda") return "tre corda";
  return "*";
}

export function preparePedalsFromState(
  state: PerformanceMarkState | null | undefined,
  options?: {
    measureOrderById?: ReadonlyMap<string, number>;
    staffIds?: ReadonlySet<string>;
    measureIds?: ReadonlySet<string>;
    measureIndices?: ReadonlySet<number>;
  }
): {
  prepared: PreparedPedal[];
  diagnostics: PerformanceMarkDiagnostic[];
} {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const prepared: PreparedPedal[] = [];
  const source = state ?? emptyPerformanceMarkState();

  for (const mark of Object.values(source.pedals)) {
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
        code: "PEDAL_FRAGMENT_UNAVAILABLE",
        markId: String(mark.id),
        message: `Pedal ${String(mark.id)} has an unusable render range`,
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

    const changeBeatsByMeasure = new Map<number, number[]>();
    for (const change of mark.changeAnchors ?? []) {
      const measureId = String(change.measureId);
      const measureIndex =
        options?.measureOrderById?.get(measureId) ??
        parseMeasureOrderFallback(measureId);
      if (measureIndex == null) {
        diagnostics.push({
          code: "PEDAL_FRAGMENT_UNAVAILABLE",
          markId: String(mark.id),
          message: `Pedal change on ${String(mark.id)} cannot be placed`,
        });
        continue;
      }
      const beat = rationalToBeatInMeasure(change.position);
      const list = changeBeatsByMeasure.get(measureIndex) ?? [];
      list.push(beat);
      changeBeatsByMeasure.set(measureIndex, list);
    }

    prepared.push({
      id: String(mark.id),
      kind: mark.kind,
      style: mark.style,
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
      startText: defaultStartText(mark),
      endText: defaultEndText(mark),
      changeBeatsByMeasure,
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

export function fragmentPedalForMeasure(
  pedal: PreparedPedal,
  measureIndex: number,
  measureBeats: number
): PedalVisualFragment | null {
  if (
    measureIndex < pedal.startMeasureIndex ||
    measureIndex > pedal.endMeasureIndex
  ) {
    return null;
  }

  const changeBeats = [...(pedal.changeBeatsByMeasure.get(measureIndex) ?? [])].sort(
    (a, b) => a - b
  );

  const sameMeasure = pedal.startMeasureIndex === pedal.endMeasureIndex;
  if (sameMeasure) {
    if (!(pedal.endBeatInMeasure > pedal.startBeatInMeasure)) return null;
    return {
      pedalId: pedal.id,
      kind: pedal.kind,
      style: pedal.style,
      fragment: "full",
      staffId: pedal.staffId,
      measureIndex,
      startBeatInMeasure: pedal.startBeatInMeasure,
      endBeatInMeasure: pedal.endBeatInMeasure,
      startText: pedal.startText,
      endText: pedal.endText,
      changeBeats,
    };
  }

  if (measureIndex === pedal.startMeasureIndex) {
    const endBeat = measureBeats;
    if (!(endBeat > pedal.startBeatInMeasure)) return null;
    return {
      pedalId: pedal.id,
      kind: pedal.kind,
      style: pedal.style,
      fragment: "start",
      staffId: pedal.staffId,
      measureIndex,
      startBeatInMeasure: pedal.startBeatInMeasure,
      endBeatInMeasure: endBeat,
      startText: pedal.startText,
      changeBeats,
    };
  }

  if (measureIndex === pedal.endMeasureIndex) {
    if (!(pedal.endBeatInMeasure > 0)) return null;
    return {
      pedalId: pedal.id,
      kind: pedal.kind,
      style: pedal.style,
      fragment: "end",
      staffId: pedal.staffId,
      measureIndex,
      startBeatInMeasure: 0,
      endBeatInMeasure: pedal.endBeatInMeasure,
      endText: pedal.endText,
      changeBeats,
    };
  }

  return {
    pedalId: pedal.id,
    kind: pedal.kind,
    style: pedal.style,
    fragment: "middle",
    staffId: pedal.staffId,
    measureIndex,
    startBeatInMeasure: 0,
    endBeatInMeasure: measureBeats,
    changeBeats,
  };
}

export function pedalFragmentsForMeasureStaff(
  prepared: readonly PreparedPedal[],
  measureIndex: number,
  staffId: string,
  measureBeats: number
): PedalVisualFragment[] {
  const fragments: PedalVisualFragment[] = [];
  for (const pedal of prepared) {
    if (String(pedal.staffId) !== staffId) continue;
    const fragment = fragmentPedalForMeasure(pedal, measureIndex, measureBeats);
    if (fragment) fragments.push(fragment);
  }
  return fragments;
}

export function pedalYOnStave(stave: Stave): number {
  const spacing = stave.getSpacingBetweenLines?.() ?? 10;
  // Below staff — under dynamics / hairpins.
  return stave.getYForLine(10) + spacing * 1.6;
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
  setFont?: (font: string) => void;
  openGroup?: (name?: string, id?: string) => void;
  closeGroup?: () => void;
};

function drawNotch(
  ctx: DrawCtx,
  x: number,
  y: number,
  height: number
): void {
  ctx.beginPath();
  ctx.moveTo(x, y - height);
  ctx.lineTo(x, y + height * 0.15);
  ctx.stroke();
}

/**
 * Draw pedal line / text / mixed fragments below the staff.
 * Unknown styles emit PEDAL_RENDER_STYLE_UNSUPPORTED and fall back to line.
 */
export function drawPedalFragmentsOnStave(input: {
  fragments: readonly PedalVisualFragment[];
  stave: Stave;
  ctx: DrawCtx;
  measureBeats: number;
  formatWidth: number;
}): PerformanceMarkDiagnostic[] {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const y = pedalYOnStave(input.stave);
  const notch = 5;

  for (const fragment of input.fragments) {
    if (!(fragment.endBeatInMeasure > fragment.startBeatInMeasure)) {
      diagnostics.push({
        code: "PEDAL_FRAGMENT_UNAVAILABLE",
        markId: fragment.pedalId,
        message: `Pedal fragment ${fragment.pedalId} has zero local duration`,
      });
      continue;
    }

    const style =
      fragment.style === "line" ||
      fragment.style === "text" ||
      fragment.style === "mixed"
        ? fragment.style
        : "line";
    if (style !== fragment.style) {
      diagnostics.push({
        code: "PEDAL_RENDER_STYLE_UNSUPPORTED",
        markId: fragment.pedalId,
        message: `Pedal style ${String(fragment.style)} unsupported; using line`,
      });
    }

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
        code: "PEDAL_FRAGMENT_UNAVAILABLE",
        markId: fragment.pedalId,
        message: `Pedal fragment ${fragment.pedalId} has non-positive width`,
      });
      continue;
    }

    input.ctx.openGroup?.("pedal", fragment.pedalId);
    input.ctx.setStrokeStyle?.("#1a1a1a");
    input.ctx.setFillStyle?.("#1a1a1a");
    input.ctx.setLineWidth?.(1.1);
    input.ctx.setFont?.("italic 11px serif");

    const showStartText =
      (style === "text" || style === "mixed") &&
      (fragment.fragment === "full" || fragment.fragment === "start") &&
      Boolean(fragment.startText);
    const showEndText =
      (style === "text" || style === "mixed") &&
      (fragment.fragment === "full" || fragment.fragment === "end") &&
      Boolean(fragment.endText);
    const showLine = style === "line" || style === "mixed";

    if (showStartText && fragment.startText && input.ctx.fillText) {
      input.ctx.fillText(fragment.startText, x1, y - 2);
    }
    if (showEndText && fragment.endText && input.ctx.fillText) {
      const endLabel = fragment.endText;
      input.ctx.fillText(endLabel, x2 - endLabel.length * 5, y - 2);
    }

    if (showLine) {
      if (fragment.fragment === "full" || fragment.fragment === "start") {
        drawNotch(input.ctx, x1, y, notch);
      }
      input.ctx.beginPath();
      input.ctx.moveTo(x1, y);
      input.ctx.lineTo(x2, y);
      input.ctx.stroke();
      if (fragment.fragment === "full" || fragment.fragment === "end") {
        drawNotch(input.ctx, x2, y, notch);
      }
    } else if (style === "text") {
      // Text-only still marks change notches for clarity.
    }

    for (const beat of fragment.changeBeats) {
      const x = beatToX(
        beat,
        input.stave,
        input.measureBeats,
        input.formatWidth
      );
      drawNotch(input.ctx, x, y, notch * 0.85);
      if ((style === "text" || style === "mixed") && input.ctx.fillText) {
        input.ctx.fillText("*", x - 3, y - 2);
      }
    }

    input.ctx.closeGroup?.();
  }

  return diagnostics;
}
