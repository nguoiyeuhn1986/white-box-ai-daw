import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { EngravedPagePlan } from "@/lib/engraving/engravedSystemPlan";
import type { PageMargins } from "@/lib/engraving/pageViewLayout";
import type { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import type { RenderGenerationClock } from "@/lib/engraving/renderGenerationToken";
import type { RenderGenerationToken } from "@/lib/engraving/renderGenerationToken";
import { commitIfCurrentGeneration } from "@/lib/engraving/renderGenerationToken";
import {
  buildSystemRenderFingerprint,
} from "@/lib/engraving/systemRenderInvalidation";
import {
  buildPageViewSystemLayout,
  toArtifactPlacement,
} from "@/lib/engraving/pageSystemLayout";
import { renderOrchestralSystemArtifact } from "@/lib/engraving/vexflow/vexflowSystemArtifactRenderer";
import type { OrchestralRenderDiagnostic } from "@/lib/engraving/vexflow/vexflowDiagnostics";
import { resolveOrchestralTimeSignature } from "@/lib/engraving/vexflow/vexflowPageRenderer";

export type WarmPageSystemsInput = {
  page: EngravedPagePlan;
  model: OrchestralRenderModel;
  notesByStaff: Map<StaffId, Note[]>;
  documentMeasures: MeasureDefinition[];
  cache: SystemRenderCache;
  generation: RenderGenerationToken;
  clock: RenderGenerationClock;
  pageMargins?: Partial<PageMargins>;
  layoutWidth: number;
  title?: string;
  composer?: string;
  scoreEventsRevision?: string;
  timeSignature?: string;
  measureBeats?: number;
  expressiveMarks?: import("@/types/expressiveMarks").ExpressiveMarkState | null;
  performanceMarks?: import("@/types/performanceMarks").PerformanceMarkState | null;
};

export type WarmPageSystemsResult = {
  /** False when the generation went stale mid-prefetch. */
  completed: boolean;
  stale: boolean;
  warmedSystemIds: string[];
  diagnostic: OrchestralRenderDiagnostic | null;
};

function flattenNotes(notesByStaff: Map<StaffId, Note[]>): Note[] {
  const notes: Note[] = [];
  for (const list of notesByStaff.values()) notes.push(...list);
  return notes;
}

function measureBeatsFromTimeSignature(timeSignature: string | undefined): number {
  if (!timeSignature) return 4;
  const [numerator] = timeSignature.split("/").map(Number);
  return Number.isFinite(numerator) && numerator > 0 ? numerator : 4;
}

/**
 * Ensure every system on a page has a cached artifact.
 * Safe for prefetch: never touches the live DOM. Stale generations abort.
 */
export function warmPageSystemsIntoCache(
  input: WarmPageSystemsInput
): WarmPageSystemsResult {
  const warmedSystemIds: string[] = [];
  const timeSignature =
    input.timeSignature ?? resolveOrchestralTimeSignature(input.model);
  const measureBeats =
    input.measureBeats ?? measureBeatsFromTimeSignature(timeSignature);
  const notes = flattenNotes(input.notesByStaff);
  const layout = buildPageViewSystemLayout({
    page: input.page,
    pageMargins: input.pageMargins,
    pageWidth: input.layoutWidth,
    includeTitleBlock: Boolean(input.title || input.composer),
  });

  for (let i = 0; i < layout.systems.length; i++) {
    if (input.clock.isStale(input.generation)) {
      return {
        completed: false,
        stale: true,
        warmedSystemIds,
        diagnostic: null,
      };
    }

    const placement = layout.systems[i]!;
    const engraved = input.page.systems[i];
    if (!engraved) continue;

    const fingerprint = buildSystemRenderFingerprint({
      engraved,
      notes,
      measureBeats,
      scoreEvents: input.model.scoreEvents,
      scoreEventsRevision: input.scoreEventsRevision ?? input.model.revision,
      width: input.layoutWidth,
      pitchMode: input.model.pitchDisplay,
      pageMargins: input.pageMargins,
      documentMeasures: input.documentMeasures,
      engravingMeta: input.model.systemEngravingMeta,
    });

    if (input.cache.has(fingerprint.cacheKey)) {
      warmedSystemIds.push(placement.systemId);
      continue;
    }

    const produced = renderOrchestralSystemArtifact({
      engraved,
      placement: toArtifactPlacement(placement),
      model: input.model,
      notesByStaff: input.notesByStaff,
      documentMeasures: input.documentMeasures,
      layoutWidth: input.layoutWidth,
      pageMargins: input.pageMargins,
      timeSignature,
      isFirstSystemOnPage: placement.isFirstSystemOnPage,
      expressiveMarks: input.expressiveMarks,
      performanceMarks: input.performanceMarks,
    });

    const commit = commitIfCurrentGeneration(
      input.clock,
      input.generation,
      produced
    );
    if (!commit.ok) {
      return {
        completed: false,
        stale: true,
        warmedSystemIds,
        diagnostic: null,
      };
    }

    input.cache.set(fingerprint.cacheKey, commit.value);
    warmedSystemIds.push(placement.systemId);
    if (commit.value.diagnostics) {
      return {
        completed: true,
        stale: false,
        warmedSystemIds,
        diagnostic: commit.value.diagnostics,
      };
    }
  }

  return {
    completed: true,
    stale: false,
    warmedSystemIds,
    diagnostic: null,
  };
}
