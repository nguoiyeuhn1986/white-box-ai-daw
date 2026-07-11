import type { ScoreScrollMode } from "@/lib/scoreEditorViewStore";
import type { OrchestralRenderDiagnostic } from "@/lib/engraving/vexflow/vexflowDiagnostics";
import { createOrchestralDiagnostic } from "@/lib/engraving/vexflow/vexflowDiagnostics";

/** Canonical Page / Continuous mode for orchestral Full Score (alias of ScoreScrollMode). */
export type OrchestralScoreViewMode = ScoreScrollMode;

export type OrchestralViewState = {
  requestedMode: OrchestralScoreViewMode;
  resolvedMode: OrchestralScoreViewMode;
  renderer: "orchestral" | "legacy";
  readOnly: true;
  diagnostic?: OrchestralRenderDiagnostic;
};

export function resolveOrchestralViewState(input: {
  requestedViewMode: OrchestralScoreViewMode;
  useOrchestral: boolean;
  pitchMode: "concert" | "transposed";
  layoutMode: "fullScore" | "currentPart";
  continuousFailed?: boolean;
}): OrchestralViewState {
  const requested = input.requestedViewMode;

  if (input.layoutMode === "currentPart" || !input.useOrchestral) {
    return {
      requestedMode: requested,
      resolvedMode: requested,
      renderer: "legacy",
      readOnly: true,
    };
  }

  if (input.pitchMode === "transposed") {
    return {
      requestedMode: requested,
      resolvedMode: requested,
      renderer: "legacy",
      readOnly: true,
      diagnostic: createOrchestralDiagnostic(
        "UNSUPPORTED_PITCH_DISPLAY",
        "Transposed pitch display is not supported for orchestral renderer",
        undefined,
        {
          category: "data",
          layoutMode: "fullScore",
          pitchMode: "transposed",
          rendererMode: "legacy",
          finalRenderer: "legacy",
          fallbackReason: "UNSUPPORTED_PITCH_DISPLAY",
          failedGate: "UNSUPPORTED_PITCH_DISPLAY",
        }
      ),
    };
  }

  if (input.continuousFailed && requested === "continuous") {
    return {
      requestedMode: "continuous",
      resolvedMode: "page",
      renderer: "orchestral",
      readOnly: true,
      diagnostic: createOrchestralDiagnostic(
        "CONTINUOUS_LAYOUT_FAILED",
        "Continuous View failed; falling back to Page View",
        ["requestedViewMode=continuous", "resolvedViewMode=page"],
        {
          category: "layout",
          layoutMode: "fullScore",
          pitchMode: "concert",
          rendererMode: "orchestral",
          finalRenderer: "orchestral",
          fallbackReason: "CONTINUOUS_LAYOUT_FAILED",
        }
      ),
    };
  }

  return {
    requestedMode: requested,
    resolvedMode: requested,
    renderer: "orchestral",
    readOnly: true,
  };
}

export type PageNavigationState = {
  pageIndex: number;
  pageCount: number;
  canGoPrevious: boolean;
  canGoNext: boolean;
};

export function derivePageNavigationState(
  pageIndex: number,
  pageCount: number
): PageNavigationState {
  const count = Math.max(1, pageCount);
  const safe = Math.min(count - 1, Math.max(0, pageIndex));
  return {
    pageIndex: safe,
    pageCount: count,
    canGoPrevious: safe > 0,
    canGoNext: safe < count - 1,
  };
}

export function clampPageIndex(pageIndex: number, pageCount: number): number {
  const count = Math.max(1, pageCount);
  if (!Number.isFinite(pageIndex)) return 0;
  return Math.min(count - 1, Math.max(0, Math.floor(pageIndex)));
}

export function clampSystemIndex(systemIndex: number, systemCount: number): number {
  const count = Math.max(1, systemCount);
  if (!Number.isFinite(systemIndex)) return 0;
  return Math.min(count - 1, Math.max(0, Math.floor(systemIndex)));
}

export function clampMeasureIndex(measureIndex: number, measureCount: number): number {
  const count = Math.max(1, measureCount);
  if (!Number.isFinite(measureIndex)) return 0;
  return Math.min(count - 1, Math.max(0, Math.floor(measureIndex)));
}
