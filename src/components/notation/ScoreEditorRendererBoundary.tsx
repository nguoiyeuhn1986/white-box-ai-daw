"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useMusicStore } from "@/store/useMusicStore";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { NotationScore } from "@/components/notation/NotationScore";
import { OrchestralScoreRendererHost } from "@/components/notation/OrchestralScoreRendererHost";
import { resolveScoreEditorRendererDecision } from "@/components/notation/scoreEditorRendererDecision";
import {
  isDevOrchestralRendererOverrideEnabled,
  projectForDevOrchestralRendererOverride,
} from "@/lib/engraving/devOrchestralRendererOverride";

type ScoreEditorRendererBoundaryProps = {
  focusScore?: boolean;
};

/**
 * Renderer selection boundary for the Score Editor canvas (Compose view).
 *
 * - Full Score + Concert Pitch + feature flag on + eligible document ->
 *   read-only OrchestralScoreRendererHost.
 * - Otherwise (Current Part, Transposed pitch, flag off, or ineligible
 *   document) -> unchanged legacy NotationScore.
 *
 * This boundary never mutates store state; it only decides which renderer
 * subtree mounts.
 */
export function ScoreEditorRendererBoundary({
  focusScore = false,
}: ScoreEditorRendererBoundaryProps) {
  const tracks = useMusicStore((s) => s.tracks);
  const orchestralDocument = useMusicStore((s) => s.orchestralDocument);
  const integrityFlags = useMusicStore((s) => s.integrityFlags);
  const { layoutMode, pitchMode } = useScoreEditorView();
  const searchParams = useSearchParams();
  const devOrchestralRendererOverride =
    isDevOrchestralRendererOverrideEnabled({
      search: `?${searchParams.toString()}`,
    });
  const runtimeProject = useMemo(
    () =>
      projectForDevOrchestralRendererOverride(
        {
          orchestralDocument,
          tracks,
          integrityFlags: integrityFlags ?? emptyIntegrityFlags(),
        },
        devOrchestralRendererOverride
      ),
    [
      devOrchestralRendererOverride,
      integrityFlags,
      orchestralDocument,
      tracks,
    ]
  );

  const decision = useMemo(
    () =>
      resolveScoreEditorRendererDecision({
        layoutMode,
        pitchMode,
        devOrchestralRendererOverride,
        project: runtimeProject,
      }),
    [
      layoutMode,
      pitchMode,
      devOrchestralRendererOverride,
      runtimeProject,
    ]
  );

  const legacy = <NotationScore focusScore={focusScore} />;

  if (decision.useOrchestral) {
    return (
      <OrchestralScoreRendererHost
        legacyFallback={legacy}
        context="scoreEditorFullScore"
        runtimeOverrideEnabled={devOrchestralRendererOverride}
        runtimeProjectOverride={runtimeProject}
      />
    );
  }

  if (devOrchestralRendererOverride && decision.diagnostic) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <span className="sr-only" role="status">
          Orchestral renderer override fallback: {decision.diagnostic.code} ·{" "}
          {decision.diagnostic.eligibilityReason ?? "UNKNOWN"}
        </span>
        {legacy}
      </div>
    );
  }

  return legacy;
}
