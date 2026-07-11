import type { ScoreLayoutMode, ScorePitchMode } from "@/lib/scoreEditorViewStore";
import type { OrchestralRenderProject } from "@/lib/engraving/orchestralRenderModel";
import { resolveScoreRendererMode } from "@/lib/engraving/orchestralRenderModel";
import { resolveOrchestralFeatureFlags } from "@/components/notation/orchestralRendererHostState";
import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
  type OrchestralRendererDecisionSource,
  type OrchestralRendererFailedGate,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";

/** Canonical Score Editor scope, decoupled from the "full"/"part" UI toggle labels. */
export type ScoreEditorScope = "fullScore" | "currentPart";

export function scoreScopeFromLayoutMode(layoutMode: ScoreLayoutMode): ScoreEditorScope {
  return layoutMode === "full" ? "fullScore" : "currentPart";
}

export type ScoreEditorRendererDecisionMetadata = {
  decisionSource: OrchestralRendererDecisionSource;
  layoutMode: ScoreEditorScope;
  pitchMode: ScorePitchMode;
  rendererMode: "orchestral" | "legacy";
  eligibilityResult: string;
  finalRenderer: "orchestral" | "legacy";
  fallbackReason?: string;
  failedGate?: OrchestralRendererFailedGate;
  rendererContext: "scoreEditor";
};

export type ScoreEditorRendererDecision =
  | {
      useOrchestral: true;
      scope: ScoreEditorScope;
      metadata: ScoreEditorRendererDecisionMetadata;
    }
  | {
      useOrchestral: false;
      scope: ScoreEditorScope;
      metadata: ScoreEditorRendererDecisionMetadata;
      diagnostic: OrchestralRenderDiagnostic;
    };

function diagnosticForDecision(
  code: OrchestralRenderDiagnostic["code"],
  message: string,
  metadata: ScoreEditorRendererDecisionMetadata,
  details?: string[]
): OrchestralRenderDiagnostic {
  const diagnostic = createOrchestralDiagnostic(code, message, details, {
    eligibilityReason: metadata.fallbackReason,
    decisionSource: metadata.decisionSource,
    layoutMode: metadata.layoutMode,
    pitchMode: metadata.pitchMode,
    rendererMode: metadata.rendererMode,
    eligibilityResult: metadata.eligibilityResult,
    finalRenderer: metadata.finalRenderer,
    fallbackReason: metadata.fallbackReason,
    rendererContext: metadata.rendererContext,
    failedGate: metadata.failedGate,
  });
  logOrchestralDiagnostic(diagnostic);
  return diagnostic;
}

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
  devOverrideRequested?: boolean;
}): ScoreEditorRendererDecision {
  const scope = scoreScopeFromLayoutMode(input.layoutMode);
  const devOverride = input.devOrchestralRendererOverride ?? false;
  const documentFlag =
    input.project.orchestralDocument?.layoutSettings
      .useOrchestralScoreRenderer ?? false;
  const decisionSource: OrchestralRendererDecisionSource = devOverride
    ? "devOverride"
    : documentFlag
      ? "documentFlag"
      : "disabled";

  // Current Part always keeps the legacy NotationScore/editor — expected, not a bug.
  if (scope !== "fullScore") {
    const metadata: ScoreEditorRendererDecisionMetadata = {
      decisionSource,
      layoutMode: scope,
      pitchMode: input.pitchMode,
      rendererMode: "legacy",
      eligibilityResult: "not-evaluated",
      finalRenderer: "legacy",
      fallbackReason: "NOT_FULL_SCORE",
      failedGate: "NOT_FULL_SCORE",
      rendererContext: "scoreEditor",
    };
    return {
      useOrchestral: false,
      scope,
      metadata,
      diagnostic: diagnosticForDecision(
        "FALLBACK_TO_LEGACY",
        "Score Editor Current Part uses the legacy notation renderer",
        metadata
      ),
    };
  }

  const featureFlags = resolveOrchestralFeatureFlags(
    input.project.orchestralDocument,
    devOverride
  );

  // Phase 2C supports Concert Pitch only. Transposed is a known, expected limitation.
  if (input.pitchMode === "transposed") {
    const metadata: ScoreEditorRendererDecisionMetadata = {
      decisionSource,
      layoutMode: scope,
      pitchMode: input.pitchMode,
      rendererMode: "legacy",
      eligibilityResult: "not-evaluated",
      finalRenderer: "legacy",
      fallbackReason: "UNSUPPORTED_PITCH_DISPLAY",
      failedGate: "UNSUPPORTED_PITCH_DISPLAY",
      rendererContext: "scoreEditor",
    };
    return {
      useOrchestral: false,
      scope,
      metadata,
      diagnostic: diagnosticForDecision(
        "UNSUPPORTED_PITCH_DISPLAY",
        "Score Editor Full Score is in Transposed pitch display; Phase 2C orchestral renderer supports Concert Pitch only",
        metadata
      ),
    };
  }

  const resolution = resolveScoreRendererMode(input.project, featureFlags, {
    mode: "fullScore",
    pitchDisplay: "concert",
  });

  if (resolution.mode === "orchestral" && resolution.eligibility.eligible) {
    return {
      useOrchestral: true,
      scope,
      metadata: {
        decisionSource,
        layoutMode: scope,
        pitchMode: input.pitchMode,
        rendererMode: resolution.mode,
        eligibilityResult: "eligible",
        finalRenderer: "orchestral",
        rendererContext: "scoreEditor",
      },
    };
  }

  const reason = !resolution.eligibility.eligible
    ? resolution.eligibility.reason
    : "FEATURE_FLAG_DISABLED";

  // Surface gates (Full Score + Concert + flag on) all look satisfied from the
  // UI's point of view, yet legacy is still active — this is the exact bug
  // signature Phase 2C.2 fixes, kept here as a regression canary.
  const surfaceGatesMet = featureFlags.useOrchestralScoreRenderer;

  const failedGate: OrchestralRendererFailedGate = surfaceGatesMet
    ? "INELIGIBLE_RENDER_MODEL"
    : input.devOverrideRequested
      ? "DEV_OVERRIDE_DISABLED"
      : "FLAG_DISABLED";
  const metadata: ScoreEditorRendererDecisionMetadata = {
    decisionSource,
    layoutMode: scope,
    pitchMode: input.pitchMode,
    rendererMode: resolution.mode,
    eligibilityResult: resolution.eligibility.eligible
      ? "eligible"
      : resolution.eligibility.reason,
    finalRenderer: "legacy",
    fallbackReason: reason,
    failedGate,
    rendererContext: "scoreEditor",
  };
  return {
    useOrchestral: false,
    scope,
    metadata,
    diagnostic: diagnosticForDecision(
      surfaceGatesMet
        ? "ORCHESTRAL_RENDERER_NOT_ACTIVE_IN_SCORE_EDITOR"
        : "FALLBACK_TO_LEGACY",
      surfaceGatesMet
        ? `Score Editor expected the orchestral renderer (Full Score + Concert + flag on) but the legacy renderer is still active (${reason})`
        : `Score Editor Full Score keeps the legacy renderer (${reason})`,
      metadata,
      !resolution.eligibility.eligible
        ? resolution.eligibility.details
        : undefined
    ),
  };
}
