"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  BLUEPRINT_CANVAS_HEIGHT,
  BLUEPRINT_NODE_HEIGHT,
  BLUEPRINT_NODE_WIDTH,
  buildComposeCockpitSnapshot,
} from "@/lib/composeCockpit";
import { ACCENT, statusBarColor } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";
import type { BlueprintNodeView } from "@/lib/composeCockpit";

function GraphConnector({ top, height }: { top: number; height: number }) {
  if (height <= 0) return null;
  return (
    <div
      className="pointer-events-none absolute left-1/2 -translate-x-1/2"
      style={{ top, height, width: 2 }}
      aria-hidden
    >
      <div className="h-full w-full bg-gradient-to-b from-[#555] via-[#777] to-[#555]" />
      <div className="absolute bottom-0 left-1/2 h-0 w-0 -translate-x-1/2 border-l-[6px] border-r-[6px] border-t-[8px] border-l-transparent border-r-transparent border-t-[#888]" />
    </div>
  );
}

function GraphNode({
  node,
  onSelect,
  large,
}: {
  node: BlueprintNodeView;
  onSelect: (node: BlueprintNodeView) => void;
  large?: boolean;
}) {
  const width = large ? BLUEPRINT_NODE_WIDTH : 200;
  const height = large ? BLUEPRINT_NODE_HEIGHT : 96;

  return (
    <button
      type="button"
      onClick={() => onSelect(node)}
      className={`absolute left-1/2 -translate-x-1/2 text-center transition-all hover:brightness-110 ${
        node.isActive ? "z-10 scale-[1.02]" : ""
      }`}
      style={{
        top: node.y,
        width,
        height,
      }}
    >
      <div
        className={`flex h-full flex-col items-center justify-center rounded-xl border-2 bg-[#141414] shadow-lg ${
          node.isActive
            ? "border-[#555] shadow-[0_0_24px_rgba(255,255,255,0.06)]"
            : node.isComplete
              ? "border-[#3a3a3a]"
              : "border-[#3a3a3a]"
        }`}
        style={
          node.isActive
            ? { borderColor: ACCENT.warning, boxShadow: `0 0 24px ${ACCENT.warning}22` }
            : undefined
        }
      >
        <span
          className={`font-semibold text-[#eee] ${large ? "text-lg" : "text-sm"}`}
        >
          {node.label}
        </span>
        {large && (
          <span className="mt-1 font-mono text-[10px] text-[#666]">
            m{node.measureStart + 1} · {node.progress}%
          </span>
        )}
        <div
          className="absolute bottom-0 left-0 right-0 h-1 overflow-hidden rounded-b-xl bg-[#252525]"
        >
          <div
            className="h-full transition-all"
            style={{
              width: `${Math.max(4, node.progress)}%`,
              backgroundColor: node.isComplete
                ? statusBarColor("complete")
                : node.isActive
                  ? statusBarColor("active")
                  : "#444",
            }}
          />
        </div>
      </div>
    </button>
  );
}

export function CompositionGraphView({ fullScreen = true }: { fullScreen?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(fullScreen ? 1.1 : 1);
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const step = useMusicStore((s) => s.step);
  const tracks = useMusicStore((s) => s.tracks);
  const aiPrompt = useMusicStore((s) => s.aiPrompt);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const projectTree = useMusicStore((s) => s.projectTree);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const tempoWord = useMusicStore((s) => s.tempoWord);
  const themeLibrary = useMusicStore((s) => s.themeLibrary);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const validationIssues = useMusicStore((s) => s.validationIssues);
  const selectProjectNode = useMusicStore((s) => s.selectProjectNode);
  const setStep = useMusicStore((s) => s.setStep);
  const jumpToMeasure = useMusicStore((s) => s.jumpToMeasure);

  const snapshot = useMemo(
    () =>
      buildComposeCockpitSnapshot({
        projectTree,
        selectedProjectNodeId,
        tracks,
        globalSettings,
        measureChords,
        timeSignature,
        tempoWord,
        leitmotif,
        themeLibrary,
        harmonySystemId,
        aiPrompt,
        step,
        validationIssues,
      }),
    [
      projectTree,
      selectedProjectNodeId,
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      tempoWord,
      leitmotif,
      themeLibrary,
      harmonySystemId,
      aiPrompt,
      step,
      validationIssues,
    ]
  );

  const handleNodeSelect = useCallback(
    (node: BlueprintNodeView) => {
      setStep(node.workflowStep);
      if (node.projectNodeId) {
        selectProjectNode(node.projectNodeId);
      } else {
        jumpToMeasure(node.measureStart);
      }
    },
    [jumpToMeasure, selectProjectNode, setStep]
  );

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    setPan({
      x: dragRef.current.panX + (e.clientX - dragRef.current.x),
      y: dragRef.current.panY + (e.clientY - dragRef.current.y),
    });
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.06 : 0.06;
    setScale((s) => Math.min(2.5, Math.max(0.35, s + delta)));
  };

  const zoomIn = () => setScale((s) => Math.min(2.5, s + 0.1));
  const zoomOut = () => setScale((s) => Math.max(0.35, s - 0.1));
  const resetView = () => {
    setScale(fullScreen ? 1.1 : 1);
    setPan({ x: 0, y: 0 });
  };

  const nodes = snapshot.blueprintNodes;
  const graphWidth = BLUEPRINT_NODE_WIDTH + 80;

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#080808]">
      <div className="flex shrink-0 items-center justify-between border-b border-[#222] bg-[#0c0c0c] px-4 py-2">
        <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-[#888]">
          Composition Graph
        </h2>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={zoomOut}
            className="rounded border border-[#333] px-2.5 py-1 text-[11px] text-[#aaa] hover:bg-[#222]"
          >
            −
          </button>
          <span className="min-w-[44px] text-center font-mono text-[11px] text-[#666]">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            className="rounded border border-[#333] px-2.5 py-1 text-[11px] text-[#aaa] hover:bg-[#222]"
          >
            +
          </button>
          <button
            type="button"
            onClick={resetView}
            className="rounded border border-[#333] px-2.5 py-1 text-[11px] text-[#888] hover:bg-[#222]"
          >
            Reset
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative min-h-0 flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
        style={{
          backgroundImage:
            "radial-gradient(circle, #2a2a2a 1px, transparent 1px)",
          backgroundSize: `${24 * scale}px ${24 * scale}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onWheel={onWheel}
      >
        <div
          className="absolute left-1/2 top-1/2 origin-center"
          style={{
            width: graphWidth,
            height: BLUEPRINT_CANVAS_HEIGHT,
            transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${scale})`,
          }}
        >
          <div
            className="relative mx-auto"
            style={{ width: graphWidth, height: BLUEPRINT_CANVAS_HEIGHT }}
          >
            {nodes.map((node, index) => (
              <div key={node.id}>
                <GraphNode node={node} onSelect={handleNodeSelect} large={fullScreen} />
                {index < nodes.length - 1 && (
                  <GraphConnector
                    top={node.y + BLUEPRINT_NODE_HEIGHT}
                    height={nodes[index + 1].y - node.y - BLUEPRINT_NODE_HEIGHT}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/** @deprecated Use CompositionGraphView */
export function CompositionBlueprintCanvas() {
  return <CompositionGraphView fullScreen />;
}
