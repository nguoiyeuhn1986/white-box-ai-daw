"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type {
  ContinuousSystemPlacement,
  ContinuousViewLayout,
} from "@/lib/engraving/continuousViewLayout";
import type { PageMargins } from "@/lib/engraving/pageViewLayout";
import {
  DEFAULT_SYSTEM_OVERSCAN,
  resolveVirtualSystemWindowFromPixels,
  sliceSystemsForWindow,
} from "@/lib/engraving/virtualSystemWindow";
import type { VirtualSystemWindow } from "@/lib/engraving/virtualizationTypes";
import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import {
  applySystemCacheInvalidationPlan,
  buildScoreRenderEpoch,
  planSystemCacheInvalidation,
  type ScoreRenderEpoch,
} from "@/lib/engraving/systemRenderInvalidation";
import {
  RenderGenerationClock,
  commitIfCurrentGeneration,
} from "@/lib/engraving/renderGenerationToken";
import { renderOrchestralSystemArtifact } from "@/lib/engraving/vexflow/vexflowSystemArtifactRenderer";
import { applyOrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import {
  createOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import { resolveOrchestralTimeSignature } from "@/lib/engraving/vexflow/vexflowPageRenderer";
import type {
  OrchestralRenderPerformanceMetrics,
  OrchestralRenderPerformanceTracker,
} from "@/lib/engraving/orchestralRenderPerformance";
import { metricsFromCacheStats } from "@/lib/engraving/orchestralRenderPerformance";
import { parseTimeSignature } from "@/lib/notationUtils";
import {
  publishEstimatedFullScoreSystemHitIndex,
  setFullScoreHitViewContext,
  unpublishFullScoreSystemHitIndex,
} from "@/lib/fullScoreInteraction";

export type VirtualizedContinuousScoreSurfaceProps = {
  layout: ContinuousViewLayout;
  systemPlans: EngravedSystemPlan[];
  model: OrchestralRenderModel;
  notesByStaff: Map<StaffId, Note[]>;
  documentMeasures: MeasureDefinition[];
  pageMargins?: Partial<PageMargins>;
  title?: string;
  composer?: string;
  /** CSS zoom applied by parent transform; used only for scroll→logical math. */
  zoom: number;
  viewportRef: RefObject<HTMLDivElement | null>;
  /** Engraving invalidation key (e.g. model.revision). */
  renderRevision: string;
  /** Shared with Page View when provided; otherwise a local cache is used. */
  systemCache?: SystemRenderCache;
  /** Canonical articulations — Full Score displays read-only. */
  expressiveMarks?: import("@/types/expressiveMarks").ExpressiveMarkState | null;
  /** Canonical performance marks (pedals) — Full Score displays read-only. */
  performanceMarks?: import("@/types/performanceMarks").PerformanceMarkState | null;
  overscan?: number;
  onDiagnostic?: (diagnostic: OrchestralRenderDiagnostic) => void;
  onPaintComplete?: () => void;
  onVisibleSystemChange?: (systemIndex: number) => void;
  onScrollMetrics?: () => void;
  /** Optional performance sampler (Phase 2E.7). */
  performanceTracker?: OrchestralRenderPerformanceTracker;
  onPerformanceSample?: (metrics: OrchestralRenderPerformanceMetrics) => void;
};

/**
 * Continuous View surface: full logical height, per-system SVG slots,
 * mount visible + overscan only. Caches serializable system artifacts with
 * generation-guarded incremental invalidation (Phase 2E.5).
 */
export function VirtualizedContinuousScoreSurface({
  layout,
  systemPlans,
  model,
  notesByStaff,
  documentMeasures,
  pageMargins,
  title,
  composer,
  zoom,
  viewportRef,
  renderRevision,
  systemCache,
  expressiveMarks,
  performanceMarks,
  overscan = DEFAULT_SYSTEM_OVERSCAN,
  onDiagnostic,
  onPaintComplete,
  onVisibleSystemChange,
  onScrollMetrics,
  performanceTracker,
  onPerformanceSample,
}: VirtualizedContinuousScoreSurfaceProps) {
  const [mountWindow, setMountWindow] = useState<VirtualSystemWindow>({
    empty: true,
    startIndex: -1,
    endIndex: -1,
    visibleStartIndex: -1,
    visibleEndIndex: -1,
    overscanStartIndex: -1,
    overscanEndIndex: -1,
    systemCount: 0,
  });

  const slotRefs = useRef(new Map<string, HTMLDivElement>());
  const epochRef = useRef<ScoreRenderEpoch | null>(null);
  const zoomRef = useRef(zoom);
  const onDiagnosticRef = useRef(onDiagnostic);
  const onPaintCompleteRef = useRef(onPaintComplete);
  const onPerformanceSampleRef = useRef(onPerformanceSample);

  // Stable singletons — never recreated across renders.
  const [fallbackCache] = useState(
    () => systemCache ?? getSharedOrchestralSystemRenderCache()
  );
  const [generationClock] = useState(() => new RenderGenerationClock());
  const cache = systemCache ?? fallbackCache;

  // Keep latest callbacks / zoom for effects without render-time ref writes.
  useEffect(() => {
    onDiagnosticRef.current = onDiagnostic;
    onPaintCompleteRef.current = onPaintComplete;
    onPerformanceSampleRef.current = onPerformanceSample;
  }, [onDiagnostic, onPaintComplete, onPerformanceSample]);

  // Keep epoch zoom current without re-engraving (CSS zoom-only reuse).
  useEffect(() => {
    zoomRef.current = zoom;
    if (epochRef.current && epochRef.current.zoom !== zoom) {
      epochRef.current = { ...epochRef.current, zoom };
    }
  }, [zoom]);

  const plansById = useMemo(() => {
    const map = new Map<string, EngravedSystemPlan>();
    for (const plan of systemPlans) {
      map.set(plan.systemId, plan);
    }
    return map;
  }, [systemPlans]);

  const fingerprintsById = useMemo(() => {
    // Zoom is excluded on purpose: CSS scale must not rebuild engraving fingerprints.
    const epoch = buildScoreRenderEpoch({
      systemPlans,
      model,
      notesByStaff,
      documentMeasures,
      layoutWidth: layout.width,
      zoom: 1,
      pageMargins,
      timeSignature: resolveOrchestralTimeSignature(model),
      // Staff routing + 2F.3 voice/placement/beam live in contentHash.
      engravingMeta: model.systemEngravingMeta,
    });
    const map = new Map(
      epoch.systems.map((fingerprint) => [fingerprint.systemId, fingerprint])
    );
    return { epoch, map };
  }, [
    documentMeasures,
    layout.width,
    model,
    notesByStaff,
    pageMargins,
    systemPlans,
  ]);

  const timeSignature = useMemo(
    () => resolveOrchestralTimeSignature(model),
    [model]
  );

  const includeTitle = Boolean(title || composer);

  // Passive scroll → rAF → recompute virtual window (logical coords via zoom).
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    let rafId = 0;
    const recompute = () => {
      rafId = 0;
      const next = resolveVirtualSystemWindowFromPixels({
        systems: layout.systems,
        scrollTopPx: viewport.scrollTop,
        viewportHeightPx: viewport.clientHeight,
        zoom,
        overscan,
      });
      setMountWindow((prev) => {
        if (
          prev.empty === next.empty &&
          !prev.empty &&
          !next.empty &&
          prev.startIndex === next.startIndex &&
          prev.endIndex === next.endIndex &&
          prev.visibleStartIndex === next.visibleStartIndex &&
          prev.visibleEndIndex === next.visibleEndIndex
        ) {
          return prev;
        }
        return next;
      });

      if (!next.empty) {
        const mid = Math.floor(
          (next.visibleStartIndex + next.visibleEndIndex) / 2
        );
        const placement = layout.systems[mid];
        if (placement) onVisibleSystemChange?.(placement.systemIndex);
      }
      onScrollMetrics?.();
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(recompute);
    };

    viewport.addEventListener("scroll", onScroll, { passive: true });
    recompute();

    return () => {
      viewport.removeEventListener("scroll", onScroll);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    layout.systems,
    onScrollMetrics,
    onVisibleSystemChange,
    overscan,
    viewportRef,
    zoom,
  ]);

  const mountedPlacements = useMemo(
    () => sliceSystemsForWindow(layout.systems, mountWindow),
    [layout.systems, mountWindow]
  );

  // Engrave mounted slots via artifact cache + generation-stale discard.
  // Zoom is intentionally read via zoomRef: CSS zoom must reuse cached SVG artifacts.
  useLayoutEffect(() => {
    setFullScoreHitViewContext({ viewMode: "continuous", zoom: zoomRef.current });
    const clock = generationClock;
    const pass = clock.beginPass();
    const paintStarted =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    const currentZoom = zoomRef.current;

    const plan = planSystemCacheInvalidation(
      epochRef.current,
      { ...fingerprintsById.epoch, zoom: currentZoom }
    );
    applySystemCacheInvalidationPlan(cache, plan);
    epochRef.current = { ...fingerprintsById.epoch, zoom: currentZoom };

    let failed: OrchestralRenderDiagnostic | null = null;
    let discardedStale = false;

    for (const placement of mountedPlacements) {
      if (clock.isStale(pass)) {
        discardedStale = true;
        break;
      }

      const engraved = plansById.get(placement.systemId);
      const host = slotRefs.current.get(placement.systemId);
      const fingerprint = fingerprintsById.map.get(placement.systemId);
      if (!engraved || !host || !fingerprint) continue;

      let artifact = cache.get(fingerprint.cacheKey);
      if (!artifact) {
        const produced = renderOrchestralSystemArtifact({
          engraved,
          placement,
          model,
          notesByStaff,
          documentMeasures,
          layoutWidth: layout.width,
          pageMargins,
          timeSignature,
          expressiveMarks,
          performanceMarks,
        });
        const commit = commitIfCurrentGeneration(clock, pass, produced);
        if (!commit.ok) {
          discardedStale = true;
          break;
        }
        artifact = commit.value;
        cache.set(fingerprint.cacheKey, artifact);
      } else if (clock.isStale(pass)) {
        discardedStale = true;
        break;
      }

      const applyCommit = commitIfCurrentGeneration(clock, pass, artifact);
      if (!applyCommit.ok) {
        discardedStale = true;
        break;
      }
      applyOrchestralSystemArtifact(host, applyCommit.value);
      const { measureBeats } = parseTimeSignature(timeSignature);
      publishEstimatedFullScoreSystemHitIndex({
        engraved,
        notesByStaff,
        layoutWidth: layout.width,
        height: applyCommit.value.height,
        measureBeats,
        zoom: currentZoom,
        viewMode: "continuous",
        voiceIdByNoteId: model.systemEngravingMeta.voiceIdByNoteId,
        eventGeometry: applyCommit.value.eventGeometry,
        pageMargins,
        offsetY: placement.y,
        contentHash: fingerprint.contentHash,
        layoutHash: fingerprint.layoutHash,
      });
      if (applyCommit.value.diagnostics && !failed) {
        failed = applyCommit.value.diagnostics;
      }
    }

    if (discardedStale) {
      onDiagnosticRef.current?.(
        createOrchestralDiagnostic(
          "STALE_VIEW_RENDER",
          "Discarded stale orchestral system render output",
          [`generation=${pass}`, `current=${clock.current()}`],
          { category: "vexflow", renderRevision }
        )
      );
      return;
    }

    if (failed) onDiagnosticRef.current?.(failed);
    else onPaintCompleteRef.current?.();

    const paintEnded =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    if (performanceTracker || onPerformanceSampleRef.current) {
      const durationMs = paintEnded - paintStarted;
      const sample = performanceTracker
        ? performanceTracker.recordPaint({
            viewMode: "continuous",
            systemCount: layout.systems.length,
            mountedSystemCount: mountedPlacements.length,
            cacheStats: cache.getStats(),
            durationMs,
          })
        : metricsFromCacheStats(cache.getStats(), {
            viewMode: "continuous",
            systemCount: layout.systems.length,
            mountedSystemCount: mountedPlacements.length,
            lastPaintMs: durationMs,
            paintCount: 1,
          });
      onPerformanceSampleRef.current?.(sample);
    }
  }, [
    cache,
    documentMeasures,
    expressiveMarks,
    performanceMarks,
    fingerprintsById,
    generationClock,
    layout.systems.length,
    layout.width,
    model,
    mountedPlacements,
    notesByStaff,
    pageMargins,
    performanceTracker,
    plansById,
    renderRevision,
    timeSignature,
    zoom,
  ]);

  const setSlotRef = useCallback((systemId: string, node: HTMLDivElement | null) => {
    if (node) slotRefs.current.set(systemId, node);
    else {
      slotRefs.current.delete(systemId);
      unpublishFullScoreSystemHitIndex(systemId);
    }
  }, []);

  return (
    <div
      data-orchestral-surface="continuous"
      data-virtualized-continuous="true"
      data-mounted-system-count={String(mountedPlacements.length)}
      data-system-count={String(layout.systems.length)}
      style={{
        position: "relative",
        width: layout.width,
        height: layout.contentHeight,
        background: "#f7f3ea",
      }}
    >
      {includeTitle ? (
        <div
          data-continuous-title-block="true"
          className="pointer-events-none absolute left-0 right-0"
          style={{
            top: layout.topPadding,
            height: layout.titleBlockHeight,
            paddingLeft: 48,
          }}
        >
          {title ? (
            <div className="font-serif text-[18px] font-bold text-[#1a1a1a]">
              {title}
            </div>
          ) : null}
          {composer ? (
            <div className="font-serif text-[12px] text-[#1a1a1a]">{composer}</div>
          ) : null}
        </div>
      ) : null}

      {mountedPlacements.map((placement) => (
        <SystemSlot
          key={placement.systemId}
          placement={placement}
          width={layout.width}
          setSlotRef={setSlotRef}
        />
      ))}
    </div>
  );
}

function SystemSlot({
  placement,
  width,
  setSlotRef,
}: {
  placement: ContinuousSystemPlacement;
  width: number;
  setSlotRef: (systemId: string, node: HTMLDivElement | null) => void;
}) {
  const hostRef = useCallback(
    (node: HTMLDivElement | null) => setSlotRef(placement.systemId, node),
    [placement.systemId, setSlotRef]
  );
  return (
    <div
      data-system-id={placement.systemId}
      data-system-index={placement.systemIndex}
      data-start-measure={placement.startMeasureIndex}
      data-end-measure={placement.endMeasureIndex}
      data-virtual-system-slot="true"
      style={{
        position: "absolute",
        left: 0,
        top: placement.y,
        width,
        height: placement.height,
        overflow: "hidden",
      }}
    >
      {placement.isExplicitPageBreakBoundary ? (
        <div
          data-page-break-separator="true"
          className="pointer-events-none absolute left-8 right-8 border-t border-[#c8c2b6]"
          style={{ top: 0 }}
          aria-hidden
        />
      ) : null}
      <div
        ref={hostRef}
        data-system-svg-host="true"
        data-notation-clefs="true"
        data-notation-staff-lines="true"
        data-notation-barlines="true"
        data-notation-rests="true"
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
}
