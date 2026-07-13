import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { ContinuousSystemPlacement } from "@/lib/engraving/continuousViewLayout";
import {
  computePageViewGeometry,
  resolvePageMargins,
  type PageMargins,
} from "@/lib/engraving/pageViewLayout";
import { Renderer } from "vexflow";
import {
  createOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import { resolveOrchestralTimeSignature } from "@/lib/engraving/vexflow/vexflowPageRenderer";
import {
  renderOrchestralSystem,
  type OrchestralSystemPlan,
} from "@/lib/engraving/vexflow/vexflowSystemRenderer";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";

export type RenderOrchestralSystemArtifactInput = {
  engraved: EngravedSystemPlan;
  placement: ContinuousSystemPlacement;
  model: OrchestralRenderModel;
  notesByStaff: Map<StaffId, Note[]>;
  documentMeasures: MeasureDefinition[];
  layoutWidth: number;
  pageMargins?: Partial<PageMargins>;
  timeSignature?: string;
  /** When set, overrides engraved.isFirstSystemInScore for page-column modifiers. */
  isFirstSystemOnPage?: boolean;
  /** Canonical articulations for Full Score display. */
  expressiveMarks?: import("@/types/expressiveMarks").ExpressiveMarkState | null;
  /** Canonical performance marks (pedals) for Full Score display. */
  performanceMarks?: import("@/types/performanceMarks").PerformanceMarkState | null;
};

function emptyArtifact(
  input: RenderOrchestralSystemArtifactInput,
  diagnostics: OrchestralRenderDiagnostic
): OrchestralSystemArtifact {
  return {
    systemId: input.placement.systemId,
    width: input.layoutWidth,
    height: Math.max(1, Math.ceil(input.placement.height)),
    svgMarkup: "",
    noteCount: 0,
    diagnostics,
  };
}

function countSystemNotes(input: RenderOrchestralSystemArtifactInput): number {
  const systemMeasures = new Set(input.engraved.measureIndices);
  const visibleStaffIds = new Set(input.model.staves.map((staff) => staff.staffId));
  const [numerator] = (input.timeSignature ?? resolveOrchestralTimeSignature(input.model))
    .split("/")
    .map(Number);
  const beatsPerMeasure = Number.isFinite(numerator) && numerator > 0 ? numerator : 4;

  let noteCount = 0;
  for (const [staffId, notes] of input.notesByStaff) {
    if (!visibleStaffIds.has(staffId)) continue;
    for (const note of notes) {
      const measureIndex = Math.floor(note.time / beatsPerMeasure);
      if (systemMeasures.has(measureIndex)) noteCount += 1;
    }
  }
  return noteCount;
}

/**
 * Engraves one system in an isolated, detached DOM host and returns only
 * serializable SVG markup plus metadata. It never retains the render host.
 */
export function renderOrchestralSystemArtifact(
  input: RenderOrchestralSystemArtifactInput
): OrchestralSystemArtifact {
  if (input.model.staves.length === 0) {
    return emptyArtifact(
      input,
      createOrchestralDiagnostic(
        "INVALID_RENDER_MODEL",
        "No visible staves to render"
      )
    );
  }

  if (input.model.pitchDisplay === "transposed") {
    return emptyArtifact(
      input,
      createOrchestralDiagnostic(
        "UNSUPPORTED_PITCH_DISPLAY",
        "Transposed pitch display is not supported in Phase 2C"
      )
    );
  }

  let temp: HTMLDivElement | null = null;
  try {
    const height = Math.max(1, Math.ceil(input.placement.height));
    const margins = resolvePageMargins(input.pageMargins);
    const timeSignature =
      input.timeSignature ?? resolveOrchestralTimeSignature(input.model);

    temp = document.createElement("div");
    const renderer = new Renderer(temp, Renderer.Backends.SVG);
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
      isFirstSystemOnPage:
        input.isFirstSystemOnPage ?? input.engraved.isFirstSystemInScore,
      isFirstSystemInScore: input.engraved.isFirstSystemInScore,
    };
    const measureOrderById = new Map<string, number>();
    for (const measure of input.documentMeasures) {
      measureOrderById.set(String(measure.id), measure.order);
    }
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
      expressiveMarks: input.expressiveMarks,
      performanceMarks: input.performanceMarks,
      measureOrderById,
    });

    const renderedHeight = Math.max(height, Math.ceil(result.height));
    if (renderedHeight > height) {
      renderer.resize(input.layoutWidth, renderedHeight);
    }
    const svgMarkup = temp.querySelector("svg")?.outerHTML ?? "";

    return {
      systemId: input.placement.systemId,
      width: input.layoutWidth,
      height: renderedHeight,
      svgMarkup,
      noteCount: countSystemNotes(input),
      diagnostics: result.diagnostic,
    };
  } catch (error) {
    return emptyArtifact(
      input,
      createOrchestralDiagnostic(
        "CONTINUOUS_RENDER_ERROR",
        error instanceof Error ? error.message : "Continuous system slot render failed",
        [
          `systemId=${input.placement.systemId}`,
          `systemIndex=${input.placement.systemIndex}`,
        ],
        { category: "vexflow" }
      )
    );
  } finally {
    if (temp) {
      temp.innerHTML = "";
      temp = null;
    }
  }
}
