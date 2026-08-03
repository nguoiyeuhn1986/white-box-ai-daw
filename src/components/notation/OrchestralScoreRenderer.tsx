"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { OrchestralRendererHostState } from "@/components/notation/orchestralRendererHostState";
import {
  collectAllRenderNotes,
  totalOrchestralPages,
} from "@/lib/engraving/vexflow/vexflowPageRenderer";
import { VirtualizedContinuousScoreSurface } from "@/components/notation/VirtualizedContinuousScoreSurface";
import { IncrementalPageScoreSurface } from "@/components/notation/IncrementalPageScoreSurface";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { OrchestralRenderPerformanceTracker } from "@/lib/engraving/orchestralRenderPerformance";
import { parseTimeSignature } from "@/lib/notationUtils";
import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import {
  ORCHESTRAL_PAGE_MIN_HEIGHT,
  ORCHESTRAL_PAGE_WIDTH,
  ORCHESTRAL_SYSTEM_GAP,
} from "@/lib/engraving/pageViewLayout";
import {
  buildEngravedSystemPlans,
  engravedPageToOrchestralPagePlan,
  packSystemsIntoPages,
} from "@/lib/engraving/engravedSystemPlan";
import {
  buildContinuousViewLayout,
  findClosestSystemAtScrollOffset,
  findContinuousSystemForMeasure,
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
  ORCHESTRAL_ZOOM_PRESETS,
  clampOrchestralZoom,
  computeFitWidthScale,
  computeScaledContentBox,
  computeScrollCapability,
  resetZoom,
  zoomIn,
  zoomOut,
} from "@/lib/engraving/orchestralZoom";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { useMusicStore } from "@/store/useMusicStore";
import { effectiveScoreLevelFromDocument } from "@/lib/engraving/orchestralEffectiveScoreState";
import { FullScoreSelectionStatus } from "@/components/notation/FullScoreSelectionStatus";
import { FullScoreSelectionOverlay } from "@/components/notation/FullScoreSelectionOverlay";
import {
  applyFullScoreEscapeAction,
  applyFullScorePointerSelect,
  beginFullScoreDragSelectAction,
  buildFullScoreRangeUniverse,
  cancelFullScoreDragSelectAction,
  classifyFullScoreBlockedMutationKey,
  clearFullScoreScrollRequestAction,
  commitFullScoreDragSelectAction,
  getFullScoreInteractionSnapshot,
  isFullScoreBlockedMutationKey,
  isFullScoreClearSelectionKey,
  matchFullScoreCaretNavKey,
  navigateFullScoreCaretAction,
  selectFullScoreEventAtCaretAction,
  reconcileFullScoreSelectionAction,
  setFullScoreRangeUniverse,
  setFullScoreScoreDocumentKey,
  shouldBlockFullScoreDragSelect,
  signalFullScoreReadOnlyMutation,
  subscribeFullScoreInteraction,
  updateFullScoreDragSelectAction,
  resolveFullScoreInputSelectionAuthority,
} from "@/lib/fullScoreInteraction";
import { asNoteId } from "@/types/orchestralScore";
import { resolveOrchestralRendererCapability } from "@/lib/engraving/orchestralRendererCapability";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import {
  accumulateFullScoreChordPitch,
  enterFullScoreInputModeFromAuthority,
  getFullScoreInputUiSnapshot,
  parseFullScorePitchEntryKey,
  setFullScoreInputDuration,
  setFullScoreInputDurationFromNotation,
  setFullScoreInputEntryMode,
} from "@/lib/fullScoreInput";
import { DURATION_KEY_MAP } from "@/lib/scoreEditorShortcuts";
import {
  resolveFullScoreRepitchKeyboardIntent,
  resolveFullScoreVoiceTargetsByOrdinal,
  selectionIsNoteOrChordEdit,
} from "@/lib/fullScoreEdit";
import type { VoiceOrdinal } from "@/lib/notation/voices";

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
    zoomMode: "percentage" | "fitWidth";
    scrollTop: number;
    scrollHeight: number;
    canScrollY: boolean;
    canScrollX: boolean;
  }) => void;
  onPerformanceSample?: (
    metrics: import("@/lib/engraving/orchestralRenderPerformance").OrchestralRenderPerformanceMetrics
  ) => void;
  performanceScenario?: import("@/lib/engraving/orchestralRenderPerformance").OrchestralPerfScenarioId;
};

export function OrchestralScoreRenderer({
  hostState,
  onRenderFailure,
  onViewStateChange,
  onPerformanceSample,
  performanceScenario = "unspecified",
}: OrchestralScoreRendererProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const sharedSystemCache = getSharedOrchestralSystemRenderCache();
  const [performanceTracker] = useState(
    () => new OrchestralRenderPerformanceTracker()
  );
  const spaceHeldRef = useRef(false);
  const panRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
  } | null>(null);

  const [pageIndex, setPageIndex] = useState(0);
  const [systemIndex, setSystemIndex] = useState(0);
  const [continuousFailed, setContinuousFailed] = useState(false);
  const [jumpMeasureInput, setJumpMeasureInput] = useState("1");
  const [viewportWidth, setViewportWidth] = useState(ORCHESTRAL_PAGE_WIDTH);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [pageContentHeight, setPageContentHeight] = useState(ORCHESTRAL_PAGE_MIN_HEIGHT);
  const [zoomModeKind, setZoomModeKind] = useState<"percentage" | "fitWidth">("percentage");
  const [scrollMetrics, setScrollMetrics] = useState({
    scrollTop: 0,
    scrollLeft: 0,
    scrollWidth: 0,
    scrollHeight: 0,
    clientWidth: 0,
    clientHeight: 0,
  });
  const [isPanning, setIsPanning] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);

  const { scrollMode, pitchMode } = useScoreEditorView();
  const notationZoom = useMusicStore((s) => s.notationZoom);
  const musicalHistoryLength = useMusicStore((s) => s.historyPast.length);
  const setNotationZoom = useMusicStore((s) => s.setNotationZoom);
  const { model, document, notesByStaff, canonicalNoteCount } = hostState;
  const renderedNoteCount = useMemo(
    () => collectAllRenderNotes(notesByStaff).length,
    [notesByStaff]
  );
  const renderedRestStaffCount = useMemo(
    () => model.staves.filter((staff) => (notesByStaff.get(staff.staffId)?.length ?? 0) === 0).length,
    [model.staves, notesByStaff]
  );
  const rendererCapability = resolveOrchestralRendererCapability({
    canNavigate: true,
    canSelect: true,
    canInputNotes: true,
    canEdit: false,
  });

  // Musical edits change render revisions, not score identity. Selection/caret
  // reconciliation handles changed entities without treating each edit as a new document.
  const scoreDocumentKey = String(document.id);

  useEffect(() => {
    setFullScoreScoreDocumentKey(scoreDocumentKey);
  }, [scoreDocumentKey]);

  useEffect(() => {
    const noteIds = collectAllRenderNotes(notesByStaff).map((note) =>
      asNoteId(note.id)
    );
    reconcileFullScoreSelectionAction({ noteIds });
  }, [notesByStaff, model.revision]);

  const viewState = useMemo(
    () =>
      resolveOrchestralViewState({
        requestedViewMode: scrollMode,
        useOrchestral: true,
        pitchMode,
        layoutMode: "fullScore",
        continuousFailed,
      }),
    [continuousFailed, pitchMode, scrollMode]
  );
  const resolvedMode = viewState.resolvedMode;

  useEffect(() => {
    performanceTracker.setScenario(performanceScenario);
  }, [performanceScenario, performanceTracker]);

  const timeSignature = useMemo(() => {
    const fromDoc = effectiveScoreLevelFromDocument(document)?.timeSignature;
    if (fromDoc) return fromDoc;
    // Prefer last applicable measure-0 event, not first in sort order.
    let last: string | undefined;
    for (const entry of model.scoreEvents) {
      if (entry.event.type === "timeSignature") {
        last = `${entry.event.payload.numerator}/${entry.event.payload.denominator}`;
      }
    }
    return last ?? "4/4";
  }, [document, model.scoreEvents]);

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
    () => {
      const visibleStaffIds = new Set(model.staves.map((staff) => staff.staffId));
      const visibleGroups = document.groups
        .map((group) => ({
          ...group,
          staffIds: group.staffIds.filter((staffId) => visibleStaffIds.has(staffId)),
        }))
        .filter((group) => group.staffIds.length >= 2);

      return buildEngravedSystemPlans({
        measureCount,
        measures: document.timeline.measures,
        allNotes,
        measureBeats,
        renderStaves: model.staves,
        groups: visibleGroups,
      });
    },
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

  useEffect(() => {
    setFullScoreRangeUniverse(
      buildFullScoreRangeUniverse({
        model,
        document,
        notesByStaff,
        documentMeasures: document.timeline.measures,
        systemPlans,
        measureBeats,
        pagePlans,
      })
    );
  }, [
    document,
    document.timeline.measures,
    measureBeats,
    model,
    notesByStaff,
    pagePlans,
    systemPlans,
  ]);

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

  const unscaledWidth =
    resolvedMode === "continuous" ? continuousLayout.width : ORCHESTRAL_PAGE_WIDTH;
  const unscaledHeight =
    resolvedMode === "continuous"
      ? continuousLayout.contentHeight
      : pageContentHeight;

  const zoom = useMemo(() => {
    if (zoomModeKind === "fitWidth") {
      return computeFitWidthScale({
        viewportWidth,
        unscaledContentWidth: unscaledWidth,
        horizontalPadding: 32,
      });
    }
    return clampOrchestralZoom(notationZoom);
  }, [notationZoom, unscaledWidth, viewportWidth, zoomModeKind]);

  const { scaledWidth, scaledHeight } = useMemo(
    () =>
      computeScaledContentBox({
        unscaledWidth,
        unscaledHeight,
        scale: zoom,
      }),
    [unscaledHeight, unscaledWidth, zoom]
  );

  const { canScrollX, canScrollY } = useMemo(
    () =>
      computeScrollCapability({
        viewportWidth: scrollMetrics.clientWidth || viewportWidth,
        viewportHeight: scrollMetrics.clientHeight || viewportHeight,
        scrollWidth: scrollMetrics.scrollWidth || scaledWidth,
        scrollHeight: scrollMetrics.scrollHeight || scaledHeight,
      }),
    [
      scaledHeight,
      scaledWidth,
      scrollMetrics.clientHeight,
      scrollMetrics.clientWidth,
      scrollMetrics.scrollHeight,
      scrollMetrics.scrollWidth,
      viewportHeight,
      viewportWidth,
    ]
  );

  // Fit Width stays reactive to viewport resize.
  useEffect(() => {
    if (zoomModeKind !== "fitWidth") return;
    const next = computeFitWidthScale({
      viewportWidth,
      unscaledContentWidth: unscaledWidth,
      horizontalPadding: 32,
    });
    if (Math.abs(next - notationZoom) > 0.005) {
      queueMicrotask(() => setNotationZoom(next));
    }
  }, [notationZoom, setNotationZoom, unscaledWidth, viewportWidth, zoomModeKind]);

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
    const scrollTop = viewportRef.current?.scrollTop ?? 0;
    const vh = viewportRef.current?.clientHeight ?? 400;
    const visible =
      findClosestSystemAtScrollOffset(
        continuousLayout.systems,
        scrollTop / Math.max(zoom, 0.01),
        vh / Math.max(zoom, 0.01)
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
    zoom,
  ]);

  const restoreAnchorAfterZoom = useCallback(
    (anchor: ReturnType<typeof captureViewportAnchor>) => {
      requestAnimationFrame(() => {
        const viewport = viewportRef.current;
        if (!viewport) {
          logOrchestralDiagnostic(
            createOrchestralDiagnostic(
              "VIEWPORT_ANCHOR_RESTORE_FAILED",
              "Orchestral viewport missing during anchor restore",
              undefined,
              { category: "layout", resolvedViewMode: resolvedMode }
            )
          );
          return;
        }
        if (resolvedMode === "page") {
          const resolved = resolveAnchorInPageView({
            anchor,
            pages: pagePlans,
            measureCount,
          });
          setPageIndex(resolved.pageIndex);
          return;
        }
        const resolved = resolveAnchorInContinuousView({
          anchor,
          systems: continuousLayout.systems,
          measureCount,
        });
        if (resolved.system) {
          setSystemIndex(resolved.system.systemIndex);
          viewport.scrollTop = resolved.system.y * zoom;
        }
      });
    },
    [continuousLayout.systems, measureCount, pagePlans, resolvedMode, zoom]
  );

  useEffect(() => {
    const node = viewportRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      if (Number.isFinite(box.width)) setViewportWidth(Math.floor(box.width));
      if (Number.isFinite(box.height)) setViewportHeight(Math.floor(box.height));
    });
    observer.observe(node);
    setViewportWidth(Math.floor(node.clientWidth || ORCHESTRAL_PAGE_WIDTH));
    setViewportHeight(Math.floor(node.clientHeight || 600));
    return () => observer.disconnect();
  }, [resolvedMode]);

  const refreshScrollMetrics = useCallback(() => {
    const node = viewportRef.current;
    if (!node) return;
    setScrollMetrics((prev) => {
      const next = {
        scrollTop: node.scrollTop,
        scrollLeft: node.scrollLeft,
        scrollWidth: node.scrollWidth,
        scrollHeight: node.scrollHeight,
        clientWidth: node.clientWidth,
        clientHeight: node.clientHeight,
      };
      if (
        prev.scrollTop === next.scrollTop &&
        prev.scrollLeft === next.scrollLeft &&
        prev.scrollWidth === next.scrollWidth &&
        prev.scrollHeight === next.scrollHeight &&
        prev.clientWidth === next.clientWidth &&
        prev.clientHeight === next.clientHeight
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const clearContinuousFailed = useCallback(() => {
    setContinuousFailed((prev) => (prev ? false : prev));
  }, []);

  const handleContinuousDiagnostic = useCallback(
    (diagnostic: import("@/lib/engraving/vexflow/vexflowDiagnostics").OrchestralRenderDiagnostic) => {
      logOrchestralDiagnostic({
        ...diagnostic,
        requestedViewMode: "continuous",
        resolvedViewMode: "continuous",
        renderRevision: model.revision,
      });
      setContinuousFailed(true);
      if (diagnostic.code !== "CONTINUOUS_RENDER_ERROR") {
        onRenderFailure?.(diagnostic);
      }
    },
    [model.revision, onRenderFailure]
  );

  const handlePageDiagnostic = useCallback(
    (diagnostic: import("@/lib/engraving/vexflow/vexflowDiagnostics").OrchestralRenderDiagnostic) => {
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
    },
    [
      model.revision,
      onRenderFailure,
      pageCount,
      safePage,
      viewState.requestedMode,
    ]
  );

  const handlePageHeightChange = useCallback(
    (height: number) => {
      setPageContentHeight((prev) => (prev === height ? prev : height));
      requestAnimationFrame(refreshScrollMetrics);
    },
    [refreshScrollMetrics]
  );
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
      zoomMode: zoomModeKind,
      scrollTop: scrollMetrics.scrollTop,
      scrollHeight: scrollMetrics.scrollHeight || scaledHeight,
      canScrollY,
      canScrollX,
    });
  }, [
    canScrollX,
    canScrollY,
    currentSystem?.endMeasureIndex,
    currentSystem?.startMeasureIndex,
    onViewStateChange,
    pageCount,
    resolvedMode,
    safePage,
    safeSystem,
    scaledHeight,
    scrollMetrics.scrollHeight,
    scrollMetrics.scrollTop,
    systemCount,
    zoom,
    zoomModeKind,
  ]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onScroll = () => {
      refreshScrollMetrics();
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    refreshScrollMetrics();
    return () => el.removeEventListener("scroll", onScroll);
  }, [refreshScrollMetrics, resolvedMode]);

  // Diagnose non-scrollable continuous content after layout.
  useEffect(() => {
    if (resolvedMode !== "continuous") return;
    if (scaledHeight <= viewportHeight + 2) return;
    if (canScrollY) return;
    logOrchestralDiagnostic(
      createOrchestralDiagnostic(
        "ORCHESTRAL_VIEWPORT_NOT_SCROLLABLE",
        "Continuous content exceeds viewport but canScrollY is false",
        [
          `scaledHeight=${scaledHeight}`,
          `viewportHeight=${viewportHeight}`,
          `scrollHeight=${scrollMetrics.scrollHeight}`,
        ],
        { category: "layout", resolvedViewMode: "continuous", zoom }
      )
    );
  }, [
    canScrollY,
    resolvedMode,
    scaledHeight,
    scrollMetrics.scrollHeight,
    viewportHeight,
    zoom,
  ]);

  const goToPage = (next: number) => {
    setPageIndex(clampPageIndex(next, pageCount));
  };

  const goToSystem = (next: number, smooth: boolean) => {
    const clamped = clampSystemIndex(next, systemCount);
    setSystemIndex(clamped);
    const placement = continuousLayout.systems[clamped];
    const el = viewportRef.current;
    if (placement && el) {
      const top = placement.y * zoom;
      if (smooth) el.scrollTo({ top, behavior: "smooth" });
      else el.scrollTop = top;
    }
  };

  const honorCaretScrollRequest = useCallback(
    (systemId: string) => {
      if (resolvedMode === "page") {
        const pageIdx = pagePlans.findIndex((page) =>
          page.systems.some((s) => String(s.systemId) === systemId)
        );
        if (pageIdx >= 0) {
          setPageIndex(clampPageIndex(pageIdx, pageCount));
        }
        const systemIdx = systemPlans.findIndex(
          (s) => String(s.systemId) === systemId
        );
        if (systemIdx >= 0) setSystemIndex(systemIdx);
        return;
      }
      const systemIdx = continuousLayout.systems.findIndex(
        (s) => String(s.systemId) === systemId
      );
      if (systemIdx < 0) return;
      setSystemIndex(clampSystemIndex(systemIdx, systemCount));
      const placement = continuousLayout.systems[systemIdx];
      const el = viewportRef.current;
      if (placement && el) {
        el.scrollTo({ top: placement.y * zoom, behavior: "smooth" });
      }
    },
    [
      continuousLayout.systems,
      pageCount,
      pagePlans,
      resolvedMode,
      systemCount,
      systemPlans,
      zoom,
    ]
  );

  useEffect(() => {
    return subscribeFullScoreInteraction(() => {
      const req = getFullScoreInteractionSnapshot().scrollRequest;
      if (!req) return;
      honorCaretScrollRequest(String(req.systemId));
      clearFullScoreScrollRequestAction();
    });
  }, [honorCaretScrollRequest]);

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

  const applyZoomValue = (next: number, mode: "percentage" | "fitWidth" = "percentage") => {
    const anchor = captureCurrentAnchor();
    const clamped = clampOrchestralZoom(next);
    setZoomModeKind(mode);
    setNotationZoom(clamped);
    restoreAnchorAfterZoom(anchor);
  };

  const fitWidth = () => {
    if (viewportWidth <= 0) {
      logOrchestralDiagnostic(
        createOrchestralDiagnostic(
          "FIT_WIDTH_VIEWPORT_UNAVAILABLE",
          "Fit Width requires a measurable orchestral viewport",
          undefined,
          { category: "layout", resolvedViewMode: resolvedMode }
        )
      );
      return;
    }
    const scale = computeFitWidthScale({
      viewportWidth,
      unscaledContentWidth: unscaledWidth,
      horizontalPadding: 32,
    });
    applyZoomValue(scale, "fitWidth");
  };

  const isInteractiveTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(
      target.closest("button, input, select, textarea, a, [role='button']")
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isInteractiveTarget(event.target)) return;
    if (event.defaultPrevented) return;
    if ((event.ctrlKey || event.metaKey) && event.altKey) {
      const ordinal = Number(
        event.code.startsWith("Digit") ? event.code.slice(5) : event.key
      );
      if (ordinal >= 1 && ordinal <= 4) {
        const interaction = getFullScoreInteractionSnapshot();
        const resolved = resolveFullScoreVoiceTargetsByOrdinal({
          selection: interaction.selection,
          document,
          ordinal: ordinal as VoiceOrdinal,
        });
        if (resolved.ok) {
          useMusicStore
            .getState()
            .reassignFullScoreSelectionVoice(
              resolved.targetVoiceByInstrumentId
            );
        }
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    const plainKey = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (plainKey && event.key.toLowerCase() === "n") {
      const interaction = getFullScoreInteractionSnapshot();
      enterFullScoreInputModeFromAuthority({
        authority: resolveFullScoreInputSelectionAuthority(interaction),
        caret: interaction.caret,
        document,
      });
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const inputUi = getFullScoreInputUiSnapshot();
    const hasEditableNoteSelection = selectionIsNoteOrChordEdit(
      getFullScoreInteractionSnapshot().selection
    );
    if (
      (event.key === "Delete" || event.key === "Backspace") &&
      inputUi.interactionMode !== "input" &&
      hasEditableNoteSelection
    ) {
      useMusicStore.getState().deleteFullScoreSelection();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const repitchIntent = resolveFullScoreRepitchKeyboardIntent(event);
    if (
      repitchIntent &&
      inputUi.interactionMode !== "input" &&
      hasEditableNoteSelection
    ) {
      useMusicStore
        .getState()
        .transposeFullScoreSelection(repitchIntent.interval);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (plainKey && inputUi.interactionMode === "input") {
      const lower = event.key.toLowerCase();
      if (lower === "c" && event.key.length === 1) {
        setFullScoreInputEntryMode(
          inputUi.session.mode === "chord" ? "note" : "chord"
        );
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key === ".") {
        setFullScoreInputDuration({
          base: inputUi.session.duration.base,
          dots: inputUi.session.duration.dots === 0 ? 1 : 0,
        });
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const notationDuration = DURATION_KEY_MAP[event.key];
      if (notationDuration) {
        setFullScoreInputDurationFromNotation(notationDuration);
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key === "Enter" && inputUi.session.mode === "chord") {
        useMusicStore.getState().commitFullScoreChordFromInput();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key.toLowerCase() === "r") {
        useMusicStore.getState().insertFullScoreRestFromInput();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const pitch = parseFullScorePitchEntryKey(event.key, inputUi.pitchOctave);
      if (pitch) {
        if (inputUi.session.mode === "chord") {
          accumulateFullScoreChordPitch(pitch);
        } else {
          useMusicStore.getState().insertFullScoreNoteFromInput(pitch);
        }
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if (isFullScoreClearSelectionKey(event)) {
      applyFullScoreEscapeAction();
      event.preventDefault();
      return;
    }
    if (isFullScoreBlockedMutationKey(event)) {
      // Full Score is read-only — never mutate; restrained status indication.
      const kind = classifyFullScoreBlockedMutationKey(event) ?? "other";
      signalFullScoreReadOnlyMutation(kind);
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    if (event.code === "Space" && !isInteractiveTarget(event.target)) {
      spaceHeldRef.current = true;
      setSpaceHeld(true);
      event.preventDefault();
    }

    const meta = event.ctrlKey || event.metaKey;
    if (meta && (event.key === "=" || event.key === "+")) {
      event.preventDefault();
      applyZoomValue(zoomIn(zoom));
      return;
    }
    if (meta && event.key === "-") {
      event.preventDefault();
      applyZoomValue(zoomOut(zoom));
      return;
    }
    if (meta && event.key === "0") {
      event.preventDefault();
      applyZoomValue(resetZoom());
      return;
    }

    if (event.key === "Enter" && selectFullScoreEventAtCaretAction()) {
      event.preventDefault();
      return;
    }

    const caretCommand = matchFullScoreCaretNavKey(event);
    if (caretCommand) {
      const snap = getFullScoreInteractionSnapshot();
      const canNavigateCaret =
        Boolean(snap.caret) || snap.selection.selectedEntities.length > 0;
      if (canNavigateCaret) {
        event.preventDefault();
        navigateFullScoreCaretAction(caretCommand, {
          shiftKey: event.shiftKey,
        });
        return;
      }
    }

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

  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.code === "Space") {
      spaceHeldRef.current = false;
      setSpaceHeld(false);
    }
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (isInteractiveTarget(event.target)) return;
    const allowPan =
      event.button === 1 || (event.button === 0 && spaceHeldRef.current);
    if (
      shouldBlockFullScoreDragSelect({
        button: event.button,
        spaceHeld: spaceHeldRef.current,
      }) ||
      allowPan
    ) {
      if (!allowPan) return;
      const viewport = viewportRef.current;
      if (!viewport) {
        logOrchestralDiagnostic(
          createOrchestralDiagnostic(
            "PAN_POINTER_CAPTURE_FAILED",
            "Viewport missing for pan",
            undefined,
            { category: "layout" }
          )
        );
        return;
      }
      event.preventDefault();
      viewport.setPointerCapture(event.pointerId);
      panRef.current = {
        active: true,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originLeft: viewport.scrollLeft,
        originTop: viewport.scrollTop,
      };
      setIsPanning(true);
      cancelFullScoreDragSelectAction();
      return;
    }

    // Read-only note/chord/range selection (Phase 3B.3–3B.4).
    if (event.button !== 0) return;
    const content = viewportRef.current?.querySelector(
      "[data-orchestral-scaled-content='true']"
    ) as HTMLElement | null;
    if (!content) return;
    const rect = content.getBoundingClientRect();
    const scale = Math.max(zoom, 0.01);
    const x = (event.clientX - rect.left) / scale;
    const y = (event.clientY - rect.top) / scale;

    // Shift-click commits immediately as range extension / selection.
    if (event.shiftKey) {
      applyFullScorePointerSelect({
        x,
        y,
        additive: event.ctrlKey || event.metaKey,
        detail: event.detail,
        shiftKey: true,
      });
      return;
    }

    beginFullScoreDragSelectAction({
      pointerId: event.pointerId,
      x,
      y,
      clientX: event.clientX,
      clientY: event.clientY,
    });
    viewportRef.current?.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const viewport = viewportRef.current;
    if (pan?.active && viewport && pan.pointerId === event.pointerId) {
      event.preventDefault();
      viewport.scrollLeft = pan.originLeft - (event.clientX - pan.startX);
      viewport.scrollTop = pan.originTop - (event.clientY - pan.startY);
      return;
    }

    const content = viewport?.querySelector(
      "[data-orchestral-scaled-content='true']"
    ) as HTMLElement | null;
    if (!content) return;
    const rect = content.getBoundingClientRect();
    const scale = Math.max(zoom, 0.01);
    updateFullScoreDragSelectAction({
      x: (event.clientX - rect.left) / scale,
      y: (event.clientY - rect.top) / scale,
      clientX: event.clientX,
      clientY: event.clientY,
    });
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const viewport = viewportRef.current;
    if (pan?.active && pan.pointerId === event.pointerId) {
      if (viewport?.hasPointerCapture(event.pointerId)) {
        viewport.releasePointerCapture(event.pointerId);
      }
      panRef.current = null;
      setIsPanning(false);
      return;
    }

    // Shift-click is committed once on pointer-down so its anchor remains the
    // pre-click semantic selection. Re-applying on pointer-up can collapse a
    // cross-staff range to the focus staff after the first commit replaces it.
    if (event.shiftKey) return;

    // Commit drag-select or fall back to click selection.
    const content = viewport?.querySelector(
      "[data-orchestral-scaled-content='true']"
    ) as HTMLElement | null;
    if (content) {
      const rect = content.getBoundingClientRect();
      const scale = Math.max(zoom, 0.01);
      commitFullScoreDragSelectAction({
        x: (event.clientX - rect.left) / scale,
        y: (event.clientY - rect.top) / scale,
        additive: event.ctrlKey || event.metaKey,
        detail: event.detail,
        shiftKey: event.shiftKey,
      });
    } else {
      cancelFullScoreDragSelectAction();
    }
    if (viewport?.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId);
    }
  };

  const prevModeRef = useRef(resolvedMode);
  useEffect(() => {
    if (prevModeRef.current === resolvedMode) return;
    const from = prevModeRef.current;
    prevModeRef.current = resolvedMode;
    const page = pagePlans[safePage];
    const systemFromPage = page?.systems[0];
    const systemFromContinuous = systemPlans[safeSystem];

    queueMicrotask(() => {
      if (from === "page" && resolvedMode === "continuous" && systemFromPage) {
        setSystemIndex(systemFromPage.systemIndex);
        const placement = continuousLayout.systems.find(
          (s) => s.systemId === systemFromPage.systemId
        );
        if (placement && viewportRef.current) {
          viewportRef.current.scrollTop = placement.y * zoom;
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
    zoom,
  ]);

  const zoomPercent = Math.round(zoom * 100);
  const zoomPresetValues = ORCHESTRAL_ZOOM_PRESETS.map((p) => Math.round(p * 100));

  return (
    <div
      ref={rootRef}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#faf6ef]"
      data-renderer="orchestral-score-renderer"
      data-orchestral-view-mode={resolvedMode}
      data-score-view-mode={viewState.requestedMode}
      data-resolved-score-view-mode={resolvedMode}
      data-navigation-mode={resolvedMode === "page" ? "page" : "system"}
      data-orchestral-zoom-percent={String(zoomPercent)}
      data-orchestral-zoom-mode={zoomModeKind}
      data-canonical-measure-count={String(measureCount)}
      data-canonical-note-count={String(canonicalNoteCount)}
      data-edit-revision={String(getCurrentPartPilotEditRevision())}
      data-musical-history-length={String(musicalHistoryLength)}
      data-rendered-note-count={String(renderedNoteCount)}
      data-rendered-rest-staff-count={String(renderedRestStaffCount)}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#e0dbd2] bg-[#f5f0e8] px-3 py-2">
        <div className="min-w-0">
          <h2 className="text-xs font-bold tracking-wide text-[#3d3830]">
            Orchestral Full Score — {timeSignature}
          </h2>
          <p className="truncate text-[10px] text-[#777]">
            {model.staves.length} staves •{" "}
            {resolvedMode === "page" ? "Page View" : "Continuous View"} • {rendererCapability}
            <span className="ml-2 text-[#999]">Hold Space + drag to pan</span>
          </p>
          <span className="text-[10px] text-[#777]" data-renderer-capability-label={rendererCapability}>
            Capability: {rendererCapability}
          </span>
          <FullScoreSelectionStatus />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {resolvedMode === "page" ? (
            <>
              <button type="button" disabled={!pageNav.canGoPrevious} onClick={() => goToPage(0)} className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40" title="First page">«</button>
              <button type="button" disabled={!pageNav.canGoPrevious} onClick={() => goToPage(safePage - 1)} className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40" title="Previous page">←</button>
              <span className="min-w-[3rem] text-center text-[10px] text-[#666]">{safePage + 1}/{pageCount}</span>
              <button type="button" disabled={!pageNav.canGoNext} onClick={() => goToPage(safePage + 1)} className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40" title="Next page">→</button>
              <button type="button" disabled={!pageNav.canGoNext} onClick={() => goToPage(pageCount - 1)} className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40" title="Last page">»</button>
              <input type="number" min={1} max={pageCount} value={safePage + 1} onChange={(e) => goToPage(Number(e.target.value) - 1)} className="w-12 rounded border border-[#d4cfc4] bg-white px-1 py-0.5 text-center text-[10px]" aria-label="Page number" />
            </>
          ) : (
            <>
              <button type="button" disabled={safeSystem <= 0} onClick={() => goToSystem(safeSystem - 1, true)} className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40" title="Previous system">← Sys</button>
              <span className="min-w-[4.5rem] text-center text-[10px] text-[#666]">
                Sys {safeSystem + 1}/{systemCount}
                {currentSystem ? ` · m${currentSystem.startMeasureIndex + 1}–${currentSystem.endMeasureIndex + 1}` : ""}
              </span>
              <button type="button" disabled={safeSystem >= systemCount - 1} onClick={() => goToSystem(safeSystem + 1, true)} className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40" title="Next system">Sys →</button>
              <input type="number" min={1} max={measureCount} value={jumpMeasureInput} onChange={(e) => setJumpMeasureInput(e.target.value)} className="w-12 rounded border border-[#d4cfc4] bg-white px-1 py-0.5 text-center text-[10px]" aria-label="Jump to measure" />
              <button type="button" onClick={() => jumpToMeasure(Number(jumpMeasureInput))} className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444]" title="Jump to measure">Go</button>
            </>
          )}

          <span className="mx-1 h-4 w-px bg-[#d4cfc4]" />

          <div
            className="flex items-center gap-1 rounded border border-[#c9c2b4] bg-white px-1 py-0.5"
            role="group"
            aria-label="Orchestral zoom"
            data-orchestral-zoom-controls="true"
          >
            <button
              type="button"
              title="Zoom out"
              aria-label="Zoom out"
              onClick={() => applyZoomValue(zoomOut(zoom))}
              className="flex h-6 w-6 items-center justify-center rounded text-[12px] font-bold text-[#333] hover:bg-[#f0ebe3]"
            >
              −
            </button>
            <select
              aria-label="Zoom percentage"
              title="Zoom percentage"
              value={String(zoomPercent)}
              onChange={(e) => applyZoomValue(Number(e.target.value) / 100)}
              className="h-6 min-w-[4.25rem] rounded border border-[#ddd] bg-[#faf6ef] px-1 font-mono text-[10px] text-[#333]"
            >
              {!zoomPresetValues.includes(zoomPercent) ? (
                <option value={zoomPercent}>{zoomPercent}%</option>
              ) : null}
              {ORCHESTRAL_ZOOM_PRESETS.map((preset) => (
                <option key={preset} value={Math.round(preset * 100)}>
                  {Math.round(preset * 100)}%
                </option>
              ))}
            </select>
            <button
              type="button"
              title="Zoom in"
              aria-label="Zoom in"
              onClick={() => applyZoomValue(zoomIn(zoom))}
              className="flex h-6 w-6 items-center justify-center rounded text-[12px] font-bold text-[#333] hover:bg-[#f0ebe3]"
            >
              +
            </button>
            <button
              type="button"
              title="Reset zoom to 100%"
              aria-label="Reset zoom to 100 percent"
              onClick={() => applyZoomValue(resetZoom())}
              className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#444] hover:bg-[#f0ebe3]"
            >
              Reset
            </button>
            <button
              type="button"
              title="Fit width"
              aria-label="Fit width"
              onClick={fitWidth}
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold hover:bg-[#f0ebe3] ${
                zoomModeKind === "fitWidth" ? "bg-[#333] text-white" : "text-[#444]"
              }`}
            >
              Fit Width
            </button>
          </div>
        </div>
      </div>

      <div
        ref={viewportRef}
        data-orchestral-viewport="true"
        data-scroll-mode={resolvedMode}
        data-can-scroll-x={canScrollX ? "true" : "false"}
        data-can-scroll-y={canScrollY ? "true" : "false"}
        className={`orchestral-viewport min-h-0 min-w-0 flex-1 ${
          resolvedMode === "page" ? "flex justify-center" : ""
        } ${isPanning ? "cursor-grabbing" : spaceHeld ? "cursor-grab" : ""}`}
        style={{
          overflowX: "auto",
          overflowY: "auto",
          overscrollBehavior: "contain",
          position: "relative",
          width: "100%",
          height: "100%",
          padding: 12,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
      >
        <div
          data-orchestral-scaled-content="true"
          className={
            resolvedMode === "page"
              ? "relative bg-white shadow-sm"
              : "relative bg-[#f7f3ea]"
          }
          style={{
            width: scaledWidth,
            height: scaledHeight,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: unscaledWidth,
              height: unscaledHeight,
              transform: `scale(${zoom})`,
              transformOrigin: "top left",
            }}
          >
            {resolvedMode === "page" ? (
              <IncrementalPageScoreSurface
                pagePlans={pagePlans}
                pageIndex={safePage}
                model={model}
                notesByStaff={notesByStaff}
                documentMeasures={document.timeline.measures}
                pageMargins={document.layoutSettings.pageMargins}
                title={document.title}
                composer={document.composer}
                zoom={zoom}
                renderRevision={model.revision}
                systemCache={sharedSystemCache}
                expressiveMarks={document.expressiveMarks ?? null}
                performanceMarks={document.performanceMarks ?? null}
                performanceTracker={performanceTracker}
                onPerformanceSample={onPerformanceSample}
                onPageHeightChange={handlePageHeightChange}
                onDiagnostic={handlePageDiagnostic}
              />
            ) : (
              <VirtualizedContinuousScoreSurface
                layout={continuousLayout}
                systemPlans={systemPlans}
                model={model}
                notesByStaff={notesByStaff}
                documentMeasures={document.timeline.measures}
                pageMargins={document.layoutSettings.pageMargins}
                title={document.title}
                composer={document.composer}
                zoom={zoom}
                viewportRef={viewportRef}
                expressiveMarks={document.expressiveMarks ?? null}
                performanceMarks={document.performanceMarks ?? null}
                renderRevision={model.revision}
                systemCache={sharedSystemCache}
                performanceTracker={performanceTracker}
                onPerformanceSample={onPerformanceSample}
                onVisibleSystemChange={setSystemIndex}
                onScrollMetrics={refreshScrollMetrics}
                onDiagnostic={handleContinuousDiagnostic}
                onPaintComplete={clearContinuousFailed}
              />
            )}
            <FullScoreSelectionOverlay
              width={unscaledWidth}
              height={unscaledHeight}
              zoom={zoom}
              viewMode={resolvedMode === "page" ? "page" : "continuous"}
            />
          </div>
        </div>
      </div>

      <style>{`
        [data-orchestral-viewport="true"] {
          scrollbar-width: thin;
          scrollbar-color: #8a8378 #e8e2d6;
        }
        [data-orchestral-viewport="true"]::-webkit-scrollbar {
          width: 12px;
          height: 12px;
        }
        [data-orchestral-viewport="true"]::-webkit-scrollbar-thumb {
          background: #8a8378;
          border-radius: 6px;
          border: 2px solid #e8e2d6;
        }
        [data-orchestral-viewport="true"]::-webkit-scrollbar-track {
          background: #e8e2d6;
        }
      `}</style>
    </div>
  );
}
