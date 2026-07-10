import type { ScoreLayoutMode, ScorePitchMode } from "@/lib/scoreEditorViewStore";
import type { OrchestralRenderProject } from "@/lib/engraving/orchestralRenderModel";
import { resolveScoreRendererMode } from "@/lib/engraving/orchestralRenderModel";
import { resolveOrchestralFeatureFlags } from "@/components/notation/orchestralRendererHostState";
import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";

/** Canonical Score Editor scope, decoupled from the "full"/"part" UI toggle labels. */
export type ScoreEditorScope = "fullScore" | "currentPart";

export function scoreScopeFromLayoutMode(layoutMode: ScoreLayoutMode): ScoreEditorScope {
  return layoutMode === "full" ? "fullScore" : "currentPart";
}

export type ScoreEditorRendererDecision =
  | { useOrchestral: true; scope: ScoreEditorScope }
  | { useOrchestral: false; scope: ScoreEditorScope; diagnostic?: OrchestralRenderDiagnostic };

/**
 * Renderer selection boundary for the Score Editor canvas.
 *
 * Pure and read-only: never mutates the store, tracks, routing, scoreEvents,
 * the orchestral document, or the feature flag. Only decides which renderer
 * subtree (legacy NotationScore vs. OrchestralScoreRendererHost) should mount,
 * and optionally emits a structured dev diagnostic explaining why the
 * orchestral renderer was not used.
 */
export function resolveScoreEditorRendererDecision(input: {
  layoutMode: ScoreLayoutMode;
  pitchMode: ScorePitchMode;
  project: OrchestralRenderProject;
  devOrchestralRendererOverride?: boolean;
}): ScoreEditorRendererDecision {
  const scope = scoreScopeFromLayoutMode(input.layoutMode);

  // Current Part always keeps the legacy NotationScore/editor — expected, not a bug.
  if (scope !== "fullScore") {
    return { useOrchestral: false, scope };
  }

  const featureFlags = resolveOrchestralFeatureFlags(
    input.project.orchestralDocument,
    input.devOrchestralRendererOverride ?? false
  );

  // Phase 2C supports Concert Pitch only. Transposed is a known, expected limitation.
  if (input.pitchMode === "transposed") {
    const diagnostic = createOrchestralDiagnostic(
      "UNSUPPORTED_PITCH_DISPLAY",
      "Score Editor Full Score is in Transposed pitch display; Phase 2C orchestral renderer supports Concert Pitch only",
      undefined,
      { eligibilityReason: "UNSUPPORTED_PITCH_DISPLAY", category: "data" }
    );
    logOrchestralDiagnostic(diagnostic);
    return { useOrchestral: false, scope, diagnostic };
  }

  const resolution = resolveScoreRendererMode(input.project, featureFlags, {
    mode: "fullScore",
    pitchDisplay: "concert",
  });

  if (resolution.mode === "orchestral" && resolution.eligibility.eligible) {
    return { useOrchestral: true, scope };
  }

  const reason = !resolution.eligibility.eligible
    ? resolution.eligibility.reason
    : "FEATURE_FLAG_DISABLED";

  // Surface gates (Full Score + Concert + flag on) all look satisfied from the
  // UI's point of view, yet legacy is still active — this is the exact bug
  // signature Phase 2C.2 fixes, kept here as a regression canary.
  const surfaceGatesMet = featureFlags.useOrchestralScoreRenderer;

  const diagnostic = createOrchestralDiagnostic(
    surfaceGatesMet
      ? "ORCHESTRAL_RENDERER_NOT_ACTIVE_IN_SCORE_EDITOR"
      : "FALLBACK_TO_LEGACY",
    surfaceGatesMet
      ? `Score Editor expected the orchestral renderer (Full Score + Concert + flag on) but the legacy renderer is still active (${reason})`
      : `Score Editor Full Score keeps the legacy renderer (${reason})`,
    !resolution.eligibility.eligible ? resolution.eligibility.details : undefined,
    { eligibilityReason: reason }
  );
  logOrchestralDiagnostic(diagnostic);
  return { useOrchestral: false, scope, diagnostic };
}
