/**
 * Phase 2F.5C — Dynamic mark rendering helpers (VexFlow TextDynamics).
 * Aligns to musical staff/time position. Never persists coordinates.
 * Default placement is below the staff; explicit above/below overrides.
 */

import { TextDynamics, TickContext, type Stave } from "vexflow";
import {
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { Rational } from "@/types/scorePosition";
import {
  emptyExpressiveMarkState,
  type DynamicKind,
  type DynamicMark,
  type ExpressiveMarkDiagnostic,
  type ExpressiveMarkState,
  type MarkPlacement,
} from "@/types/expressiveMarks";

export type PreparedDynamicMark = {
  id: string;
  kind: DynamicKind;
  placement: MarkPlacement;
  instrumentId: string;
  staffId: string;
  measureId: string;
  measureIndex: number | null;
  position: Rational;
  beatInMeasure: number;
};

export type DynamicSide = "above" | "below";

/** Default engraving: below the staff. */
export function resolveDynamicSide(placement: MarkPlacement): DynamicSide {
  if (placement === "above") return "above";
  // auto and below → below
  return "below";
}

/** VexFlow staff line index — below staff (~10), above (~-1). */
export function dynamicStaveLine(side: DynamicSide): number {
  return side === "above" ? -1 : 10;
}

export function rationalToBeatInMeasure(position: Rational): number {
  const n = normalizeRational(position);
  if (n.denominator === 0) return 0;
  return (n.numerator / n.denominator) * 4;
}

export function prepareDynamicsFromState(
  state: ExpressiveMarkState | null | undefined,
  options?: {
    measureOrderById?: ReadonlyMap<string, number>;
    staffIds?: ReadonlySet<string>;
    measureIds?: ReadonlySet<string>;
    measureIndices?: ReadonlySet<number>;
  }
): {
  prepared: PreparedDynamicMark[];
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const prepared: PreparedDynamicMark[] = [];
  if (!state) return { prepared, diagnostics };

  for (const mark of Object.values(state.dynamics)) {
    const measureId = String(mark.anchor.measureId);
    const staffId = String(mark.anchor.staffId);
    const measureIndex =
      options?.measureOrderById?.get(measureId) ??
      parseMeasureOrderFallback(measureId);

    if (options?.staffIds && !options.staffIds.has(staffId)) continue;
    if (options?.measureIds && !options.measureIds.has(measureId)) continue;
    if (
      options?.measureIndices &&
      measureIndex != null &&
      !options.measureIndices.has(measureIndex)
    ) {
      continue;
    }

    if (
      !Number.isFinite(mark.anchor.position.numerator) ||
      !Number.isFinite(mark.anchor.position.denominator) ||
      mark.anchor.position.denominator === 0
    ) {
      diagnostics.push({
        code: "DYNAMIC_RENDER_ANCHOR_UNAVAILABLE",
        markId: String(mark.id),
        message: `Dynamic ${String(mark.id)} has an unusable anchor position`,
      });
      continue;
    }

    prepared.push({
      id: String(mark.id),
      kind: mark.kind,
      placement: mark.placement,
      instrumentId: String(mark.anchor.instrumentId),
      staffId,
      measureId,
      measureIndex,
      position: normalizeRational(mark.anchor.position),
      beatInMeasure: rationalToBeatInMeasure(mark.anchor.position),
    });
  }

  prepared.sort((a, b) => {
    const mi = (a.measureIndex ?? 0) - (b.measureIndex ?? 0);
    if (mi !== 0) return mi;
    if (a.beatInMeasure !== b.beatInMeasure) {
      return a.beatInMeasure - b.beatInMeasure;
    }
    return a.id.localeCompare(b.id);
  });

  return { prepared, diagnostics };
}

function parseMeasureOrderFallback(measureId: string): number | null {
  const match = /(?:^|[^0-9])m(\d+)$/i.exec(measureId);
  if (match) return Number(match[1]);
  const trailing = /(\d+)$/.exec(measureId);
  if (trailing) return Number(trailing[1]);
  return null;
}

export function dynamicsForMeasureStaff(
  prepared: readonly PreparedDynamicMark[],
  measureIndex: number,
  staffId: string
): PreparedDynamicMark[] {
  return prepared.filter(
    (mark) =>
      mark.measureIndex === measureIndex && String(mark.staffId) === staffId
  );
}

export function createTextDynamicsForMark(
  mark: PreparedDynamicMark
): TextDynamics {
  const side = resolveDynamicSide(mark.placement);
  const text = new TextDynamics({
    text: mark.kind,
    duration: "q",
  });
  text.setLine(dynamicStaveLine(side));
  return text;
}

/**
 * Draw prepared dynamics on a formatted stave using musical beat → x mapping.
 * Does not alter note tickables or persist coordinates.
 */
export function drawDynamicsOnStave(input: {
  dynamics: readonly PreparedDynamicMark[];
  stave: Stave;
  ctx: Parameters<TextDynamics["setContext"]>[0];
  measureBeats: number;
  formatWidth: number;
}): ExpressiveMarkDiagnostic[] {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const noteStart = input.stave.getNoteStartX();
  const width = Math.max(1, input.formatWidth);
  const sideAtBeat = new Map<string, DynamicSide>();

  for (const mark of input.dynamics) {
    const side = resolveDynamicSide(mark.placement);
    const beatKey = mark.beatInMeasure.toFixed(6);
    const prior = sideAtBeat.get(beatKey);
    if (prior && prior !== side) {
      diagnostics.push({
        code: "DYNAMIC_PLACEMENT_CONFLICT",
        markId: mark.id,
        message: `Conflicting dynamic placements at beat ${mark.beatInMeasure}`,
      });
    }
    sideAtBeat.set(beatKey, side);

    const clampedBeat = Math.max(
      0,
      Math.min(input.measureBeats, mark.beatInMeasure)
    );
    const ratio =
      input.measureBeats > 0 ? clampedBeat / input.measureBeats : 0;
    const x = noteStart + ratio * width;

    try {
      const text = createTextDynamicsForMark(mark);
      text.setStave(input.stave);
      text.setContext(input.ctx);
      const tickContext = new TickContext();
      tickContext.addTickable(text);
      tickContext.preFormat().setX(x);
      text.setTickContext(tickContext);
      text.preFormat();
      text.draw();
    } catch (error) {
      diagnostics.push({
        code: "DYNAMIC_RENDER_ANCHOR_UNAVAILABLE",
        markId: mark.id,
        message:
          error instanceof Error
            ? error.message
            : `Failed to draw dynamic ${mark.id}`,
      });
    }
  }

  return diagnostics;
}

export function attachmentToPrepared(
  mark: DynamicMark,
  measureIndex: number | null
): PreparedDynamicMark {
  return {
    id: String(mark.id),
    kind: mark.kind,
    placement: mark.placement,
    instrumentId: String(mark.anchor.instrumentId),
    staffId: String(mark.anchor.staffId),
    measureId: String(mark.anchor.measureId),
    measureIndex,
    position: normalizeRational(mark.anchor.position),
    beatInMeasure: rationalToBeatInMeasure(mark.anchor.position),
  };
}

export function emptyPreparedDynamics(): PreparedDynamicMark[] {
  return [];
}

export function dynamicsStateOrEmpty(
  state: ExpressiveMarkState | null | undefined
): ExpressiveMarkState {
  return state ?? emptyExpressiveMarkState();
}
