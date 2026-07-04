import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { StaffId } from "@/types/orchestralScore";
import type { RenderScoreEvent } from "@/lib/engraving/orchestralRenderModel";
import type { SystemStaffLayout } from "@/lib/engraving/engravingLayoutTypes";
import { buildSystemStaffLayout } from "@/lib/engraving/systemStaffLayout";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import { Stave } from "vexflow";
import {
  createOrchestralStave,
  drawStaffLabel,
  staffYPosition,
} from "@/lib/engraving/vexflow/vexflowStaffRenderer";
import {
  drawMeasureNotesOnStave,
  formatWidthForStave,
} from "@/lib/engraving/vexflow/vexflowMeasureRenderer";
import {
  drawGroupConnectors,
  drawSystemBarlines,
  validateSystemConnectors,
} from "@/lib/engraving/vexflow/vexflowConnectorRenderer";
import {
  measureOrderIndex,
  resolveEffectiveScoreEventsForMeasure,
} from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";
import {
  createOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import { SCORE_PADDING_LEFT, STAVE_WIDTH } from "@/lib/notationUtils";

export type OrchestralSystemPlan = {
  systemIndex: number;
  measureIndices: number[];
  isFirstSystemOnPage: boolean;
  isFirstSystemInScore: boolean;
};

type PreparedStaffStaves = {
  staffLayout: SystemStaffLayout["staves"][number];
  staves: Stave[];
};

export function renderOrchestralSystem(input: {
  plan: OrchestralSystemPlan;
  systemLayout: SystemStaffLayout;
  renderEvents: RenderScoreEvent[];
  documentMeasures: MeasureDefinition[];
  notesByStaff: Map<StaffId, Note[]>;
  timeSignature: string;
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>;
  yStart: number;
  staffSpacing: number;
  labelX: number;
}): { height: number; diagnostic: OrchestralRenderDiagnostic | null } {
  const connectorError = validateSystemConnectors(input.systemLayout);
  if (connectorError) {
    return {
      height: 0,
      diagnostic: createOrchestralDiagnostic("INVALID_GROUP_CONNECTOR", connectorError),
    };
  }

  const prepared: PreparedStaffStaves[] = [];
  const stavesByIndex = new Map<number, Stave>();

  for (const staffLayout of input.systemLayout.staves) {
    const y = staffYPosition(
      staffLayout.systemStaffIndex,
      input.staffSpacing,
      input.yStart
    );
    drawStaffLabel(input.ctx, input.labelX, y, staffLayout.label);

    const staves: Stave[] = [];
    for (let col = 0; col < input.plan.measureIndices.length; col++) {
      const measureIndex = input.plan.measureIndices[col]!;
      const x = SCORE_PADDING_LEFT + col * STAVE_WIDTH;
      const measureOrder = measureOrderIndex(input.documentMeasures, measureIndex);
      const effectiveEvents = resolveEffectiveScoreEventsForMeasure(
        input.renderEvents,
        measureOrder,
        input.documentMeasures,
        staffLayout.staffId
      );

      const stave = createOrchestralStave({
        x,
        y,
        width: STAVE_WIDTH,
        staffLayout,
        effectiveEvents,
        systemStart: input.plan.isFirstSystemInScore && col === 0,
        lineStart: col === 0 && !input.plan.isFirstSystemInScore,
      });
      stave.setContext(input.ctx).draw();
      staves.push(stave);
      stavesByIndex.set(staffLayout.systemStaffIndex, stave);
    }
    prepared.push({ staffLayout, staves });
  }

  const firstColumnStaves = prepared.map((entry) => entry.staves[0]).filter(Boolean) as Stave[];
  if (firstColumnStaves.length > 1) {
    Stave.formatBegModifiers(firstColumnStaves);
  }
  const alignedX =
    firstColumnStaves.length > 0
      ? Math.max(...firstColumnStaves.map((stave) => stave.getNoteStartX()))
      : undefined;

  for (const entry of prepared) {
    for (const stave of entry.staves) {
      if (alignedX !== undefined) {
        stave.setNoteStartX(alignedX);
      }
    }
  }

  drawGroupConnectors(stavesByIndex, input.systemLayout.connectors, input.ctx);
  drawSystemBarlines(stavesByIndex, input.systemLayout.groupBarlineSpans, input.ctx, {
    rightBar: true,
  });

  for (const entry of prepared) {
    for (let col = 0; col < input.plan.measureIndices.length; col++) {
      const measureIndex = input.plan.measureIndices[col]!;
      const stave = entry.staves[col];
      if (!stave) continue;
      const notes = input.notesByStaff.get(entry.staffLayout.staffId) ?? [];
      const diagnostic = drawMeasureNotesOnStave({
        notes,
        measureIndex,
        timeSignature: input.timeSignature,
        clef: entry.staffLayout.clef,
        stave,
        ctx: input.ctx,
        formatWidth: formatWidthForStave(stave),
      });
      if (diagnostic) {
        return {
          height: input.systemLayout.staves.length * input.staffSpacing,
          diagnostic,
        };
      }
    }
  }

  return {
    height: Math.max(1, input.systemLayout.staves.length) * input.staffSpacing + 24,
    diagnostic: null,
  };
}

export function buildSystemLayoutForPlan(
  systemIndex: number,
  renderStaves: RenderStaff[],
  groups: Parameters<typeof buildSystemStaffLayout>[0]["groups"]
): SystemStaffLayout {
  return buildSystemStaffLayout({
    systemIndex,
    renderStaves,
    groups,
  });
}
