import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { ScoreGroup, StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import {
  createOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import {
  buildContinuousViewLayout,
  type ContinuousViewLayout,
} from "@/lib/engraving/continuousViewLayout";
import type { PageMargins } from "@/lib/engraving/pageViewLayout";
import { renderOrchestralContinuousSystem } from "@/lib/engraving/vexflow/vexflowContinuousSystemRenderer";

export type ContinuousRenderMeta = {
  layout: ContinuousViewLayout;
  systemCount: number;
};

export { renderOrchestralContinuousSystem } from "@/lib/engraving/vexflow/vexflowContinuousSystemRenderer";

/**
 * @deprecated Phase 2E.2 — Continuous View uses VirtualizedContinuousScoreSurface
 * with per-system SVGs. Kept for smoke/fixture helpers that still paint offline.
 * Prefer renderOrchestralContinuousSystem + virtual window.
 */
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
  void input.groups;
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
    const includeTitle = Boolean(input.title || input.composer);
    const layout = buildContinuousViewLayout({
      systemPlans: input.systemPlans,
      viewportWidth: input.viewportWidth,
      pageMargins: input.pageMargins,
      includeTitleBlock: includeTitle,
    });

    // Compatibility path: stack per-system SVGs in one host (not used by live UI).
    input.container.innerHTML = "";
    input.container.style.position = "relative";
    input.container.style.width = `${layout.width}px`;
    input.container.style.height = `${layout.contentHeight}px`;

    for (let i = 0; i < input.systemPlans.length; i++) {
      const engraved = input.systemPlans[i]!;
      const placement = layout.systems[i];
      if (!placement) continue;
      const slot = document.createElement("div");
      slot.style.position = "absolute";
      slot.style.left = "0";
      slot.style.top = `${placement.y}px`;
      slot.style.width = `${layout.width}px`;
      slot.style.height = `${placement.height}px`;
      input.container.appendChild(slot);
      const diagnostic = renderOrchestralContinuousSystem({
        engraved,
        placement,
        model: input.model,
        notesByStaff: input.notesByStaff,
        documentMeasures: input.documentMeasures,
        container: slot,
        layoutWidth: layout.width,
        pageMargins: input.pageMargins,
      });
      if (diagnostic) return diagnostic;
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
