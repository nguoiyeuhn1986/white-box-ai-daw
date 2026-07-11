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
import {
  computeSystemVerticalLayout,
  type PageViewGeometry,
} from "@/lib/engraving/pageViewLayout";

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
  geometry: PageViewGeometry;
}): {
  height: number;
  staffYs: number[];
  diagnostic: OrchestralRenderDiagnostic | null;
} {
  const connectorError = validateSystemConnectors(input.systemLayout);
  if (connectorError) {
    return {
      height: 0,
      staffYs: [],
      diagnostic: createOrchestralDiagnostic("INVALID_GROUP_CONNECTOR", connectorError),
    };
  }

  const vertical = computeSystemVerticalLayout(input.systemLayout.staves, input.yStart);
  const prepared: PreparedStaffStaves[] = [];
  const firstColumnByIndex = new Map<number, Stave>();
  const lastColumnByIndex = new Map<number, Stave>();
  const measureCount = input.plan.measureIndices.length;
  const measureWidths =
    input.geometry.measureWidths.length === measureCount
      ? input.geometry.measureWidths
      : Array.from(
          { length: measureCount },
          () => input.geometry.availableStaffWidth / Math.max(1, measureCount)
        );

  for (const staffLayout of input.systemLayout.staves) {
    const y = vertical.staffYs[staffLayout.systemStaffIndex] ?? input.yStart;
    drawStaffLabel(
      input.ctx,
      input.geometry.labelX,
      y,
      staffLayout.label,
      input.geometry.labelColumnWidth
    );

    const staves: Stave[] = [];
    let x = input.geometry.staffStartX;
    for (let col = 0; col < measureCount; col++) {
      const measureIndex = input.plan.measureIndices[col]!;
      const width = measureWidths[col] ?? input.geometry.measureWidth;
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
        width,
        staffLayout,
        effectiveEvents,
        systemStart: input.plan.isFirstSystemInScore && col === 0,
        lineStart: col === 0 && !input.plan.isFirstSystemInScore,
      });
      stave.setContext(input.ctx).draw();
      staves.push(stave);
      if (col === 0) {
        firstColumnByIndex.set(staffLayout.systemStaffIndex, stave);
      }
      if (col === measureCount - 1) {
        lastColumnByIndex.set(staffLayout.systemStaffIndex, stave);
      }
      x += width;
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
    for (let col = 0; col < entry.staves.length; col++) {
      const stave = entry.staves[col];
      if (!stave) continue;
      if (col === 0 && alignedX !== undefined) {
        stave.setNoteStartX(alignedX);
      }
    }
  }

  drawGroupConnectors(firstColumnByIndex, input.systemLayout.connectors, input.ctx);
  drawSystemBarlines(firstColumnByIndex, lastColumnByIndex, input.systemLayout.groupBarlineSpans, input.ctx);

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
          height: vertical.systemHeight,
          staffYs: vertical.staffYs,
          diagnostic,
        };
      }
    }
  }

  return {
    height: vertical.systemHeight,
    staffYs: vertical.staffYs,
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
