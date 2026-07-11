import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { ScoreGroup, StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { Renderer } from "vexflow";
import {
  createOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import {
  renderOrchestralSystem,
  type OrchestralSystemPlan,
} from "@/lib/engraving/vexflow/vexflowSystemRenderer";
import { resolveOrchestralTimeSignature } from "@/lib/engraving/vexflow/vexflowPageRenderer";
import {
  computePageViewGeometry,
  resolvePageMargins,
  type PageMargins,
} from "@/lib/engraving/pageViewLayout";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import {
  buildContinuousViewLayout,
  type ContinuousViewLayout,
} from "@/lib/engraving/continuousViewLayout";

export type ContinuousRenderMeta = {
  layout: ContinuousViewLayout;
  systemCount: number;
};

export function renderOrchestralContinuousScore(input: {
  systemPlans: EngravedSystemPlan[];
  model: OrchestralRenderModel;
  groups: ScoreGroup[];
  notesByStaff: Map<StaffId, Note[]>;
  container: HTMLDivElement;
  documentMeasures: MeasureDefinition[];
  pageMargins?: Partial<PageMargins>;
  viewportWidth?: number;
  title?: string;
  composer?: string;
  onMeta?: (meta: ContinuousRenderMeta) => void;
}): OrchestralRenderDiagnostic | null {
  if (input.model.staves.length === 0) {
    return createOrchestralDiagnostic(
      "INVALID_RENDER_MODEL",
      "No visible staves to render"
    );
  }

  if (input.model.pitchDisplay === "transposed") {
    return createOrchestralDiagnostic(
      "UNSUPPORTED_PITCH_DISPLAY",
      "Transposed pitch display is not supported in Phase 2C"
    );
  }

  try {
    const margins = resolvePageMargins(input.pageMargins);
    const includeTitle = Boolean(input.title || input.composer);
    const layout = buildContinuousViewLayout({
      systemPlans: input.systemPlans,
      viewportWidth: input.viewportWidth,
      pageMargins: margins,
      includeTitleBlock: includeTitle,
    });
    const timeSignature = resolveOrchestralTimeSignature(input.model);

    input.container.innerHTML = "";
    const renderer = new Renderer(input.container, Renderer.Backends.SVG);
    renderer.resize(layout.width, layout.contentHeight);
    const ctx = renderer.getContext();
    ctx.setFillStyle("#1a1a1a");
    ctx.setStrokeStyle("#1a1a1a");

    if (includeTitle) {
      let titleY = layout.topPadding;
      ctx.setFont("Times New Roman", 18, "bold");
      if (input.title) {
        ctx.fillText(input.title, margins.left, titleY + 18);
        titleY += 28;
      }
      if (input.composer) {
        ctx.setFont("Times New Roman", 12, "normal");
        ctx.fillText(input.composer, margins.left, titleY + 12);
      }
    }

    for (let i = 0; i < input.systemPlans.length; i++) {
      const engraved = input.systemPlans[i]!;
      const placement = layout.systems[i];
      if (!placement) continue;

      if (placement.isExplicitPageBreakBoundary && i > 0) {
        const prev = layout.systems[i - 1]!;
        const separatorY = prev.y + prev.height + layout.explicitPageBreakGap / 2;
        ctx.save();
        ctx.setStrokeStyle("#c8c2b6");
        ctx.setLineWidth(1);
        // Subtle non-printing page-break separator for Continuous View.
        const line = ctx as unknown as {
          beginPath?: () => void;
          moveTo?: (x: number, y: number) => void;
          lineTo?: (x: number, y: number) => void;
          stroke?: () => void;
        };
        if (line.beginPath && line.moveTo && line.lineTo && line.stroke) {
          line.beginPath();
          line.moveTo(margins.left, separatorY);
          line.lineTo(layout.width - margins.right, separatorY);
          line.stroke();
        }
        ctx.restore();
        ctx.setStrokeStyle("#1a1a1a");
      }

      const geometry = computePageViewGeometry({
        pageWidth: layout.width,
        pageHeight: layout.contentHeight,
        margins,
        measuresInSystem: engraved.measureIndices.length,
      });

      const plan: OrchestralSystemPlan = {
        systemIndex: engraved.systemIndex,
        measureIndices: engraved.measureIndices,
        isFirstSystemOnPage: i === 0,
        isFirstSystemInScore: engraved.isFirstSystemInScore,
      };

      const result = renderOrchestralSystem({
        plan,
        systemLayout: engraved.staffLayout,
        renderEvents: input.model.scoreEvents,
        documentMeasures: input.documentMeasures,
        notesByStaff: input.notesByStaff,
        timeSignature,
        ctx,
        yStart: placement.y,
        geometry,
      });

      if (result.diagnostic) {
        return result.diagnostic;
      }
    }

    input.onMeta?.({
      layout,
      systemCount: layout.systems.length,
    });

    return null;
  } catch (error) {
    return createOrchestralDiagnostic(
      "CONTINUOUS_RENDER_ERROR",
      error instanceof Error ? error.message : "Continuous View render failed",
      undefined,
      { category: "vexflow" }
    );
  }
}
