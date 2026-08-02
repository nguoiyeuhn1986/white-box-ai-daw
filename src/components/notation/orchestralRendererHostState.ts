import type { Tracks } from "@/types/music";
import type { IntegrityFlags } from "@/types/legacyTimelineMigration";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import {
  buildOrchestralRenderModel,
  resolveScoreRendererMode,
  type OrchestralRenderModel,
  type OrchestralRenderOptions,
  type OrchestralRenderProject,
  type RenderEligibility,
} from "@/lib/engraving/orchestralRenderModel";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
  type OrchestralRendererContext,
  type OrchestralRendererDecisionSource,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";

export type OrchestralRendererHostState =
  | {
      mode: "orchestral";
      model: OrchestralRenderModel;
      document: OrchestralScoreDocument;
      notesByStaff: ReturnType<typeof resolveNotesForRender>;
      canonicalNoteCount: number;
      eligibility: Extract<RenderEligibility, { eligible: true }>;
    }
  | {
      mode: "legacy";
      eligibility: RenderEligibility;
      fallbackReason?: string;
      diagnostic?: OrchestralRenderDiagnostic;
    };

export function resolveOrchestralFeatureFlags(
  _document?: OrchestralScoreDocument | null,
  runtimeOverrideEnabled = false
): { useOrchestralScoreRenderer: boolean } {
  return {
    // Phase 16.1: production capability is runtime-global. Persisted layout
    // flags remain data for compatibility, never a renderer activation gate.
    useOrchestralScoreRenderer:
      runtimeOverrideEnabled || ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer,
  };
}

function logFallback(
  eligibilityReason: string,
  message: string,
  details: string[] | undefined,
  metadata: {
    decisionSource: OrchestralRendererDecisionSource;
    layoutMode: "fullScore" | "currentPart";
    pitchMode: "concert" | "written" | "transposed";
    rendererMode: "orchestral" | "legacy";
    eligibilityResult: string;
    rendererContext: OrchestralRendererContext;
    failedGate:
      | "FLAG_DISABLED"
      | "INELIGIBLE_RENDER_MODEL"
      | "ORCHESTRAL_RENDERER_NOT_ACTIVE_IN_SCORE_EDITOR";
    requestedSurface: "fullScore" | "currentPart";
    scoreIdentity?: string;
  }
): OrchestralRenderDiagnostic {
  const diagnostic = createOrchestralDiagnostic(
    "FALLBACK_TO_LEGACY",
    message,
    details,
    {
      eligibilityReason,
      ...metadata,
      finalRenderer: "legacy",
      fallbackReason: eligibilityReason,
    }
  );
  logOrchestralDiagnostic(diagnostic);
  return diagnostic;
}

export function resolveOrchestralRendererHostState(
  project: OrchestralRenderProject,
  options: OrchestralRenderOptions = { mode: "fullScore", pitchDisplay: "concert" },
  runtimeOverrideEnabled = false,
  rendererContext: OrchestralRendererContext = "scoreViewer"
): OrchestralRendererHostState {
  const featureFlags = resolveOrchestralFeatureFlags(
    project.orchestralDocument,
    runtimeOverrideEnabled
  );
  const resolution = resolveScoreRendererMode(project, featureFlags, options);
  const decisionSource: OrchestralRendererDecisionSource =
    runtimeOverrideEnabled
      ? "devOverride"
      : "globalCapability";
  const layoutMode =
    options.mode === "currentPart" ? "currentPart" : "fullScore";
  const pitchMode = options.pitchDisplay ?? "concert";

  if (resolution.mode !== "orchestral" || !resolution.eligibility.eligible) {
    const reason = !resolution.eligibility.eligible
      ? resolution.eligibility.reason
      : "FEATURE_FLAG_DISABLED";
    const details = !resolution.eligibility.eligible
      ? resolution.eligibility.details
      : undefined;
    const diagnostic = logFallback(
      reason,
      `Falling back to legacy renderer (${reason})`,
      details,
      {
        decisionSource,
        layoutMode,
        pitchMode,
        rendererMode: resolution.mode,
        eligibilityResult: resolution.eligibility.eligible
          ? "eligible"
          : resolution.eligibility.reason,
        rendererContext,
        requestedSurface: layoutMode,
        scoreIdentity: project.orchestralDocument?.id,
        failedGate:
          reason === "FEATURE_FLAG_DISABLED"
            ? "FLAG_DISABLED"
            : "INELIGIBLE_RENDER_MODEL",
      }
    );
    return {
      mode: "legacy",
      eligibility: resolution.eligibility,
      fallbackReason: reason,
      diagnostic,
    };
  }

  const built = buildOrchestralRenderModel(project, featureFlags, options);
  if (!built.ok) {
    const reason = !built.eligibility.eligible
      ? built.eligibility.reason
      : "INVALID_DOCUMENT";
    const details = !built.eligibility.eligible ? built.eligibility.details : undefined;
    const diagnostic = logFallback(
      reason,
      "Falling back to legacy renderer (render model build failed)",
      details,
      {
        decisionSource,
        layoutMode,
        pitchMode,
        rendererMode: "legacy",
        eligibilityResult: reason,
        rendererContext,
        requestedSurface: layoutMode,
        scoreIdentity: project.orchestralDocument?.id,
        failedGate: "INELIGIBLE_RENDER_MODEL",
      }
    );
    return {
      mode: "legacy",
      eligibility: built.eligibility,
      fallbackReason: reason,
      diagnostic,
    };
  }

  const document = project.orchestralDocument!;
  const notesByStaff = resolveNotesForRender(
    { orchestralDocument: document, tracks: project.tracks },
    built.model.staves
  );
  const canonicalNoteCount =
    project.tracks.strings.length +
    project.tracks.woodwinds.length +
    project.tracks.brass.length +
    project.tracks.percussion.length;

  return {
    mode: "orchestral",
    model: built.model,
    document,
    notesByStaff,
    canonicalNoteCount,
    eligibility: built.eligibility,
  };
}

export type OrchestralRendererHostProject = OrchestralRenderProject & {
  tracks: Tracks;
  integrityFlags?: IntegrityFlags;
};
