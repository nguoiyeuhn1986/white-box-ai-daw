import { Stave } from "vexflow";
import type { ClefType } from "@/types/orchestralScore";
import type { EngravingStaffLayout } from "@/lib/engraving/engravingLayoutTypes";
import {
  applyEffectiveScoreEventsToStave,
  type EffectiveScoreEvents,
} from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";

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
}): Stave {
  const stave = new Stave(input.x, input.y, input.width);
  applyEffectiveScoreEventsToStave(stave, input.effectiveEvents, {
    systemStart: input.systemStart,
    lineStart: input.lineStart,
    defaultClef: input.staffLayout.clef,
  });
  return stave;
}

export function drawStaffLabel(
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>,
  x: number,
  y: number,
  label: string
): void {
  if (!label) return;
  ctx.save();
  ctx.setFont("Arial", 11, "normal");
  ctx.setFillStyle("#1a1a1a");
  ctx.fillText(label, x, y + 12);
  ctx.restore();
}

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
