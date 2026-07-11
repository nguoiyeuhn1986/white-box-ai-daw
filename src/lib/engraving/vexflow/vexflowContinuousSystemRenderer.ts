import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { OrchestralRenderDiagnostic } from "@/lib/engraving/vexflow/vexflowDiagnostics";
import type { PageMargins } from "@/lib/engraving/pageViewLayout";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { ContinuousSystemPlacement } from "@/lib/engraving/continuousViewLayout";
import { applyOrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import { renderOrchestralSystemArtifact } from "@/lib/engraving/vexflow/vexflowSystemArtifactRenderer";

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
  const artifact = renderOrchestralSystemArtifact(input);
  applyOrchestralSystemArtifact(input.container, artifact);
  return artifact.diagnostics;
}
