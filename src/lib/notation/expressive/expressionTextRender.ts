/**
 * Phase 2F.5E — Expression / technique text rendering helpers.
 * Aligns to musical staff/time position. Never persists coordinates.
 * Defaults: expression below+italic; technique above+roman.
 */

import type { Stave } from "vexflow";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { Rational } from "@/types/scorePosition";
import {
  EXPRESSION_TEXT_MAX_LENGTH,
  defaultExpressionTextPlacement,
  defaultExpressionTextStyle,
  emptyExpressiveMarkState,
  type ExpressionTextCategory,
  type ExpressionTextMark,
  type ExpressionTextStyle,
  type ExpressiveMarkDiagnostic,
  type ExpressiveMarkState,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";

export type PreparedExpressionText = {
  id: string;
  category: ExpressionTextCategory;
  text: string;
  placement: MarkPlacement;
  textStyle: ExpressionTextStyle;
  instrumentId: string;
  staffId: string;
  measureId: string;
  measureIndex: number | null;
  position: Rational;
  beatInMeasure: number;
};

export type ExpressionTextSide = "above" | "below";

/**
 * Resolve engraving side: explicit above/below wins;
 * auto follows category defaults (expression below, technique above).
 */
export function resolveExpressionTextSide(
  placement: MarkPlacement,
  category: ExpressionTextCategory
): ExpressionTextSide {
  if (placement === "above") return "above";
  if (placement === "below") return "below";
  return defaultExpressionTextPlacement(category) === "above"
    ? "above"
    : "below";
}

export function resolveExpressionTextRenderStyle(
  textStyle: ExpressionTextStyle,
  category: ExpressionTextCategory
): ExpressionTextStyle {
  if (textStyle === "italic" || textStyle === "roman" || textStyle === "bold") {
    return textStyle;
  }
  return defaultExpressionTextStyle(category);
}

function parseMeasureOrderFallback(measureId: string): number | null {
  const match = /(?:^|[^0-9])m(\d+)$/i.exec(measureId);
  if (match) return Number(match[1]);
  const trailing = /(\d+)$/.exec(measureId);
  if (trailing) return Number(trailing[1]);
  return null;
}

export function prepareExpressionTextsFromState(
  state: ExpressiveMarkState | null | undefined,
  options?: {
    measureOrderById?: ReadonlyMap<string, number>;
    staffIds?: ReadonlySet<string>;
    measureIds?: ReadonlySet<string>;
    measureIndices?: ReadonlySet<number>;
  }
): {
  prepared: PreparedExpressionText[];
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const prepared: PreparedExpressionText[] = [];
  if (!state) return { prepared, diagnostics };

  for (const mark of Object.values(state.expressionTexts)) {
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
        code: "EXPRESSION_TEXT_RENDER_UNAVAILABLE",
        markId: String(mark.id),
        message: `Expression text ${String(mark.id)} has an unusable anchor`,
      });
      continue;
    }

    const text = mark.text.trim();
    if (!text) {
      diagnostics.push({
        code: "EXPRESSION_TEXT_EMPTY",
        markId: String(mark.id),
        message: `Expression text ${String(mark.id)} is empty`,
      });
      continue;
    }

    // Fail safely: never hand unbounded strings to the layout painter.
    const safeText =
      text.length > EXPRESSION_TEXT_MAX_LENGTH
        ? text.slice(0, EXPRESSION_TEXT_MAX_LENGTH)
        : text;
    if (text.length > EXPRESSION_TEXT_MAX_LENGTH) {
      diagnostics.push({
        code: "EXPRESSION_TEXT_TOO_LONG",
        markId: String(mark.id),
        message: `Expression text ${String(mark.id)} truncated for safe layout`,
      });
    }

    prepared.push({
      id: String(mark.id),
      category: mark.category,
      text: safeText,
      placement: mark.placement,
      textStyle: mark.textStyle,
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

export function expressionTextsForMeasureStaff(
  prepared: readonly PreparedExpressionText[],
  measureIndex: number,
  staffId: string
): PreparedExpressionText[] {
  return prepared.filter(
    (mark) =>
      mark.measureIndex === measureIndex && String(mark.staffId) === staffId
  );
}

export function expressionTextYOnStave(
  stave: Stave,
  side: ExpressionTextSide,
  /** Nudge away from dynamics / hairpins on the same side. */
  occupied = false
): number {
  const spacing = stave.getSpacingBetweenLines?.() ?? 10;
  if (side === "above") {
    return stave.getYForLine(-1.5) - (occupied ? spacing * 0.9 : spacing * 0.15);
  }
  return stave.getYForLine(11) + (occupied ? spacing * 1.1 : spacing * 0.45);
}

function fontForStyle(style: ExpressionTextStyle): {
  family: string;
  size: number;
  weight: string;
  style: string;
} {
  if (style === "bold") {
    return { family: "Times New Roman", size: 11, weight: "bold", style: "normal" };
  }
  if (style === "italic") {
    return {
      family: "Times New Roman",
      size: 11,
      weight: "normal",
      style: "italic",
    };
  }
  return { family: "Times New Roman", size: 11, weight: "normal", style: "normal" };
}

/**
 * Draw prepared expression texts on a formatted stave.
 * Uses fillText — never stores DOM/SVG bounds.
 */
export function drawExpressionTextsOnStave(input: {
  texts: readonly PreparedExpressionText[];
  stave: Stave;
  ctx: {
    setFont?: (
      family: string,
      size?: number,
      weight?: string,
      style?: string
    ) => void;
    fillText: (text: string, x: number, y: number) => void;
    openGroup?: (name?: string, id?: string) => void;
    closeGroup?: () => void;
    save?: () => void;
    restore?: () => void;
  };
  measureBeats: number;
  formatWidth: number;
  /** Beat keys already occupied on a side (dynamics / hairpins). */
  occupiedBeatsBySide?: Partial<
    Record<ExpressionTextSide, ReadonlySet<string>>
  >;
}): ExpressiveMarkDiagnostic[] {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const noteStart = input.stave.getNoteStartX();
  const width = Math.max(1, input.formatWidth);

  for (const mark of input.texts) {
    const side = resolveExpressionTextSide(mark.placement, mark.category);
    const style = resolveExpressionTextRenderStyle(
      mark.textStyle,
      mark.category
    );
    const occupied = Boolean(
      input.occupiedBeatsBySide?.[side]?.has(mark.beatInMeasure.toFixed(6))
    );
    const clampedBeat = Math.max(
      0,
      Math.min(input.measureBeats, mark.beatInMeasure)
    );
    const ratio =
      input.measureBeats > 0 ? clampedBeat / input.measureBeats : 0;
    const x = noteStart + ratio * width;
    const y = expressionTextYOnStave(input.stave, side, occupied);
    const font = fontForStyle(style);

    try {
      input.ctx.openGroup?.("expressionText", mark.id);
      input.ctx.save?.();
      input.ctx.setFont?.(font.family, font.size, font.weight, font.style);
      // Soft clip: if measure width is tiny, still draw but truncate display chars.
      const maxChars = Math.max(
        4,
        Math.min(mark.text.length, Math.floor(width / 6))
      );
      const drawText =
        mark.text.length > maxChars
          ? `${mark.text.slice(0, Math.max(1, maxChars - 1))}…`
          : mark.text;
      if (drawText.length < mark.text.length) {
        diagnostics.push({
          code: "EXPRESSION_TEXT_TOO_LONG",
          markId: mark.id,
          message: `Expression text ${mark.id} clipped to fit measure width`,
        });
      }
      input.ctx.fillText(drawText, x, y);
      input.ctx.restore?.();
      input.ctx.closeGroup?.();
    } catch (error) {
      diagnostics.push({
        code: "EXPRESSION_TEXT_RENDER_UNAVAILABLE",
        markId: mark.id,
        message:
          error instanceof Error
            ? error.message
            : `Failed to draw expression text ${mark.id}`,
      });
    }
  }

  return diagnostics;
}

export function attachmentToPreparedExpressionText(
  mark: ExpressionTextMark,
  measureIndex: number | null
): PreparedExpressionText {
  return {
    id: String(mark.id),
    category: mark.category,
    text: mark.text,
    placement: mark.placement,
    textStyle: mark.textStyle,
    instrumentId: String(mark.anchor.instrumentId),
    staffId: String(mark.anchor.staffId),
    measureId: String(mark.anchor.measureId),
    measureIndex,
    position: normalizeRational(mark.anchor.position),
    beatInMeasure: rationalToBeatInMeasure(mark.anchor.position),
  };
}

export function emptyPreparedExpressionTexts(): PreparedExpressionText[] {
  return [];
}

export function expressionTextsStateOrEmpty(
  state: ExpressiveMarkState | null | undefined
): ExpressiveMarkState {
  return state ?? emptyExpressiveMarkState();
}
