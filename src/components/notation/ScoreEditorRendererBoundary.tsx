"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useMusicStore } from "@/store/useMusicStore";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { NotationScore } from "@/components/notation/NotationScore";
import { OrchestralScoreRendererHost } from "@/components/notation/OrchestralScoreRendererHost";
import {
  resolveScoreEditorRendererDecision,
  type ScoreEditorRendererDecisionMetadata,
} from "@/components/notation/scoreEditorRendererDecision";
import {
  DEV_ORCHESTRAL_RENDERER_QUERY_PARAM,
  isDevOrchestralRendererOverrideEnabled,
  projectForDevOrchestralRendererOverride,
  resolveDevOrchestralFixtureId,
} from "@/lib/engraving/devOrchestralRendererOverride";
import { refreshDerivedOrchestralScoreEvents } from "@/lib/orchestralScore/sync/refreshDerivedOrchestralScoreEvents";

type ScoreEditorRendererBoundaryProps = {
  focusScore?: boolean;
};

function DevRendererBadge({
  active,
  metadata,
}: {
  active: boolean;
  metadata: ScoreEditorRendererDecisionMetadata;
}) {
  return (
    <div
      className={`pointer-events-none absolute bottom-2 right-2 z-20 max-w-[min(280px,calc(100%-1rem))] rounded border px-2 py-1 font-mono text-[9px] shadow ${
        active
          ? "border-emerald-500/70 bg-emerald-950/90 text-emerald-200"
          : "border-amber-500/70 bg-amber-950/90 text-amber-200"
      }`}
      data-renderer-qa-badge={active ? "active" : "fallback"}
    >
      <div className="font-bold">
        {active ? "ORCHESTRAL RENDERER ACTIVE" : "LEGACY FALLBACK"}
      </div>
      <div>
        {active
          ? "Full Score · Concert · Read-only"
          : `reason: ${metadata.fallbackReason ?? metadata.failedGate ?? "UNKNOWN"}`}
      </div>
    </div>
  );
}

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
  const scoreEvents = useMusicStore((s) => s.scoreEvents);
  const { layoutMode, pitchMode, setLayoutMode } = useScoreEditorView();
  const searchParams = useSearchParams();
  const search = `?${searchParams.toString()}`;
  const devOverrideRequested =
    searchParams.get(DEV_ORCHESTRAL_RENDERER_QUERY_PARAM) === "1";
  const devOrchestralRendererOverride =
    isDevOrchestralRendererOverrideEnabled({
      search,
    });
  const fixtureId = resolveDevOrchestralFixtureId({ search });

  // Live Full Score: always rematerialize document score events from canonical
  // legacy scoreEvents so the canvas cannot drift from the Key/Tempo/Meter UI.
  const liveSyncedDocument = useMemo(() => {
    if (fixtureId) return orchestralDocument;
    return refreshDerivedOrchestralScoreEvents({
      orchestralDocument,
      scoreEvents,
    }).orchestralDocument;
  }, [fixtureId, orchestralDocument, scoreEvents]);

  const runtimeProject = useMemo(
    () =>
      projectForDevOrchestralRendererOverride(
        {
          orchestralDocument: liveSyncedDocument,
          tracks,
          integrityFlags: integrityFlags ?? emptyIntegrityFlags(),
        },
        devOrchestralRendererOverride,
        fixtureId
      ),
    [
      devOrchestralRendererOverride,
      integrityFlags,
      liveSyncedDocument,
      tracks,
      fixtureId,
    ]
  );

  const decision = useMemo(
    () =>
      resolveScoreEditorRendererDecision({
        layoutMode,
        pitchMode,
        devOrchestralRendererOverride,
        devOverrideRequested,
        project: runtimeProject,
      }),
    [
      layoutMode,
      pitchMode,
      devOrchestralRendererOverride,
      devOverrideRequested,
      runtimeProject,
    ]
  );

  const legacy = <NotationScore focusScore={focusScore} />;

  if (decision.useOrchestral) {
    return (
      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        data-score-editor-renderer-decision="orchestral"
      >
        <OrchestralScoreRendererHost
          legacyFallback={legacy}
          context="scoreEditorFullScore"
          rendererContext="scoreEditor"
          runtimeOverrideEnabled={devOrchestralRendererOverride}
          runtimeProjectOverride={runtimeProject}
          showDevQaBadge={devOrchestralRendererOverride}
          fixtureOverrideActive={Boolean(fixtureId)}
          fixtureId={fixtureId}
          decisionMetadata={decision.metadata}
          onSwitchToCurrentPart={() => setLayoutMode("part")}
        />
      </div>
    );
  }

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      data-score-editor-renderer-decision="legacy"
      data-score-editor-fallback-reason={
        decision.metadata.fallbackReason ?? decision.metadata.failedGate
      }
    >
      {devOrchestralRendererOverride && (
        <>
          <DevRendererBadge active={false} metadata={decision.metadata} />
        <span className="sr-only" role="status">
          Orchestral renderer override fallback: {decision.diagnostic.code} ·{" "}
            {decision.metadata.fallbackReason ?? "UNKNOWN"}
        </span>
        </>
      )}
      {legacy}
    </div>
  );
}
