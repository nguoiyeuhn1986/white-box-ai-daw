import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { StaffId } from "@/types/orchestralScore";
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
import type { ContinuousSystemPlacement } from "@/lib/engraving/continuousViewLayout";

/**
 * Draw a single Continuous system into its own SVG host.
 * Slot is already absolutely positioned at placement.y — draw at yStart=0.
 * Phase 2E.2: replaces the giant all-score Continuous SVG.
 */
export function renderOrchestralContinuousSystem(input: {
  engraved: EngravedSystemPlan;
  placement: ContinuousSystemPlacement;
  model: OrchestralRenderModel;
  notesByStaff: Map<StaffId, Note[]>;
  documentMeasures: MeasureDefinition[];
  container: HTMLDivElement;
  layoutWidth: number;
  pageMargins?: Partial<PageMargins>;
  timeSignature?: string;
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
    const timeSignature =
      input.timeSignature ?? resolveOrchestralTimeSignature(input.model);
    const height = Math.max(1, Math.ceil(input.placement.height));

    input.container.innerHTML = "";
    const renderer = new Renderer(input.container, Renderer.Backends.SVG);
    renderer.resize(input.layoutWidth, height);
    const ctx = renderer.getContext();
    ctx.setFillStyle("#1a1a1a");
    ctx.setStrokeStyle("#1a1a1a");

    const geometry = computePageViewGeometry({
      pageWidth: input.layoutWidth,
      pageHeight: height,
      margins,
      measuresInSystem: input.engraved.measureIndices.length,
    });

    const plan: OrchestralSystemPlan = {
      systemIndex: input.engraved.systemIndex,
      measureIndices: input.engraved.measureIndices,
      isFirstSystemOnPage: input.engraved.isFirstSystemInScore,
      isFirstSystemInScore: input.engraved.isFirstSystemInScore,
    };

    const result = renderOrchestralSystem({
      plan,
      systemLayout: input.engraved.staffLayout,
      renderEvents: input.model.scoreEvents,
      documentMeasures: input.documentMeasures,
      notesByStaff: input.notesByStaff,
      timeSignature,
      ctx,
      yStart: 0,
      geometry,
    });

    if (result.diagnostic) {
      return result.diagnostic;
    }

    // If engraving taller than layout estimate, grow the SVG host.
    if (result.height > height + 1) {
      renderer.resize(input.layoutWidth, Math.ceil(result.height));
    }

    return null;
  } catch (error) {
    return createOrchestralDiagnostic(
      "CONTINUOUS_RENDER_ERROR",
      error instanceof Error
        ? error.message
        : "Continuous system slot render failed",
      [
        `systemId=${input.placement.systemId}`,
        `systemIndex=${input.placement.systemIndex}`,
      ],
      { category: "vexflow" }
    );
  }
}
