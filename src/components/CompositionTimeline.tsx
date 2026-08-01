"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { parseTimeSignature, getMeasureCount } from "@/lib/notationUtils";
import {
  buildCompositionTimelineModel,
  measureWidthPx,
  timelineContentWidth,
} from "@/lib/compositionTimelineView";
import {
  setTimelineLoopRegion,
  setTimelineScrollMeasure,
  setTimelineSelectionRange,
  toggleTimelineLoop,
  toggleTimelineMinimap,
  toggleTimelineOverview,
  zoomTimelineIn,
  zoomTimelineOut,
} from "@/lib/compositionTimelineStore";
import { useCompositionTimelineViewport } from "@/hooks/useCompositionTimelineViewport";
import { useFormTimelineKeyboard } from "@/hooks/useFormTimelineKeyboard";
import { ACCENT } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";
import type { TimelineBlock } from "@/types/compositionTimeline";

function BlockChip({
  block,
  zoom,
  highlighted,
  laneHeight,
  totalMeasures,
  onNavigate,
  onTimingChange,
}: {
  block: TimelineBlock;
  zoom: number;
  highlighted: boolean;
  laneHeight: number;
  totalMeasures: number;
  onNavigate: () => void;
  onTimingChange: (patch: { measureStart?: number; measureEnd?: number }) => void;
}) {
  const [preview, setPreview] = useState<{ start: number; end: number } | null>(null);
  const previewRef = useRef<{ start: number; end: number } | null>(null);
  const dragRef = useRef<{
    mode: "move" | "resize";
    startX: number;
    originStart: number;
    originEnd: number;
    moved: boolean;
  } | null>(null);

  const start = preview?.start ?? block.startMeasure;
  const end = preview?.end ?? block.endMeasure;
  const mw = measureWidthPx(zoom);
  const left = start * mw;
  const width = Math.max(mw * 0.6, (end - start + 1) * mw - 2);

  const beginDrag = (e: ReactMouseEvent, mode: "move" | "resize") => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    dragRef.current = {
      mode,
      startX,
      originStart: block.startMeasure,
      originEnd: block.endMeasure,
      moved: false,
    };

    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      const deltaMeasures = Math.round((ev.clientX - startX) / mw);
      if (deltaMeasures !== 0) dragRef.current.moved = true;

      if (dragRef.current.mode === "move") {
        const duration = dragRef.current.originEnd - dragRef.current.originStart;
        const newStart = Math.max(
          0,
          Math.min(
            totalMeasures - 1 - duration,
            dragRef.current.originStart + deltaMeasures
          )
        );
        setPreview({ start: newStart, end: newStart + duration });
        previewRef.current = { start: newStart, end: newStart + duration };
      } else {
        const newEnd = Math.max(
          dragRef.current.originStart,
          Math.min(totalMeasures - 1, dragRef.current.originEnd + deltaMeasures)
        );
        const snap = {
          start: dragRef.current.originStart,
          end: newEnd,
        };
        setPreview(snap);
        previewRef.current = snap;
      }
    };

    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      const drag = dragRef.current;
      const snap = previewRef.current;
      dragRef.current = null;
      previewRef.current = null;
      setPreview(null);

      if (drag?.moved && snap) {
        onTimingChange({ measureStart: snap.start, measureEnd: snap.end });
      } else if (!drag?.moved) {
        onNavigate();
      }
    };

    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  };

  if (!block.editable) {
    return (
      <button
        type="button"
        title={block.tooltip ?? block.label}
        onClick={onNavigate}
        className="absolute top-0.5 overflow-hidden rounded-sm border border-black/20 text-left transition hover:brightness-110"
        style={{
          left,
          width,
          height: laneHeight - 4,
          background:
            block.kind === "progress" ? block.color : block.color ?? "#444",
          outline: highlighted ? `2px solid ${ACCENT.control}` : undefined,
        }}
      >
        <span className="block truncate px-1 text-[8px] font-medium text-[#eee]">
          {block.shortLabel ?? block.label}
        </span>
      </button>
    );
  }

  return (
    <div
      className="absolute top-0.5 overflow-hidden rounded-sm border border-black/20"
      style={{
        left,
        width,
        height: laneHeight - 4,
        background: block.color ?? "#444",
        outline: highlighted || preview ? `2px solid ${ACCENT.control}` : undefined,
        cursor: preview ? "grabbing" : "grab",
      }}
      title={`${block.tooltip ?? block.label} · kéo để di chuyển · kéo cạnh phải để giãn`}
      onMouseDown={(e) => beginDrag(e, "move")}
    >
      <span className="pointer-events-none block truncate px-1 text-[8px] font-medium text-[#eee]">
        {block.shortLabel ?? block.label}
      </span>
      <div
        className="absolute right-0 top-0 h-full w-1.5 cursor-ew-resize bg-white/20 hover:bg-white/40"
        onMouseDown={(e) => beginDrag(e, "resize")}
      />
    </div>
  );
}

function Minimap({
  model,
  viewport,
  onSeek,
}: {
  model: ReturnType<typeof buildCompositionTimelineModel>;
  viewport: ReturnType<typeof useCompositionTimelineViewport>;
  onSeek: (measure: number) => void;
}) {
  const movementLane = model.lanes.find((l) => l.id === "movement");
  if (!movementLane) return null;

  return (
    <div className="relative h-6 shrink-0 rounded border border-[#2a2a2a] bg-[#0a0a0a]">
      {movementLane.blocks.map((block) => {
        const left = (block.startMeasure / model.totalMeasures) * 100;
        const width =
          ((block.endMeasure - block.startMeasure + 1) / model.totalMeasures) * 100;
        return (
          <button
            key={block.id}
            type="button"
            title={block.label}
            onClick={() => onSeek(block.startMeasure)}
            className="absolute top-1 bottom-1 rounded-sm bg-[#4a5568] hover:brightness-125"
            style={{ left: `${left}%`, width: `${Math.max(width, 1)}%` }}
          />
        );
      })}
      <div
        className="pointer-events-none absolute top-0 bottom-0 border-x border-[#5b9cf5]/60 bg-[#5b9cf5]/10"
        style={{
          left: `${(viewport.scrollMeasure / model.totalMeasures) * 100}%`,
          width: `${Math.min(100, (8 / model.totalMeasures) * 100)}%`,
        }}
      />
      <div
        className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#7ddf7d]"
        style={{
          left: `${(model.playheadMeasure / model.totalMeasures) * 100}%`,
        }}
      />
    </div>
  );
}

export function CompositionTimeline({ embedded = false }: { embedded?: boolean }) {
  useFormTimelineKeyboard();

  const scrollRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<number | null>(null);

  const viewport = useCompositionTimelineViewport();

  const projectTree = useMusicStore((s) => s.projectTree);
  const tracks = useMusicStore((s) => s.tracks);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const playbackPosition = useMusicStore((s) => s.playbackPosition);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const measureChords = useMusicStore((s) => s.measureChords);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const tempoWord = useMusicStore((s) => s.tempoWord);
  const step = useMusicStore((s) => s.step);
  const aiPrompt = useMusicStore((s) => s.aiPrompt);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const scoreEvents = useMusicStore((s) => s.scoreEvents);
  const jumpToMeasure = useMusicStore((s) => s.jumpToMeasure);
  const selectProjectNode = useMusicStore((s) => s.selectProjectNode);
  const setProjectNodeTiming = useMusicStore((s) => s.setProjectNodeTiming);

  const { measureBeats } = parseTimeSignature(timeSignature);
  const strings = tracks.strings.filter((n) => n.velocity > 0);
  const totalMeasures = Math.max(1, getMeasureCount(strings, measureBeats, 8));
  const playheadMeasure = Math.min(
    totalMeasures - 1,
    Math.floor(playbackPosition / measureBeats)
  );

  const model = useMemo(
    () =>
      buildCompositionTimelineModel({
        projectTree,
        totalMeasures,
        measureChords,
        globalKey: globalSettings.key,
        tempo: globalSettings.tempo,
        tempoWord,
        selectedProjectNodeId,
        activeMeasure,
        playheadMeasure,
        step,
        tracks,
        aiPrompt,
        leitmotif,
        timeSignature,
        overview: viewport.overview,
        scoreEvents,
      }),
    [
      projectTree,
      totalMeasures,
      measureChords,
      globalSettings.key,
      globalSettings.tempo,
      tempoWord,
      selectedProjectNodeId,
      activeMeasure,
      playheadMeasure,
      step,
      tracks,
      aiPrompt,
      leitmotif,
      timeSignature,
      viewport.overview,
      scoreEvents,
    ]
  );

  const contentWidth = timelineContentWidth(totalMeasures, viewport.zoom);
  const mw = measureWidthPx(viewport.zoom);

  const onBlockClick = useCallback(
    (block: TimelineBlock) => {
      if (block.id.startsWith("bookmark-") || block.id.startsWith("ai-")) {
        const nodeId = block.id.replace(/^(bookmark|ai)-/, "");
        selectProjectNode(nodeId);
      } else if (!block.id.startsWith("harmony-") && !block.id.startsWith("cadence-")) {
        selectProjectNode(block.id);
      }
      jumpToMeasure(block.startMeasure);
    },
    [jumpToMeasure, selectProjectNode]
  );

  const onRulerMouseDown = (e: ReactMouseEvent) => {
    if (!scrollRef.current) return;
    const rect = scrollRef.current.getBoundingClientRect();
    const measure = Math.floor((e.clientX - rect.left + viewport.scrollMeasure * mw) / mw);
    const clamped = Math.max(0, Math.min(totalMeasures - 1, measure));
    if (e.shiftKey) {
      dragStart.current = clamped;
      setDragging(true);
      setTimelineSelectionRange({ start: clamped, end: clamped });
    } else if (e.altKey) {
      toggleTimelineLoop(clamped, totalMeasures);
    } else {
      jumpToMeasure(clamped);
    }
  };

  const onRulerMouseMove = (e: ReactMouseEvent) => {
    if (!dragging || dragStart.current === null || !scrollRef.current) return;
    const rect = scrollRef.current.getBoundingClientRect();
    const measure = Math.floor((e.clientX - rect.left + viewport.scrollMeasure * mw) / mw);
    const clamped = Math.max(0, Math.min(totalMeasures - 1, measure));
    const start = Math.min(dragStart.current, clamped);
    const end = Math.max(dragStart.current, clamped);
    setTimelineSelectionRange({ start, end });
  };

  const onRulerMouseUp = () => {
    setDragging(false);
    dragStart.current = null;
  };

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setTimelineScrollMeasure(el.scrollLeft / mw);
  };

  const laneHeight = viewport.overview ? 22 : 28;

  return (
    <div className={`flex min-h-0 flex-col ${embedded ? "h-full" : ""}`}>
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-[#1a1a1a] px-2 py-1">
        <span className="mr-1 text-[9px] font-bold uppercase tracking-widest text-[#666]">
          Composition Timeline
        </span>
        <button
          type="button"
          data-playback-loop="true"
          onClick={zoomTimelineOut}
          className="rounded border border-[#333] px-1.5 text-[10px] text-[#888]"
          title="Zoom out"
        >
          −
        </button>
        <span className="font-mono text-[9px] text-[#666]">
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={zoomTimelineIn}
          className="rounded border border-[#333] px-1.5 text-[10px] text-[#888]"
          title="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          onClick={toggleTimelineOverview}
          className={`rounded border px-1.5 text-[9px] ${
            viewport.overview ? "border-[#5b9cf5] text-[#5b9cf5]" : "border-[#333] text-[#888]"
          }`}
        >
          Overview
        </button>
        <button
          type="button"
          onClick={toggleTimelineMinimap}
          className={`rounded border px-1.5 text-[9px] ${
            viewport.minimapVisible ? "border-[#5b9cf5] text-[#5b9cf5]" : "border-[#333] text-[#888]"
          }`}
        >
          Minimap
        </button>
        <button
          type="button"
          onClick={() => setTimelineLoopRegion(null)}
          className={`rounded border px-1.5 text-[9px] ${
            viewport.loopRegion ? "border-[#ffb86b] text-[#ffb86b]" : "border-[#333] text-[#888]"
          }`}
          title="Alt+click ruler to set loop"
        >
          Loop
        </button>
        <span className="hidden text-[8px] text-[#555] md:inline">
          Kéo block · cạnh phải giãn · Ctrl+scroll zoom
        </span>
        <span className="ml-auto font-mono text-[9px] text-[#555]">
          {model.progressPercent}% · {totalMeasures}m
          {isPlaying && (
            <span style={{ color: ACCENT.control }} className="ml-1">
              ●
            </span>
          )}
        </span>
      </div>

      {viewport.minimapVisible && (
        <div className="shrink-0 px-2 py-1">
          <Minimap
            model={model}
            viewport={viewport}
            onSeek={(m) => {
              jumpToMeasure(m);
              scrollRef.current?.scrollTo({ left: m * mw });
            }}
          />
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="w-[72px] shrink-0 overflow-hidden border-r border-[#1a1a1a] bg-[#0c0c0c]">
          <div className="h-5 shrink-0 border-b border-[#1a1a1a]" />
          {model.lanes.map((lane) => (
            <div
              key={lane.id}
              className="flex items-center border-b border-[#141414] px-1.5 text-[8px] font-semibold uppercase tracking-wide text-[#666]"
              style={{ height: laneHeight }}
            >
              {lane.label}
            </div>
          ))}
        </div>

        <div
          ref={scrollRef}
          className="min-w-0 flex-1 overflow-auto"
          onScroll={onScroll}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              if (e.deltaY < 0) zoomTimelineIn();
              else zoomTimelineOut();
            }
          }}
        >
          <div className="relative" style={{ width: contentWidth, minWidth: "100%" }}>
            <div
              className="sticky top-0 z-20 h-5 cursor-crosshair border-b border-[#222] bg-[#0f0f0f]"
              onMouseDown={onRulerMouseDown}
              onMouseMove={onRulerMouseMove}
              onMouseUp={onRulerMouseUp}
              onMouseLeave={onRulerMouseUp}
            >
              {Array.from({ length: totalMeasures }, (_, m) =>
                m % 4 === 0 ? (
                  <span
                    key={m}
                    className="absolute top-0.5 font-mono text-[8px] text-[#555]"
                    style={{ left: m * mw + 2 }}
                  >
                    {m + 1}
                  </span>
                ) : null
              )}
              {viewport.loopRegion && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 bg-[#ffb86b]/15 border-x border-[#ffb86b]/50"
                  style={{
                    left: viewport.loopRegion.start * mw,
                    width: (viewport.loopRegion.end - viewport.loopRegion.start + 1) * mw,
                  }}
                />
              )}
              {viewport.selectionRange && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 bg-[#5b9cf5]/15 border-x border-[#5b9cf5]/40"
                  style={{
                    left: viewport.selectionRange.start * mw,
                    width:
                      (viewport.selectionRange.end - viewport.selectionRange.start + 1) * mw,
                  }}
                />
              )}
            </div>

            {model.lanes.map((lane) => (
              <div
                key={lane.id}
                className="relative border-b border-[#141414] bg-[#0a0a0a]"
                style={{ height: laneHeight }}
              >
                {lane.blocks.map((block) => (
                  <BlockChip
                    key={block.id}
                    block={block}
                    zoom={viewport.zoom}
                    highlighted={model.highlightedBlockIds.has(block.id)}
                    laneHeight={laneHeight}
                    totalMeasures={totalMeasures}
                    onNavigate={() => onBlockClick(block)}
                    onTimingChange={(patch) => {
                      if (block.editable) {
                        setProjectNodeTiming(block.id, patch);
                        jumpToMeasure(patch.measureStart ?? block.startMeasure);
                      }
                    }}
                  />
                ))}
              </div>
            ))}

            <div
              className="pointer-events-none absolute top-5 bottom-0 z-30 w-0.5"
              style={{
                left: playheadMeasure * mw,
                backgroundColor: ACCENT.control,
                height: model.lanes.length * laneHeight,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
