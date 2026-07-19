import { Stave } from "vexflow";
import type { ClefType } from "@/types/orchestralScore";
import type { EngravingStaffLayout } from "@/lib/engraving/engravingLayoutTypes";
import {
  applyEffectiveScoreEventsToStave,
  type EffectiveScoreEvents,
  type ResolvedSystemStartAttributes,
  type SystemStartAttributeOptions,
} from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";
import { ORCHESTRAL_BRACE_GUTTER } from "@/lib/engraving/pageViewLayout";
import {
  STAFF_LABEL_FONT_SIZE,
  labelTextBaselineY,
  type StaffLabelAnchor,
} from "@/lib/engraving/staffLabelAnchor";

export type StaffRenderResult = {
  stave: Stave;
  staffLayout: EngravingStaffLayout;
};

export function createOrchestralStave(input: {
  x: number;
  y: number;
  width: number;
  staffLayout: EngravingStaffLayout;
  effectiveEvents: EffectiveScoreEvents;
  systemStart: boolean;
  lineStart: boolean;
  fallbackKeySignature?: string;
  fallbackTimeSignature?: string;
  clefChanged?: boolean;
  keyChanged?: boolean;
  timeChanged?: boolean;
  pitchDisplayMode?: "concert" | "written" | "transposed";
}): { stave: Stave; attributes: ResolvedSystemStartAttributes } {
  const stave = new Stave(input.x, input.y, input.width);
  const options: SystemStartAttributeOptions = {
    systemStart: input.systemStart,
    lineStart: input.lineStart,
    defaultClef: input.staffLayout.clef,
    fallbackKeySignature: input.fallbackKeySignature,
    fallbackTimeSignature: input.fallbackTimeSignature,
    pitchDisplayMode: input.pitchDisplayMode ?? "concert",
    staffClef: input.staffLayout.clef,
    staffRole: input.staffLayout.role,
    staffFamily: input.staffLayout.family,
    instrumentId: input.staffLayout.instrumentId,
    transposition: input.staffLayout.transposition,
    clefChanged: input.clefChanged,
    keyChanged: input.keyChanged,
    timeChanged: input.timeChanged,
  };
  const attributes = applyEffectiveScoreEventsToStave(
    stave,
    input.effectiveEvents,
    options
  );
  return { stave, attributes };
}

/**
 * Draw instrument label inside the dedicated label column.
 * `anchor` supplies the geometric staff/pair center; text baseline is derived from it.
 */
export function drawStaffLabel(
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>,
  x: number,
  label: string,
  anchor: StaffLabelAnchor,
  labelColumnWidth = 150
): void {
  if (!label || !anchor.drawLabel) return;
  const maxWidth = Math.max(24, labelColumnWidth - ORCHESTRAL_BRACE_GUTTER - 4);
  ctx.save();
  ctx.setFont("Times New Roman", STAFF_LABEL_FONT_SIZE, "normal");
  ctx.setFillStyle("#1a1a1a");
  const textY = labelTextBaselineY(anchor.centerY, STAFF_LABEL_FONT_SIZE);
  const text = truncateLabelToWidth(ctx, label, maxWidth);
  // Hard clip to label column so long names never overlap clefs/braces.
  const clip = ctx as unknown as {
    beginPath?: () => void;
    rect?: (x: number, y: number, w: number, h: number) => void;
    clip?: () => void;
  };
  if (typeof clip.beginPath === "function" && typeof clip.rect === "function" && typeof clip.clip === "function") {
    clip.beginPath();
    clip.rect(x, anchor.clipTop, maxWidth, anchor.clipHeight);
    clip.clip();
  }
  ctx.fillText(text, x, textY);
  ctx.restore();
}

function truncateLabelToWidth(
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>,
  label: string,
  maxWidth: number
): string {
  if (label.length <= 3) return label;
  // Canvas measureText may be unavailable on some SVG contexts; fall back to char budget.
  try {
    const measure = (ctx as unknown as { measureText?: (t: string) => { width: number } })
      .measureText;
    if (typeof measure === "function") {
      if (measure.call(ctx, label).width <= maxWidth) return label;
      let truncated = label;
      while (truncated.length > 1 && measure.call(ctx, `${truncated}…`).width > maxWidth) {
        truncated = truncated.slice(0, -1);
      }
      return `${truncated}…`;
    }
  } catch {
    // ignore
  }
  const approxCharWidth = 6.5;
  const maxChars = Math.max(3, Math.floor(maxWidth / approxCharWidth));
  if (label.length <= maxChars) return label;
  return `${label.slice(0, Math.max(1, maxChars - 1))}…`;
}

/** @deprecated Prefer computeSystemVerticalLayout staffYs. */
export function staffYPosition(
  systemStaffIndex: number,
  staffSpacing: number,
  yStart: number
): number {
  return yStart + systemStaffIndex * staffSpacing;
}

export function clefForStaffLayout(clef: ClefType): ClefType {
  return clef;
}
