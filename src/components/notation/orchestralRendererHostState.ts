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
} from "@/lib/engraving/vexflow/vexflowDiagnostics";

export type OrchestralRendererHostState =
  | {
      mode: "orchestral";
      model: OrchestralRenderModel;
      document: OrchestralScoreDocument;
      notesByStaff: ReturnType<typeof resolveNotesForRender>;
      eligibility: Extract<RenderEligibility, { eligible: true }>;
    }
  | {
      mode: "legacy";
      eligibility: RenderEligibility;
      fallbackReason?: string;
      diagnostic?: OrchestralRenderDiagnostic;
    };

export function resolveOrchestralFeatureFlags(
  document?: OrchestralScoreDocument | null,
  runtimeOverrideEnabled = false
): { useOrchestralScoreRenderer: boolean } {
  return {
    useOrchestralScoreRenderer:
      runtimeOverrideEnabled ||
      ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer ||
      (document?.layoutSettings.useOrchestralScoreRenderer ?? false),
  };
}

function logFallback(
  eligibilityReason: string,
  message: string,
  details?: string[]
): OrchestralRenderDiagnostic {
  const diagnostic = createOrchestralDiagnostic(
    "FALLBACK_TO_LEGACY",
    message,
    details,
    { eligibilityReason }
  );
  logOrchestralDiagnostic(diagnostic);
  return diagnostic;
}

export function resolveOrchestralRendererHostState(
  project: OrchestralRenderProject,
  options: OrchestralRenderOptions = { mode: "fullScore", pitchDisplay: "concert" },
  runtimeOverrideEnabled = false
): OrchestralRendererHostState {
  const featureFlags = resolveOrchestralFeatureFlags(
    project.orchestralDocument,
    runtimeOverrideEnabled
  );
  const resolution = resolveScoreRendererMode(project, featureFlags, options);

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
      details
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
      details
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

  return {
    mode: "orchestral",
    model: built.model,
    document,
    notesByStaff,
    eligibility: built.eligibility,
  };
}

export type OrchestralRendererHostProject = OrchestralRenderProject & {
  tracks: Tracks;
  integrityFlags?: IntegrityFlags;
};
