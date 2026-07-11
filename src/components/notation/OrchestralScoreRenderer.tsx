"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { OrchestralRendererHostState } from "@/components/notation/orchestralRendererHostState";
import {
  collectAllRenderNotes,
  renderOrchestralScorePage,
  totalOrchestralPages,
} from "@/lib/engraving/vexflow/vexflowPageRenderer";
import { renderOrchestralContinuousScore } from "@/lib/engraving/vexflow/vexflowContinuousRenderer";
import { parseTimeSignature } from "@/lib/notationUtils";
import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import { ORCHESTRAL_SYSTEM_GAP, ORCHESTRAL_PAGE_WIDTH } from "@/lib/engraving/pageViewLayout";
import {
  buildEngravedSystemPlans,
  engravedPageToOrchestralPagePlan,
  packSystemsIntoPages,
} from "@/lib/engraving/engravedSystemPlan";
import {
  buildContinuousViewLayout,
  findClosestSystemAtScrollOffset,
  findContinuousSystemForMeasure,
  getSystemAnchorOffset,
} from "@/lib/engraving/continuousViewLayout";
import {
  clampMeasureIndex,
  clampPageIndex,
  clampSystemIndex,
  derivePageNavigationState,
  resolveOrchestralViewState,
  type OrchestralScoreViewMode,
} from "@/lib/engraving/orchestralViewResolver";
import {
  captureViewportAnchor,
  measureIdForIndex,
  resolveAnchorInContinuousView,
  resolveAnchorInPageView,
} from "@/lib/engraving/scoreViewportAnchor";
import {
  clampOrchestralZoom,
  computeFitWidthScale,
  formatZoomPercent,
  resetZoom,
  zoomIn,
  zoomOut,
} from "@/lib/engraving/orchestralZoom";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { useMusicStore } from "@/store/useMusicStore";

type OrchestralScoreRendererProps = {
  hostState: Extract<OrchestralRendererHostState, { mode: "orchestral" }>;
  onRenderFailure?: (diagnostic?: import("@/lib/engraving/vexflow/vexflowDiagnostics").OrchestralRenderDiagnostic) => void;
  onViewStateChange?: (state: {
    resolvedMode: OrchestralScoreViewMode;
    pageIndex: number;
    pageCount: number;
    systemIndex: number;
    systemCount: number;
    measureStart: number;
    measureEnd: number;
    zoom: number;
  }) => void;
};

export function OrchestralScoreRenderer({
  hostState,
  onRenderFailure,
  onViewStateChange,
}: OrchestralScoreRendererProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [systemIndex, setSystemIndex] = useState(0);
  const [continuousFailed, setContinuousFailed] = useState(false);
  const [jumpMeasureInput, setJumpMeasureInput] = useState("1");
  const [viewportWidth, setViewportWidth] = useState(ORCHESTRAL_PAGE_WIDTH);

  const { scrollMode } = useScoreEditorView();
  const notationZoom = useMusicStore((s) => s.notationZoom);
  const setNotationZoom = useMusicStore((s) => s.setNotationZoom);
  const { model, document, notesByStaff } = hostState;

  const viewState = useMemo(
    () =>
      resolveOrchestralViewState({
        requestedViewMode: scrollMode,
        useOrchestral: true,
        pitchMode: "concert",
        layoutMode: "fullScore",
        continuousFailed,
      }),
    [continuousFailed, scrollMode]
  );
  const resolvedMode = viewState.resolvedMode;

  const timeSignature = useMemo(() => {
    for (const entry of model.scoreEvents) {
      if (entry.event.type === "timeSignature") {
        return `${entry.event.payload.numerator}/${entry.event.payload.denominator}`;
      }
    }
    return "4/4";
  }, [model.scoreEvents]);

  const { measureBeats } = useMemo(
    () => parseTimeSignature(timeSignature),
    [timeSignature]
  );

  const measureCount = Math.max(1, document.timeline.measures.length);
  const allNotes = useMemo(
    () => collectAllRenderNotes(notesByStaff),
    [notesByStaff]
  );

  const systemPlans = useMemo(
    () =>
      buildEngravedSystemPlans({
        measureCount,
        measures: document.timeline.measures,
        allNotes,
        measureBeats,
        renderStaves: model.staves,
        groups: document.groups,
      }),
    [allNotes, document.groups, document.timeline.measures, measureBeats, measureCount, model.staves]
  );

  const pagePlans = useMemo(
    () =>
      packSystemsIntoPages({
        systems: systemPlans,
        systemSpacing: ORCHESTRAL_SYSTEM_GAP,
      }),
    [systemPlans]
  );

  const continuousLayout = useMemo(
    () =>
      buildContinuousViewLayout({
        systemPlans,
        viewportWidth: Math.max(ORCHESTRAL_PAGE_WIDTH, viewportWidth - 24),
        pageMargins: document.layoutSettings.pageMargins,
        includeTitleBlock: Boolean(document.title || document.composer),
      }),
    [document.composer, document.layoutSettings.pageMargins, document.title, systemPlans, viewportWidth]
  );

  const pageCount = totalOrchestralPages(
    pagePlans.map(engravedPageToOrchestralPagePlan)
  );
  const safePage = clampPageIndex(pageIndex, pageCount);
  const pageNav = derivePageNavigationState(safePage, pageCount);
  const systemCount = Math.max(1, systemPlans.length);
  const safeSystem = clampSystemIndex(systemIndex, systemCount);
  const currentSystem = systemPlans[safeSystem];
  const zoom = clampOrchestralZoom(notationZoom);

  const captureCurrentAnchor = useCallback(() => {
    if (resolvedMode === "page") {
      const page = pagePlans[safePage];
      const system = page?.systems[0] ?? systemPlans[0];
      const measureIndex = system?.startMeasureIndex ?? 0;
      return captureViewportAnchor({
        measureIndex,
        measureId: measureIdForIndex(document.timeline.measures, measureIndex),
        systemId: system?.systemId,
        relativeY: 0.15,
      });
    }
    const scrollTop = scrollRef.current?.scrollTop ?? 0;
    const viewportHeight = scrollRef.current?.clientHeight ?? 400;
    const visible =
      findClosestSystemAtScrollOffset(
        continuousLayout.systems,
        scrollTop,
        viewportHeight
      ) ?? continuousLayout.systems[safeSystem];
    const measureIndex = visible?.startMeasureIndex ?? 0;
    return captureViewportAnchor({
      measureIndex,
      measureId: measureIdForIndex(document.timeline.measures, measureIndex),
      systemId: visible?.systemId,
      relativeY: 0.2,
    });
  }, [
    continuousLayout.systems,
    document.timeline.measures,
    pagePlans,
    resolvedMode,
    safePage,
    safeSystem,
    systemPlans,
  ]);

  // Observe viewport width for Fit Width / continuous layout.
  useEffect(() => {
    const node = scrollRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && Number.isFinite(width)) {
        setViewportWidth(Math.floor(width));
      }
    });
    observer.observe(node);
    setViewportWidth(Math.floor(node.clientWidth || ORCHESTRAL_PAGE_WIDTH));
    return () => observer.disconnect();
  }, [resolvedMode]);

  const renderScore = useCallback(() => {
    if (!containerRef.current) return;

    if (resolvedMode === "continuous") {
      const diagnostic = renderOrchestralContinuousScore({
        systemPlans,
        model,
        groups: document.groups,
        notesByStaff,
        container: containerRef.current,
        documentMeasures: document.timeline.measures,
        pageMargins: document.layoutSettings.pageMargins,
        viewportWidth: continuousLayout.width,
        title: document.title,
        composer: document.composer,
      });
      if (diagnostic) {
        logOrchestralDiagnostic({
          ...diagnostic,
          requestedViewMode: "continuous",
          resolvedViewMode: "page",
          renderRevision: model.revision,
        });
        setContinuousFailed(true);
        if (diagnostic.code === "CONTINUOUS_RENDER_ERROR") {
          // Controlled fallback to Page View — do not force legacy yet.
          return;
        }
        onRenderFailure?.(diagnostic);
      } else {
        setContinuousFailed(false);
      }
      return;
    }

    const pagePlan = engravedPageToOrchestralPagePlan(pagePlans[safePage]!);
    if (!pagePlan) return;
    const diagnostic = renderOrchestralScorePage({
      pagePlan,
      model,
      groups: document.groups,
      notesByStaff,
      container: containerRef.current,
      documentMeasures: document.timeline.measures,
      systemSpacing: ORCHESTRAL_SYSTEM_GAP,
      pageMargins: document.layoutSettings.pageMargins,
      title: document.title,
      composer: document.composer,
    });
    if (diagnostic) {
      logOrchestralDiagnostic({
        ...diagnostic,
        eligibilityReason: diagnostic.eligibilityReason ?? diagnostic.code,
        category: diagnostic.category,
        requestedViewMode: viewState.requestedMode,
        resolvedViewMode: "page",
        pageIndex: safePage,
        pageCount,
        renderRevision: model.revision,
      });
      onRenderFailure?.(diagnostic);
    }
  }, [
    continuousLayout.width,
    document,
    model,
    notesByStaff,
    onRenderFailure,
    pageCount,
    pagePlans,
    resolvedMode,
    safePage,
    systemPlans,
    viewState.requestedMode,
  ]);

  useEffect(() => {
    renderScore();
  }, [renderScore, zoom]);

  useEffect(() => {
    onViewStateChange?.({
      resolvedMode,
      pageIndex: safePage,
      pageCount,
      systemIndex: safeSystem,
      systemCount,
      measureStart: currentSystem?.startMeasureIndex ?? 0,
      measureEnd: currentSystem?.endMeasureIndex ?? 0,
      zoom,
    });
  }, [
    currentSystem?.endMeasureIndex,
    currentSystem?.startMeasureIndex,
    onViewStateChange,
    pageCount,
    resolvedMode,
    safePage,
    safeSystem,
    systemCount,
    zoom,
  ]);

  // Sync system indicator while scrolling Continuous View.
  useEffect(() => {
    if (resolvedMode !== "continuous") return;
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const visible = findClosestSystemAtScrollOffset(
        continuousLayout.systems,
        el.scrollTop,
        el.clientHeight
      );
      if (visible) setSystemIndex(visible.systemIndex);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [continuousLayout.systems, resolvedMode]);

  const goToPage = (next: number) => {
    setPageIndex(clampPageIndex(next, pageCount));
  };

  const goToSystem = (next: number, smooth: boolean) => {
    const clamped = clampSystemIndex(next, systemCount);
    setSystemIndex(clamped);
    const placement = continuousLayout.systems[clamped];
    const el = scrollRef.current;
    if (placement && el) {
      const top = getSystemAnchorOffset(placement, "start", el.clientHeight);
      if (smooth) el.scrollTo({ top, behavior: "smooth" });
      else el.scrollTop = top;
    }
  };

  const jumpToMeasure = (oneBased: number) => {
    const zeroBased = clampMeasureIndex(oneBased - 1, measureCount);
    const system = findContinuousSystemForMeasure(
      continuousLayout.systems,
      zeroBased
    );
    if (!system) {
      logOrchestralDiagnostic(
        createOrchestralDiagnostic(
          "MEASURE_NAVIGATION_OUT_OF_RANGE",
          `Measure ${oneBased} is out of range`,
          [`measureCount=${measureCount}`],
          {
            category: "layout",
            measureIndex: zeroBased,
            requestedViewMode: resolvedMode,
            resolvedViewMode: resolvedMode,
          }
        )
      );
      return;
    }
    if (resolvedMode === "continuous") {
      goToSystem(system.systemIndex, true);
      return;
    }
    const pageResolved = resolveAnchorInPageView({
      anchor: captureViewportAnchor({
        measureIndex: zeroBased,
        measureId: measureIdForIndex(document.timeline.measures, zeroBased),
        systemId: system.systemId,
      }),
      pages: pagePlans,
      measureCount,
    });
    setPageIndex(pageResolved.pageIndex);
    setSystemIndex(system.systemIndex);
  };

  const applyZoom = (next: number) => {
    const anchor = captureCurrentAnchor();
    setNotationZoom(clampOrchestralZoom(next));
    // Restore after zoom via microtask so layout can update.
    queueMicrotask(() => {
      if (resolvedMode === "page") {
        const resolved = resolveAnchorInPageView({
          anchor,
          pages: pagePlans,
          measureCount,
        });
        setPageIndex(resolved.pageIndex);
      } else {
        const resolved = resolveAnchorInContinuousView({
          anchor,
          systems: continuousLayout.systems,
          measureCount,
        });
        if (resolved.system && scrollRef.current) {
          scrollRef.current.scrollTop = resolved.scrollTop;
          setSystemIndex(resolved.system.systemIndex);
        }
      }
    });
  };

  const fitWidth = () => {
    const contentWidth =
      resolvedMode === "continuous"
        ? continuousLayout.width
        : ORCHESTRAL_PAGE_WIDTH;
    const scale = computeFitWidthScale({
      viewportWidth,
      unscaledContentWidth: contentWidth,
      horizontalPadding: 32,
    });
    applyZoom(scale);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (resolvedMode === "page") {
      if (event.key === "PageUp") {
        event.preventDefault();
        goToPage(safePage - 1);
      } else if (event.key === "PageDown") {
        event.preventDefault();
        goToPage(safePage + 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        goToPage(0);
      } else if (event.key === "End") {
        event.preventDefault();
        goToPage(pageCount - 1);
      }
      return;
    }
    if (event.key === "PageUp") {
      event.preventDefault();
      goToSystem(safeSystem - 1, true);
    } else if (event.key === "PageDown") {
      event.preventDefault();
      goToSystem(safeSystem + 1, true);
    } else if (event.key === "Home") {
      event.preventDefault();
      goToSystem(0, true);
    } else if (event.key === "End") {
      event.preventDefault();
      goToSystem(systemCount - 1, true);
    }
  };

  // When toolbar scrollMode changes, restore musical location.
  const prevModeRef = useRef(resolvedMode);
  useEffect(() => {
    if (prevModeRef.current === resolvedMode) return;
    const from = prevModeRef.current;
    prevModeRef.current = resolvedMode;
    const page = pagePlans[safePage];
    const systemFromPage = page?.systems[0];
    const systemFromContinuous = systemPlans[safeSystem];

    // Defer navigation state updates so this effect only syncs external scroll DOM.
    queueMicrotask(() => {
      if (from === "page" && resolvedMode === "continuous" && systemFromPage) {
        const placement = continuousLayout.systems.find(
          (s) => s.systemId === systemFromPage.systemId
        );
        setSystemIndex(systemFromPage.systemIndex);
        if (placement && scrollRef.current) {
          scrollRef.current.scrollTop = placement.y;
        }
      } else if (from === "continuous" && resolvedMode === "page" && systemFromContinuous) {
        const resolved = resolveAnchorInPageView({
          anchor: captureViewportAnchor({
            measureIndex: systemFromContinuous.startMeasureIndex,
            measureId: measureIdForIndex(
              document.timeline.measures,
              systemFromContinuous.startMeasureIndex
            ),
            systemId: systemFromContinuous.systemId,
          }),
          pages: pagePlans,
          measureCount,
        });
        setPageIndex(resolved.pageIndex);
      }
    });
  }, [
    continuousLayout.systems,
    document.timeline.measures,
    measureCount,
    pagePlans,
    resolvedMode,
    safePage,
    safeSystem,
    systemPlans,
  ]);

  const scaledWidth =
    (resolvedMode === "continuous" ? continuousLayout.width : ORCHESTRAL_PAGE_WIDTH) *
    zoom;

  return (
    <div
      ref={rootRef}
      className="flex h-full min-h-[200px] flex-col bg-[#faf6ef]"
      data-renderer="orchestral-score-renderer"
      data-orchestral-view-mode={resolvedMode}
      data-score-view-mode={viewState.requestedMode}
      data-resolved-score-view-mode={resolvedMode}
      data-navigation-mode={resolvedMode === "page" ? "page" : "system"}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e0dbd2] bg-[#f5f0e8] px-3 py-2">
        <div className="min-w-0">
          <h2 className="text-xs font-bold tracking-wide text-[#3d3830]">
            Orchestral Full Score — {timeSignature}
          </h2>
          <p className="truncate text-[10px] text-[#777]">
            {model.staves.length} staves •{" "}
            {resolvedMode === "page" ? "Page View" : "Continuous View"} • read-only
            {viewState.diagnostic ? ` • ${viewState.diagnostic.code}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {resolvedMode === "page" ? (
            <>
              <button
                type="button"
                disabled={!pageNav.canGoPrevious}
                onClick={() => goToPage(0)}
                className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
              >
                «
              </button>
              <button
                type="button"
                disabled={!pageNav.canGoPrevious}
                onClick={() => goToPage(safePage - 1)}
                className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
              >
                ←
              </button>
              <span className="min-w-[3rem] text-center text-[10px] text-[#666]">
                {safePage + 1}/{pageCount}
              </span>
              <button
                type="button"
                disabled={!pageNav.canGoNext}
                onClick={() => goToPage(safePage + 1)}
                className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
              >
                →
              </button>
              <button
                type="button"
                disabled={!pageNav.canGoNext}
                onClick={() => goToPage(pageCount - 1)}
                className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
              >
                »
              </button>
              <input
                type="number"
                min={1}
                max={pageCount}
                value={safePage + 1}
                onChange={(e) => goToPage(Number(e.target.value) - 1)}
                className="w-12 rounded border border-[#d4cfc4] bg-white px-1 py-0.5 text-center text-[10px]"
                aria-label="Page number"
              />
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={safeSystem <= 0}
                onClick={() => goToSystem(safeSystem - 1, true)}
                className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
              >
                ← Sys
              </button>
              <span className="min-w-[4.5rem] text-center text-[10px] text-[#666]">
                Sys {safeSystem + 1}/{systemCount}
                {currentSystem
                  ? ` · m${currentSystem.startMeasureIndex + 1}–${currentSystem.endMeasureIndex + 1}`
                  : ""}
              </span>
              <button
                type="button"
                disabled={safeSystem >= systemCount - 1}
                onClick={() => goToSystem(safeSystem + 1, true)}
                className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
              >
                Sys →
              </button>
              <input
                type="number"
                min={1}
                max={measureCount}
                value={jumpMeasureInput}
                onChange={(e) => setJumpMeasureInput(e.target.value)}
                className="w-12 rounded border border-[#d4cfc4] bg-white px-1 py-0.5 text-center text-[10px]"
                aria-label="Jump to measure"
              />
              <button
                type="button"
                onClick={() => jumpToMeasure(Number(jumpMeasureInput))}
                className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444]"
              >
                Go
              </button>
            </>
          )}

          <span className="mx-1 h-4 w-px bg-[#d4cfc4]" />
          <button
            type="button"
            onClick={() => applyZoom(zoomOut(zoom))}
            className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444]"
          >
            −
          </button>
          <span className="min-w-[2.5rem] text-center font-mono text-[10px] text-[#666]">
            {formatZoomPercent(zoom)}
          </span>
          <button
            type="button"
            onClick={() => applyZoom(zoomIn(zoom))}
            className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444]"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => applyZoom(resetZoom())}
            className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444]"
          >
            100%
          </button>
          <button
            type="button"
            onClick={fitWidth}
            className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444]"
          >
            Fit
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className={`flex min-h-0 flex-1 overflow-auto p-3 ${
          resolvedMode === "page" ? "justify-center" : "justify-start"
        }`}
      >
        <div
          className={
            resolvedMode === "page"
              ? "mx-auto bg-white shadow-sm"
              : "bg-[#f7f3ea]"
          }
          style={{
            width: scaledWidth,
            transformOrigin: "top left",
          }}
        >
          <div
            ref={containerRef}
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: "top left",
              width:
                resolvedMode === "continuous"
                  ? continuousLayout.width
                  : ORCHESTRAL_PAGE_WIDTH,
            }}
            data-orchestral-surface={resolvedMode}
          />
          {resolvedMode === "continuous" &&
            continuousLayout.systems.map((system) => (
              <div
                key={system.systemId}
                data-system-id={system.systemId}
                data-system-index={system.systemIndex}
                data-start-measure={system.startMeasureIndex}
                data-end-measure={system.endMeasureIndex}
                className="pointer-events-none absolute left-0 h-0 w-0 overflow-hidden"
                style={{ top: system.y * zoom }}
                aria-hidden
              />
            ))}
        </div>
      </div>
    </div>
  );
}
