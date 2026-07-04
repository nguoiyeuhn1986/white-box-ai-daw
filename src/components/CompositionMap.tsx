"use client";

import { useMemo } from "react";
import { buildCompositionMap } from "@/lib/compositionMap";
import { useMusicStore } from "@/store/useMusicStore";
import type { CompositionMapNode } from "@/types/compositionMap";

const KIND_ICONS: Record<CompositionMapNode["kind"], string> = {
  motif: "◆",
  phrase: "◇",
  theme: "♪",
  section: "▢",
  development: "↻",
  movement: "🎵",
  finale: "★",
};

function MapNodeButton({
  node,
  onNavigate,
  compact,
  horizontal,
}: {
  node: CompositionMapNode;
  onNavigate: (id: string) => void;
  compact?: boolean;
  horizontal?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onNavigate(node.id)}
      title={`${node.summary} — nhảy tới ô ${node.measureStart + 1}`}
      className={`group relative rounded-lg border text-left transition-all ${
        horizontal
          ? "min-w-[120px] max-w-[160px] flex-1 px-2 py-2"
          : compact
            ? "w-full px-2.5 py-2"
            : "w-full px-3 py-2.5"
      } ${
        node.isActive
          ? "border-[#ff764d] bg-gradient-to-r from-[#3d2818] to-[#2a1f18] shadow-[0_0_16px_rgba(255,118,77,0.2)]"
          : node.isComplete
            ? "border-[#3d6b3d]/60 bg-[#152015] hover:border-[#4a8a4a]"
            : "border-[#3a3a3a] bg-[#1a1a1a] hover:border-[#555] hover:bg-[#222]"
      }`}
    >
      <div className={`flex items-center gap-2 ${horizontal ? "flex-col text-center" : ""}`}>
        <span
          className={`flex shrink-0 items-center justify-center rounded-md text-[11px] ${
            horizontal ? "h-6 w-6" : "h-7 w-7"
          } ${
            node.isActive
              ? "bg-[#ff764d]/20 text-[#ffb088]"
              : "bg-[#252525] text-[#888] group-hover:text-[#bbb]"
          }`}
        >
          {KIND_ICONS[node.kind]}
        </span>
        <div className={`min-w-0 ${horizontal ? "w-full" : "flex-1"}`}>
          <div
            className={`flex items-center gap-2 ${horizontal ? "justify-center" : "justify-between"}`}
          >
            <span
              className={`truncate font-mono font-semibold ${
                horizontal ? "text-[10px]" : "text-[11px]"
              } ${
                node.isActive
                  ? "text-white"
                  : node.isComplete
                    ? "text-[#9fdf9f]"
                    : "text-[#ddd]"
              }`}
            >
              {node.label}
            </span>
            {node.isComplete && !horizontal && (
              <span className="shrink-0 text-[9px] text-[#7ddf7d]" aria-label="Complete">
                ✓
              </span>
            )}
          </div>
          {!horizontal && (
            <p className="mt-0.5 truncate text-[9px] text-[#666]">{node.summary}</p>
          )}
        </div>
        <span
          className={`shrink-0 font-mono text-[#555] group-hover:text-[#888] ${
            horizontal ? "text-[8px]" : "text-[9px]"
          }`}
        >
          m{node.measureStart + 1}
        </span>
      </div>
      <div className="mt-1.5 h-0.5 overflow-hidden rounded-full bg-[#2a2a2a]">
        <div
          className={`h-full rounded-full transition-all ${
            node.isComplete ? "bg-[#7ddf7d]" : node.isActive ? "bg-[#ff764d]" : "bg-[#555]"
          }`}
          style={{ width: `${Math.max(4, node.progress)}%` }}
        />
      </div>
    </button>
  );
}

function Connector({
  compact,
  horizontal,
}: {
  compact?: boolean;
  horizontal?: boolean;
}) {
  if (horizontal) {
    return (
      <div className="flex shrink-0 items-center px-0.5" aria-hidden>
        <div className="h-px w-3 bg-gradient-to-r from-[#444] to-[#666]" />
        <span className="text-[9px] leading-none text-[#555]">→</span>
        <div className="h-px w-3 bg-gradient-to-r from-[#666] to-[#444]" />
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center ${compact ? "py-0.5" : "py-1"}`}
      aria-hidden
    >
      <div className="h-2 w-px bg-gradient-to-b from-[#444] to-[#666]" />
      <span className="text-[10px] leading-none text-[#555]">↓</span>
      <div className="h-2 w-px bg-gradient-to-b from-[#666] to-[#444]" />
    </div>
  );
}

export function CompositionMap({
  compact = false,
  layout = "vertical",
  className = "",
}: {
  compact?: boolean;
  layout?: "vertical" | "horizontal";
  className?: string;
}) {
  const horizontal = layout === "horizontal";
  const projectTree = useMusicStore((s) => s.projectTree);
  const tracks = useMusicStore((s) => s.tracks);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const step = useMusicStore((s) => s.step);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const aiPrompt = useMusicStore((s) => s.aiPrompt);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const measureChords = useMusicStore((s) => s.measureChords);
  const navigateCompositionMapNode = useMusicStore((s) => s.navigateCompositionMapNode);

  const snapshot = useMemo(
    () =>
      buildCompositionMap({
        projectTree,
        tracks,
        selectedProjectNodeId,
        activeMeasure,
        step,
        timeSignature,
        aiPrompt,
        leitmotif,
        measureChords,
      }),
    [
      projectTree,
      tracks,
      selectedProjectNodeId,
      activeMeasure,
      step,
      timeSignature,
      aiPrompt,
      leitmotif,
      measureChords,
    ]
  );

  return (
    <section className={className}>
      <div className={`mb-2 flex items-center justify-between gap-2 ${compact ? "px-0" : ""}`}>
        <div>
          <h2
            className={`font-bold uppercase tracking-widest text-[#888] ${
              compact ? "text-[9px]" : "text-xs"
            }`}
          >
            Composition Map
          </h2>
          {!compact && !horizontal && (
            <p className="mt-0.5 text-[9px] text-[#555]">
              Sơ đồ form · click node để nhảy tới vị trí
            </p>
          )}
        </div>
        <span className="font-mono text-[9px] text-[#555]">{snapshot.title}</span>
      </div>

      <div
        className={`rounded-lg border border-[#2d2d2d] bg-[#141414] ${
          compact ? "p-2" : horizontal ? "p-2" : "p-3"
        }`}
      >
        <div
          className={
            horizontal
              ? "flex w-full items-stretch gap-0 overflow-x-auto pb-1"
              : `mx-auto flex max-w-md flex-col ${compact ? "" : ""}`
          }
        >
          {snapshot.nodes.map((node, index) => (
            <div
              key={node.id}
              className={horizontal ? "flex items-center" : undefined}
            >
              <MapNodeButton
                node={node}
                onNavigate={navigateCompositionMapNode}
                compact={compact}
                horizontal={horizontal}
              />
              {index < snapshot.nodes.length - 1 && (
                <Connector compact={compact} horizontal={horizontal} />
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
