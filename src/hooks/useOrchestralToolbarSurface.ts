"use client";

import { useEffect, useMemo, useState } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import {
  DEV_ORCHESTRAL_RENDERER_QUERY_PARAM,
  isDevOrchestralRendererOverrideEnabled,
  projectForDevOrchestralRendererOverride,
  resolveDevOrchestralFixtureId,
} from "@/lib/engraving/devOrchestralRendererOverride";
import { resolveScoreEditorRendererDecision } from "@/components/notation/scoreEditorRendererDecision";
import {
  resolveOrchestralToolbarCommandPolicy,
  type OrchestralRenderSource,
  type OrchestralToolbarCommandPolicyResult,
} from "@/lib/engraving/orchestralToolbarCommandPolicy";
import {
  resolveToolbarEffectiveScoreState,
  type EffectiveScoreLevelState,
} from "@/lib/engraving/orchestralEffectiveScoreState";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import { refreshDerivedOrchestralScoreEvents } from "@/lib/orchestralScore/sync/refreshDerivedOrchestralScoreEvents";

export type OrchestralToolbarSurface = OrchestralToolbarCommandPolicyResult & {
  orchestralFullScoreActive: boolean;
  fixtureId?: string;
  effectiveScore: EffectiveScoreLevelState;
  /** Store/global key (may diverge under fixture — prefer effectiveScore.key). */
  storeKey: string;
};

/**
 * Read location.search without useSearchParams so the Score Editor header/toolbar
 * do not suspend the Compose tree (Next.js App Router).
 */
function useLocationSearch(): string {
  const [search, setSearch] = useState(() =>
    typeof window !== "undefined" ? window.location.search : ""
  );
  useEffect(() => {
    const sync = () => setSearch(window.location.search);
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  return search;
}

/**
 * Shared surface state for NotationToolbar / ScoreEventActions / header.
 * Mirrors ScoreEditorRendererBoundary decision without mutating anything.
 */
export function useOrchestralToolbarSurface(): OrchestralToolbarSurface {
  const tracks = useMusicStore((s) => s.tracks);
  const orchestralDocument = useMusicStore((s) => s.orchestralDocument);
  const integrityFlags = useMusicStore((s) => s.integrityFlags);
  const scoreEvents = useMusicStore((s) => s.scoreEvents);
  const storeKey = useMusicStore((s) => s.globalSettings.key);
  const { layoutMode, pitchMode } = useScoreEditorView();
  const search = useLocationSearch();

  const params = useMemo(() => new URLSearchParams(search.replace(/^\?/, "")), [search]);
  const devOverrideRequested =
    params.get(DEV_ORCHESTRAL_RENDERER_QUERY_PARAM) === "1";
  const devOrchestralRendererOverride = isDevOrchestralRendererOverrideEnabled({
    search: search.startsWith("?") ? search : `?${search}`,
  });
  const fixtureId = resolveDevOrchestralFixtureId({
    search: search.startsWith("?") ? search : `?${search}`,
  });

  const runtimeProject = useMemo(() => {
    const liveSyncedDocument = fixtureId
      ? orchestralDocument
      : refreshDerivedOrchestralScoreEvents({
          orchestralDocument,
          scoreEvents,
        }).orchestralDocument;
    return projectForDevOrchestralRendererOverride(
      {
        orchestralDocument: liveSyncedDocument,
        tracks,
        integrityFlags: integrityFlags ?? emptyIntegrityFlags(),
      },
      devOrchestralRendererOverride,
      fixtureId
    );
  }, [
    orchestralDocument,
    tracks,
    integrityFlags,
    scoreEvents,
    devOrchestralRendererOverride,
    fixtureId,
  ]);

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

  const orchestralFullScoreActive = decision.useOrchestral;
  const renderSource: OrchestralRenderSource = !orchestralFullScoreActive
    ? "legacy"
    : fixtureId
      ? "fixture-override"
      : "live-score";

  const policyResult = useMemo(
    () =>
      resolveOrchestralToolbarCommandPolicy({
        orchestralFullScoreActive,
        renderSource,
      }),
    [orchestralFullScoreActive, renderSource]
  );

  const effectiveScore = useMemo(
    () =>
      resolveToolbarEffectiveScoreState({
        renderSource,
        liveScoreEvents: scoreEvents,
        renderDocument: runtimeProject.orchestralDocument,
      }),
    [renderSource, scoreEvents, runtimeProject.orchestralDocument]
  );

  return {
    ...policyResult,
    orchestralFullScoreActive,
    fixtureId,
    effectiveScore,
    storeKey,
  };
}
