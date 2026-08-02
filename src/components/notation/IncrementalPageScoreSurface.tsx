"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { EngravedPagePlan } from "@/lib/engraving/engravedSystemPlan";
import {
  ORCHESTRAL_PAGE_WIDTH,
  ORCHESTRAL_SYSTEM_GAP,
  type PageMargins,
} from "@/lib/engraving/pageViewLayout";
import { resolvePageMountWindow } from "@/lib/engraving/pageMountWindow";
import {
  buildPageViewSystemLayout,
  toArtifactPlacement,
  type PageSystemPlacement,
} from "@/lib/engraving/pageSystemLayout";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import type { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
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
import { warmPageSystemsIntoCache } from "@/lib/engraving/warmPageSystemsCache";
import { renderOrchestralSystemArtifact } from "@/lib/engraving/vexflow/vexflowSystemArtifactRenderer";
import { applyOrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import {
  createOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import { resolveOrchestralTimeSignature } from "@/lib/engraving/vexflow/vexflowPageRenderer";
import {
  metricsFromCacheStats,
  type OrchestralRenderPerformanceMetrics,
  type OrchestralRenderPerformanceTracker,
} from "@/lib/engraving/orchestralRenderPerformance";
import { parseTimeSignature } from "@/lib/notationUtils";
import {
  publishEstimatedFullScoreSystemHitIndex,
  setFullScoreHitViewContext,
  unpublishFullScoreSystemHitIndex,
} from "@/lib/fullScoreInteraction";

export type IncrementalPageScoreSurfaceProps = {
  pagePlans: EngravedPagePlan[];
  pageIndex: number;
  model: OrchestralRenderModel;
  notesByStaff: Map<StaffId, Note[]>;
  documentMeasures: MeasureDefinition[];
  pageMargins?: Partial<PageMargins>;
  title?: string;
  composer?: string;
  /** CSS zoom from parent — used for hit-index layout revision only. */
  zoom?: number;
  /** Engraving invalidation key (e.g. model.revision). */
  renderRevision: string;
  /** Shared with Continuous View when provided. */
  systemCache?: SystemRenderCache;
  /** Canonical articulations — Full Score displays read-only. */
  expressiveMarks?: import("@/types/expressiveMarks").ExpressiveMarkState | null;
  /** Canonical performance marks (pedals) — Full Score displays read-only. */
  performanceMarks?: import("@/types/performanceMarks").PerformanceMarkState | null;
  onPageHeightChange?: (pageHeight: number) => void;
  onDiagnostic?: (diagnostic: OrchestralRenderDiagnostic) => void;
  onPaintComplete?: () => void;
  performanceTracker?: OrchestralRenderPerformanceTracker;
  onPerformanceSample?: (metrics: OrchestralRenderPerformanceMetrics) => void;
};

/**
 * Phase 2E.6 — Page View mounts only the current page, prefetches adjacent
 * pages into the shared system artifact cache, and cancels obsolete prefetch
 * on rapid navigation via a generation token.
 */
export function IncrementalPageScoreSurface({
  pagePlans,
  pageIndex,
  model,
  notesByStaff,
  documentMeasures,
  pageMargins,
  title,
  composer,
  zoom = 1,
  renderRevision,
  systemCache,
  expressiveMarks,
  performanceMarks,
  onPageHeightChange,
  onDiagnostic,
  onPaintComplete,
  performanceTracker,
  onPerformanceSample,
}: IncrementalPageScoreSurfaceProps) {
  const cache = systemCache ?? getSharedOrchestralSystemRenderCache();
  const epochRef = useRef<ScoreRenderEpoch | null>(null);
  const slotRefs = useRef(new Map<string, HTMLDivElement>());
  const onDiagnosticRef = useRef(onDiagnostic);
  const onPaintCompleteRef = useRef(onPaintComplete);
  const onPerformanceSampleRef = useRef(onPerformanceSample);
  const onPageHeightChangeRef = useRef(onPageHeightChange);

  const [paintClock] = useState(() => new RenderGenerationClock());
  const [prefetchClock] = useState(() => new RenderGenerationClock());

  useEffect(() => {
    onDiagnosticRef.current = onDiagnostic;
    onPaintCompleteRef.current = onPaintComplete;
    onPerformanceSampleRef.current = onPerformanceSample;
    onPageHeightChangeRef.current = onPageHeightChange;
  }, [
    onDiagnostic,
    onPaintComplete,
    onPerformanceSample,
    onPageHeightChange,
  ]);

  const pageCount = Math.max(1, pagePlans.length);
  const mountWindow = useMemo(
    () => resolvePageMountWindow(pageIndex, pageCount),
    [pageCount, pageIndex]
  );

  const mountedPage = pagePlans[mountWindow.mountedPageIndex] ?? pagePlans[0];
  const pageLayout = useMemo(() => {
    if (!mountedPage) {
      return buildPageViewSystemLayout({
        page: { pageIndex: 0, systems: [] },
        pageMargins,
        pageWidth: ORCHESTRAL_PAGE_WIDTH,
        systemSpacing: ORCHESTRAL_SYSTEM_GAP,
        includeTitleBlock: Boolean(title || composer),
      });
    }
    return buildPageViewSystemLayout({
      page: mountedPage,
      pageMargins,
      pageWidth: ORCHESTRAL_PAGE_WIDTH,
      systemSpacing: ORCHESTRAL_SYSTEM_GAP,
      includeTitleBlock: Boolean(title || composer),
    });
  }, [composer, mountedPage, pageMargins, title]);

  const timeSignature = useMemo(
    () => resolveOrchestralTimeSignature(model),
    [model]
  );

  const allSystemPlans = useMemo(
    () => pagePlans.flatMap((page) => page.systems),
    [pagePlans]
  );

  const fingerprints = useMemo(
    () =>
      buildScoreRenderEpoch({
        systemPlans: allSystemPlans,
        model,
        notesByStaff,
        documentMeasures,
        layoutWidth: ORCHESTRAL_PAGE_WIDTH,
        zoom: 1,
        pageMargins,
        timeSignature,
        // Staff routing + 2F.3 voice/placement/beam live in contentHash.
        engravingMeta: model.systemEngravingMeta,
      }),
    [
      allSystemPlans,
      documentMeasures,
      model,
      notesByStaff,
      pageMargins,
      timeSignature,
    ]
  );

  const fingerprintById = useMemo(
    () =>
      new Map(
        fingerprints.systems.map((fingerprint) => [
          fingerprint.systemId,
          fingerprint,
        ])
      ),
    [fingerprints]
  );

  // Mount + paint current page only.
  useLayoutEffect(() => {
    setFullScoreHitViewContext({ viewMode: "page", zoom });
    if (!mountedPage) return;

    const clock = paintClock;
    const pass = clock.beginPass();
    const paintStarted =
      typeof performance !== "undefined" ? performance.now() : Date.now();

    const plan = planSystemCacheInvalidation(epochRef.current, fingerprints);
    applySystemCacheInvalidationPlan(cache, plan);
    epochRef.current = fingerprints;

    let failed: OrchestralRenderDiagnostic | null = null;
    let discardedStale = false;
    let maxHeight = pageLayout.pageHeight;

    for (const placement of pageLayout.systems) {
      if (clock.isStale(pass)) {
        discardedStale = true;
        break;
      }

      const engraved = mountedPage.systems.find(
        (system) => system.systemId === placement.systemId
      );
      const host = slotRefs.current.get(placement.systemId);
      const fingerprint = fingerprintById.get(placement.systemId);
      if (!engraved || !host || !fingerprint) continue;

      let artifact = cache.get(fingerprint.cacheKey);
      if (!artifact) {
        const produced = renderOrchestralSystemArtifact({
          engraved,
          placement: toArtifactPlacement(placement),
          model,
          notesByStaff,
          documentMeasures,
          layoutWidth: ORCHESTRAL_PAGE_WIDTH,
          pageMargins,
          timeSignature,
          isFirstSystemOnPage: placement.isFirstSystemOnPage,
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
        layoutWidth: ORCHESTRAL_PAGE_WIDTH,
        height: applyCommit.value.height,
        measureBeats,
        zoom,
        viewMode: "page",
        pageMargins,
        offsetY: placement.y,
        contentHash: fingerprint.contentHash,
        layoutHash: fingerprint.layoutHash,
        voiceIdByNoteId: model.systemEngravingMeta.voiceIdByNoteId,
        eventGeometry: applyCommit.value.eventGeometry,
      });
      maxHeight = Math.max(
        maxHeight,
        placement.y + applyCommit.value.height + 48
      );
      if (applyCommit.value.diagnostics && !failed) {
        failed = applyCommit.value.diagnostics;
      }
    }

    if (discardedStale) {
      onDiagnosticRef.current?.(
        createOrchestralDiagnostic(
          "STALE_VIEW_RENDER",
          "Discarded stale page system render output",
          [`generation=${pass}`, `current=${clock.current()}`],
          {
            category: "vexflow",
            renderRevision,
            pageIndex: mountWindow.mountedPageIndex,
          }
        )
      );
      return;
    }

    onPageHeightChangeRef.current?.(Math.max(pageLayout.pageHeight, maxHeight));

    if (failed) onDiagnosticRef.current?.(failed);
    else onPaintCompleteRef.current?.();

    const paintEnded =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    if (performanceTracker || onPerformanceSampleRef.current) {
      const durationMs = paintEnded - paintStarted;
      const sample = performanceTracker
        ? performanceTracker.recordPaint({
            viewMode: "page",
            systemCount: allSystemPlans.length,
            mountedSystemCount: pageLayout.systems.length,
            cacheStats: cache.getStats(),
            durationMs,
          })
        : metricsFromCacheStats(cache.getStats(), {
            viewMode: "page",
            systemCount: allSystemPlans.length,
            mountedSystemCount: pageLayout.systems.length,
            lastPaintMs: durationMs,
            paintCount: 1,
          });
      onPerformanceSampleRef.current?.(sample);
    }
  }, [
    allSystemPlans.length,
    cache,
    documentMeasures,
    expressiveMarks,
    performanceMarks,
    fingerprintById,
    fingerprints,
    model,
    mountedPage,
    mountWindow.mountedPageIndex,
    notesByStaff,
    pageLayout,
    pageMargins,
    paintClock,
    performanceTracker,
    renderRevision,
    timeSignature,
    zoom,
  ]);

  // Prefetch previous/next page systems into shared cache; cancel on navigate.
  useEffect(() => {
    const clock = prefetchClock;
    const generation = clock.beginPass();
    const pagesToWarm = mountWindow.prefetchPageIndices
      .map((index) => pagePlans[index])
      .filter((page): page is EngravedPagePlan => Boolean(page));

    if (pagesToWarm.length === 0) return;

    let cancelled = false;
    let rafId = 0;
    let idleId: number | null = null;

    const runPrefetch = () => {
      if (cancelled || clock.isStale(generation)) return;
      for (const page of pagesToWarm) {
        if (cancelled || clock.isStale(generation)) return;
        warmPageSystemsIntoCache({
          page,
          model,
          notesByStaff,
          documentMeasures,
          cache,
          generation,
          clock,
          pageMargins,
          layoutWidth: ORCHESTRAL_PAGE_WIDTH,
          title,
          composer,
          timeSignature,
          expressiveMarks,
          performanceMarks,
        });
      }
    };

    const schedule =
      typeof requestIdleCallback === "function"
        ? () => {
            idleId = requestIdleCallback(() => runPrefetch(), { timeout: 120 });
          }
        : () => {
            rafId = requestAnimationFrame(() => runPrefetch());
          };

    schedule();

    return () => {
      cancelled = true;
      // Bump generation so in-flight warmPageSystemsIntoCache aborts.
      clock.beginPass();
      if (rafId) cancelAnimationFrame(rafId);
      if (
        idleId !== null &&
        typeof cancelIdleCallback === "function"
      ) {
        cancelIdleCallback(idleId);
      }
    };
  }, [
    cache,
    composer,
    documentMeasures,
    expressiveMarks,
    performanceMarks,
    model,
    mountWindow.prefetchPageIndices,
    notesByStaff,
    pageMargins,
    pagePlans,
    prefetchClock,
    renderRevision,
    timeSignature,
    title,
  ]);

  const setSlotRef = useCallback((systemId: string, node: HTMLDivElement | null) => {
    if (node) slotRefs.current.set(systemId, node);
    else {
      slotRefs.current.delete(systemId);
      unpublishFullScoreSystemHitIndex(systemId);
    }
  }, []);

  const includeTitle =
    Boolean(title || composer) && pageLayout.pageIndex === 0;

  return (
    <div
      data-orchestral-surface="page"
      data-incremental-page="true"
      data-mounted-page-index={String(mountWindow.mountedPageIndex)}
      data-prefetch-pages={mountWindow.prefetchPageIndices.join(",")}
      data-page-count={String(mountWindow.pageCount)}
      style={{
        position: "relative",
        width: pageLayout.width,
        height: pageLayout.pageHeight,
        background: "#ffffff",
      }}
    >
      {includeTitle ? (
        <div
          data-page-title-block="true"
          className="pointer-events-none absolute left-0 right-0"
          style={{
            top: 48,
            height: pageLayout.titleBlockHeight,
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

      {pageLayout.systems.map((placement) => (
        <PageSystemSlot
          key={placement.systemId}
          placement={placement}
          width={pageLayout.width}
          setSlotRef={setSlotRef}
        />
      ))}

      <div
        data-page-number="true"
        className="pointer-events-none absolute font-serif text-[10px] text-[#1a1a1a]"
        style={{
          right: 48,
          bottom: 24,
        }}
      >
        {mountWindow.mountedPageIndex + 1}
      </div>
    </div>
  );
}

function PageSystemSlot({
  placement,
  width,
  setSlotRef,
}: {
  placement: PageSystemPlacement;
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
      data-page-system-slot="true"
      data-first-system-on-page={placement.isFirstSystemOnPage ? "true" : "false"}
      style={{
        position: "absolute",
        left: 0,
        top: placement.y,
        width,
        height: placement.height,
        overflow: "hidden",
      }}
    >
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
