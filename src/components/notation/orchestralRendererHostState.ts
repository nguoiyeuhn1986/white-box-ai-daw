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
import { logOrchestralDiagnostic } from "@/lib/engraving/vexflow/vexflowDiagnostics";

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
    };

export function resolveOrchestralFeatureFlags(
  document?: OrchestralScoreDocument | null
): { useOrchestralScoreRenderer: boolean } {
  return {
    useOrchestralScoreRenderer:
      ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer ||
      (document?.layoutSettings.useOrchestralScoreRenderer ?? false),
  };
}

export function resolveOrchestralRendererHostState(
  project: OrchestralRenderProject,
  options: OrchestralRenderOptions = { mode: "fullScore", pitchDisplay: "concert" }
): OrchestralRendererHostState {
  const featureFlags = resolveOrchestralFeatureFlags(project.orchestralDocument);
  const resolution = resolveScoreRendererMode(project, featureFlags, options);

  if (resolution.mode !== "orchestral" || !resolution.eligibility.eligible) {
    const reason = !resolution.eligibility.eligible
      ? resolution.eligibility.reason
      : "FEATURE_FLAG_DISABLED";
    logOrchestralDiagnostic({
      code: "FALLBACK_TO_LEGACY",
      message: `Falling back to legacy renderer (${reason})`,
    });
    return {
      mode: "legacy",
      eligibility: resolution.eligibility,
      fallbackReason: reason,
    };
  }

  const built = buildOrchestralRenderModel(project, featureFlags, options);
  if (!built.ok) {
    logOrchestralDiagnostic({
      code: "FALLBACK_TO_LEGACY",
      message: "Falling back to legacy renderer (render model build failed)",
      details: !built.eligibility.eligible ? [built.eligibility.reason] : undefined,
    });
    return {
      mode: "legacy",
      eligibility: built.eligibility,
      fallbackReason: !built.eligibility.eligible ? built.eligibility.reason : undefined,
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
