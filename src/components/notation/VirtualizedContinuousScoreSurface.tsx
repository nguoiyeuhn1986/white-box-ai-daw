"use client";

import {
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
import { renderOrchestralContinuousSystem } from "@/lib/engraving/vexflow/vexflowContinuousSystemRenderer";
import type { OrchestralRenderDiagnostic } from "@/lib/engraving/vexflow/vexflowDiagnostics";
import { resolveOrchestralTimeSignature } from "@/lib/engraving/vexflow/vexflowPageRenderer";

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
  overscan?: number;
  onDiagnostic?: (diagnostic: OrchestralRenderDiagnostic) => void;
  onPaintComplete?: () => void;
  onVisibleSystemChange?: (systemIndex: number) => void;
  onScrollMetrics?: () => void;
};

/**
 * Continuous View surface: full logical height, per-system SVG slots,
 * mount visible + overscan only. No giant all-score SVG. No cache (2E.2).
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
  overscan = DEFAULT_SYSTEM_OVERSCAN,
  onDiagnostic,
  onPaintComplete,
  onVisibleSystemChange,
  onScrollMetrics,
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
  const plansById = useMemo(() => {
    const map = new Map<string, EngravedSystemPlan>();
    for (const plan of systemPlans) {
      map.set(plan.systemId, plan);
    }
    return map;
  }, [systemPlans]);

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

  // Engrave only mounted slots (no cache in 2E.2 — redraw when window/revision changes).
  useLayoutEffect(() => {
    let failed: OrchestralRenderDiagnostic | null = null;

    for (const placement of mountedPlacements) {
      const engraved = plansById.get(placement.systemId);
      const host = slotRefs.current.get(placement.systemId);
      if (!engraved || !host) continue;

      const diagnostic = renderOrchestralContinuousSystem({
        engraved,
        placement,
        model,
        notesByStaff,
        documentMeasures,
        container: host,
        layoutWidth: layout.width,
        pageMargins,
        timeSignature,
      });
      if (diagnostic && !failed) {
        failed = diagnostic;
      }
    }

    if (failed) onDiagnostic?.(failed);
    else onPaintComplete?.();
  }, [
    documentMeasures,
    layout.width,
    model,
    mountedPlacements,
    notesByStaff,
    onDiagnostic,
    onPaintComplete,
    pageMargins,
    plansById,
    renderRevision,
    timeSignature,
  ]);

  const setSlotRef = (systemId: string, node: HTMLDivElement | null) => {
    if (node) slotRefs.current.set(systemId, node);
    else slotRefs.current.delete(systemId);
  };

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
        ref={(node) => setSlotRef(placement.systemId, node)}
        data-system-svg-host="true"
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
}
