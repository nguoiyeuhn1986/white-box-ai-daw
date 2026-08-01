"use client";

import { useMemo, useState, useCallback, type ReactNode } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import {
  resolveOrchestralRendererHostState,
  type OrchestralRendererHostState,
} from "@/components/notation/orchestralRendererHostState";
import { OrchestralScoreRenderer } from "@/components/notation/OrchestralScoreRenderer";
import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import type { OrchestralRenderProject } from "@/lib/engraving/orchestralRenderModel";
import type { ScoreEditorRendererDecisionMetadata } from "@/components/notation/scoreEditorRendererDecision";
import type { OrchestralRendererContext } from "@/lib/engraving/vexflow/vexflowDiagnostics";
import {
  formatPerformanceBadgeLines,
  type OrchestralPerfScenarioId,
  type OrchestralRenderPerformanceMetrics,
} from "@/lib/engraving/orchestralRenderPerformance";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { normalizePitchMode } from "@/lib/orchestralScore/transposition/pitchMode";
import { resolveOrchestralEditingCapability } from "@/lib/engraving/orchestralEditingCapability";
import { useSearchParams } from "next/navigation";
import {
  isDevOrchestralRendererOverrideEnabled,
  projectForDevOrchestralRendererOverride,
  resolveDevOrchestralFixtureId,
} from "@/lib/engraving/devOrchestralRendererOverride";

type OrchestralScoreRendererHostProps = {
  legacyFallback: ReactNode;
  /** Optional debug/diagnostic label identifying the mount site (e.g. "scoreEditorFullScore"). */
  context?: string;
  /** Runtime-only renderer gate; never persisted or written to project state. */
  runtimeOverrideEnabled?: boolean;
  /** Ephemeral render-only project view used by development visual QA. */
  runtimeProjectOverride?: OrchestralRenderProject;
  rendererContext?: OrchestralRendererContext;
  showDevQaBadge?: boolean;
  /** True when URL fixture replaces live score for QA rendering. */
  fixtureOverrideActive?: boolean;
  /** Active fixture id when fixture override is on (for perf scenario). */
  fixtureId?: string;
  decisionMetadata?: ScoreEditorRendererDecisionMetadata;
  onSwitchToCurrentPart?: () => void;
};

function RendererRecoverySurface({
  hostState,
  pitchDisplay,
  onSwitchToCurrentPart,
  scoreIdentity,
}: {
  hostState: Extract<OrchestralRendererHostState, { mode: "legacy" }>;
  pitchDisplay: "concert" | "written";
  onSwitchToCurrentPart?: () => void;
  scoreIdentity?: string;
}) {
  const diagnostic = hostState.diagnostic;
  const reason = hostState.fallbackReason ?? diagnostic?.fallbackReason ?? "UNKNOWN";
  const details = diagnostic?.details ?? (hostState.eligibility.eligible ? [] : hostState.eligibility.details);
  return (
    <section
      className="m-4 rounded border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
      role="alert"
      data-renderer-recovery="true"
      data-renderer-recovery-reason={reason}
    >
      <h2 className="font-semibold">Full Score is unavailable</h2>
      <p className="mt-1">The orchestral renderer could not use this score ({reason}).</p>
      {details.length > 0 ? (
        <ul className="mt-2 list-disc pl-5" data-renderer-recovery-details="true">
          {details.map((detail) => <li key={detail}>{detail}</li>)}
        </ul>
      ) : null}
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-2 text-xs">
        <dt>Requested surface</dt><dd>Full Score</dd>
        <dt>Pitch display</dt><dd>{pitchDisplay}</dd>
        <dt>Diagnostic source</dt><dd>{diagnostic?.decisionSource ?? "globalCapability"}</dd>
        {scoreIdentity ? <><dt>Score identity</dt><dd>{scoreIdentity}</dd></> : null}
      </dl>
      {onSwitchToCurrentPart ? (
        <button
          type="button"
          className="mt-3 rounded border border-amber-700 bg-white px-3 py-1 text-xs font-medium hover:bg-amber-100"
          onClick={onSwitchToCurrentPart}
          data-renderer-recovery-action="current-part"
        >
          Switch to Current Part
        </button>
      ) : null}
    </section>
  );
}

export function OrchestralScoreRendererHost({
  legacyFallback,
  context,
  runtimeOverrideEnabled = false,
  runtimeProjectOverride,
  rendererContext = "scoreViewer",
  showDevQaBadge = false,
  fixtureOverrideActive = false,
  fixtureId,
  decisionMetadata,
  onSwitchToCurrentPart,
}: OrchestralScoreRendererHostProps) {
  void legacyFallback;
  const searchParams = useSearchParams();
  const search = `?${searchParams.toString()}`;
  const queryOverride = isDevOrchestralRendererOverrideEnabled({ search });
  const effectiveOverride = runtimeOverrideEnabled || queryOverride;
  const effectiveFixtureId = fixtureId ?? resolveDevOrchestralFixtureId({ search });
  const tracks = useMusicStore((state) => state.tracks);
  const orchestralDocument = useMusicStore((state) => state.orchestralDocument);
  const integrityFlags = useMusicStore((state) => state.integrityFlags);
  const { pitchMode } = useScoreEditorView();
  const pitchDisplay = normalizePitchMode(
    decisionMetadata?.pitchMode ?? pitchMode
  );
  const editingCapability = resolveOrchestralEditingCapability({
    rendererActive: true,
    scoreEditMode: "select",
    noteInputEnabled: false,
    editEnabled: true,
  });
  const scoreEventsRevision = orchestralDocument?.scoreEventsRevision ?? null;
  const legacyResetKey = `${scoreEventsRevision ?? ""}|${String(runtimeProjectOverride)}|${effectiveOverride}|${effectiveFixtureId ?? ""}`;
  const [legacyRuntimeFallback, setLegacyRuntimeFallback] = useState({
    key: legacyResetKey,
    force: false,
  });
  const forceLegacy =
    legacyRuntimeFallback.key === legacyResetKey ? legacyRuntimeFallback.force : false;

  const [viewMeta, setViewMeta] = useState<{
    resolvedMode: "page" | "continuous";
    pageIndex: number;
    pageCount: number;
    systemIndex: number;
    systemCount: number;
    measureStart: number;
    measureEnd: number;
    zoom: number;
    zoomMode?: "percentage" | "fitWidth";
    scrollTop?: number;
    scrollHeight?: number;
    canScrollY?: boolean;
    canScrollX?: boolean;
  } | null>(null);

  const [perfMetrics, setPerfMetrics] =
    useState<OrchestralRenderPerformanceMetrics | null>(null);

  const performanceScenario: OrchestralPerfScenarioId =
    effectiveFixtureId === "performance-long" || effectiveFixtureId === "performance-dense"
      ? (effectiveFixtureId as OrchestralPerfScenarioId)
      : "unspecified";

  const hostState = useMemo<OrchestralRendererHostState>(() => {
    if (forceLegacy) {
      return {
        mode: "legacy",
        eligibility: { eligible: false, reason: "FEATURE_FLAG_DISABLED", details: [] },
        fallbackReason: "VEXFLOW_RENDER_ERROR",
        diagnostic: createOrchestralDiagnostic(
          "FALLBACK_TO_LEGACY",
          "Runtime VexFlow/render failure forced legacy fallback",
          undefined,
          {
            eligibilityReason: "VEXFLOW_FORMAT_ERROR",
            category: "vexflow",
            decisionSource: decisionMetadata?.decisionSource,
            layoutMode: decisionMetadata?.layoutMode,
            pitchMode: decisionMetadata?.pitchMode,
            rendererMode: "legacy",
            eligibilityResult: "runtime-render-error",
            finalRenderer: "legacy",
            fallbackReason: "VEXFLOW_RENDER_ERROR",
            rendererContext,
            failedGate: "VEXFLOW_RENDER_ERROR",
          }
        ),
      };
    }
    const baseProject = runtimeProjectOverride ?? {
        orchestralDocument,
        tracks,
        integrityFlags: integrityFlags ?? emptyIntegrityFlags(),
      };
    const project = runtimeProjectOverride
      ? runtimeProjectOverride
      : projectForDevOrchestralRendererOverride(
          baseProject,
          queryOverride,
          effectiveFixtureId as Parameters<typeof projectForDevOrchestralRendererOverride>[2]
        );
    return resolveOrchestralRendererHostState(
      project,
      { mode: "fullScore", pitchDisplay },
      effectiveOverride,
      rendererContext
    );
  }, [
    forceLegacy,
    integrityFlags,
    orchestralDocument,
    pitchDisplay,
    runtimeOverrideEnabled,
    effectiveOverride,
    effectiveFixtureId,
    queryOverride,
    runtimeProjectOverride,
    rendererContext,
    decisionMetadata,
    tracks,
  ]);

  const qaBadge = showDevQaBadge ? (
    <div
      className={`pointer-events-none absolute bottom-2 right-2 z-20 max-w-[min(280px,calc(100%-1rem))] rounded border px-2 py-1 font-mono text-[9px] shadow ${
        hostState.mode === "orchestral"
          ? "border-emerald-500/70 bg-emerald-950/90 text-emerald-200"
          : "border-amber-500/70 bg-amber-950/90 text-amber-200"
      }`}
      data-renderer-qa-badge={
        hostState.mode === "orchestral" ? "active" : "fallback"
      }
      data-render-source={
        fixtureOverrideActive || effectiveFixtureId ? "fixture-override" : "live-score"
      }
    >
      <div className="font-bold">
        {hostState.mode === "orchestral"
          ? "ORCHESTRAL RENDERER ACTIVE"
          : "LEGACY FALLBACK"}
      </div>
      {hostState.mode === "orchestral" ? (
        <div data-renderer-capability-label="Select">Capability: Select</div>
      ) : null}
      {fixtureOverrideActive || effectiveFixtureId ? (
        <div className="font-bold text-amber-200" data-fixture-override-badge="true">
          Fixture Override Active
        </div>
      ) : null}
      <div>
        {hostState.mode === "orchestral"
          ? `Full Score · Concert · ${
              viewMeta?.resolvedMode === "continuous" ? "Continuous" : "Page"
            } · ${Math.round((viewMeta?.zoom ?? 1) * 100)}%`
          : `reason: ${hostState.fallbackReason ?? hostState.diagnostic?.fallbackReason ?? "UNKNOWN"}`}
      </div>
      {hostState.mode === "orchestral" && viewMeta ? (
        <div>
          {viewMeta.resolvedMode === "page"
            ? `Page ${viewMeta.pageIndex + 1} / ${viewMeta.pageCount} · Read-only`
            : `System ${viewMeta.systemIndex + 1} · m${viewMeta.measureStart + 1}–${viewMeta.measureEnd + 1} · Read-only`}
        </div>
      ) : null}
      {hostState.mode === "orchestral" && viewMeta ? (
        <div>
          {viewMeta.resolvedMode === "page"
            ? `scroll ${Math.round(viewMeta.scrollTop ?? 0)}/${Math.round(viewMeta.scrollHeight ?? 0)}`
            : `Scroll Y ${Math.round(viewMeta.scrollTop ?? 0)} / ${Math.round(viewMeta.scrollHeight ?? 0)}`}
        </div>
      ) : null}
      {hostState.mode === "orchestral" && perfMetrics ? (
        <div data-orchestral-perf-badge="true">
          {formatPerformanceBadgeLines(perfMetrics).map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      ) : null}
    </div>
  ) : null;

  const handlePerformanceSample = useCallback(
    (metrics: OrchestralRenderPerformanceMetrics) => {
      setPerfMetrics((prev) => {
        if (
          prev &&
          prev.mountedSystemCount === metrics.mountedSystemCount &&
          prev.systemCount === metrics.systemCount &&
          prev.cacheHitRate === metrics.cacheHitRate &&
          prev.cacheEntries === metrics.cacheEntries &&
          Math.abs(prev.lastPaintMs - metrics.lastPaintMs) < 1 &&
          prev.viewMode === metrics.viewMode
        ) {
          return prev;
        }
        return metrics;
      });
    },
    []
  );

  if (hostState.mode === "orchestral") {
    return (
      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        data-renderer-host-state="orchestral"
        data-renderer-capability={editingCapability}
        data-renderer-ready="true"
        data-staff-count={String(hostState.model.staves.length)}
      >
        {qaBadge}
        <OrchestralScoreRenderer
          hostState={hostState}
          onViewStateChange={setViewMeta}
          performanceScenario={performanceScenario}
          onPerformanceSample={handlePerformanceSample}
          onRenderFailure={(diagnostic) => {
            if (diagnostic) {
              logOrchestralDiagnostic(
                createOrchestralDiagnostic(
                  "FALLBACK_TO_LEGACY",
                  `Runtime render failure → legacy (${diagnostic.code})${context ? ` [${context}]` : ""}`,
                  diagnostic.details,
                  {
                    eligibilityReason: diagnostic.code,
                    noteId: diagnostic.noteId,
                    staffId: diagnostic.staffId,
                    eventId: diagnostic.eventId,
                    category: diagnostic.category ?? "vexflow",
                    decisionSource: decisionMetadata?.decisionSource,
                    layoutMode: decisionMetadata?.layoutMode,
                    pitchMode: decisionMetadata?.pitchMode,
                    rendererMode: "orchestral",
                    eligibilityResult: "eligible",
                    finalRenderer: "legacy",
                    fallbackReason: diagnostic.code,
                    rendererContext,
                    failedGate: "VEXFLOW_RENDER_ERROR",
                  }
                )
              );
            }
            setLegacyRuntimeFallback({ key: legacyResetKey, force: true });
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      data-renderer-host-state="legacy"
      data-renderer-host-fallback-reason={
        hostState.fallbackReason ?? hostState.diagnostic?.fallbackReason
      }
    >
      {qaBadge}
      <RendererRecoverySurface
        hostState={hostState}
        pitchDisplay={pitchDisplay}
        onSwitchToCurrentPart={onSwitchToCurrentPart}
        scoreIdentity={decisionMetadata?.scoreIdentity}
      />
    </div>
  );
}

export function useOrchestralRendererHostState(): OrchestralRendererHostState {
  const tracks = useMusicStore((state) => state.tracks);
  const orchestralDocument = useMusicStore((state) => state.orchestralDocument);
  const integrityFlags = useMusicStore((state) => state.integrityFlags);
  const { pitchMode } = useScoreEditorView();
  const pitchDisplay = normalizePitchMode(pitchMode);

  return useMemo(
    () =>
      resolveOrchestralRendererHostState(
        {
          orchestralDocument,
          tracks,
          integrityFlags: integrityFlags ?? emptyIntegrityFlags(),
        },
        { mode: "fullScore", pitchDisplay }
      ),
    [integrityFlags, orchestralDocument, pitchDisplay, tracks]
  );
}
