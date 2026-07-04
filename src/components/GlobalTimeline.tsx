"use client";

import { useMemo } from "react";
import { getTotalBeats } from "@/services/audioEngine";
import { buildCompositionTimeline } from "@/lib/compositionTimeline";
import { useMusicStore } from "@/store/useMusicStore";
import type { CompositionTimelineLevelId } from "@/types/compositionTimeline";

const WIDTH = 800;
const HEIGHT = 48;

function LevelChip({
  label,
  summary,
  progress,
  isActive,
  isComplete,
  onClick,
  showArrow,
}: {
  label: string;
  summary: string;
  progress: number;
  isActive: boolean;
  isComplete: boolean;
  onClick: () => void;
  showArrow: boolean;
}) {
  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={onClick}
        title={summary}
        className={`min-w-[72px] rounded-lg border px-2 py-1.5 text-left transition-all ${
          isActive
            ? "border-[#ff764d] bg-gradient-to-b from-[#3d2818] to-[#2a1f18] shadow-[0_0_12px_rgba(255,118,77,0.25)]"
            : isComplete
              ? "border-[#3d6b3d] bg-[#1a2e1a] hover:brightness-110"
              : "border-[#333] bg-[#1a1a1a] hover:border-[#555]"
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span
            className={`text-[10px] font-semibold ${
              isActive ? "text-white" : isComplete ? "text-[#7ddf7d]" : "text-[#ccc]"
            }`}
          >
            {label}
          </span>
          {isComplete && <span className="text-[9px] text-[#7ddf7d]">✓</span>}
        </div>
        <p className="mt-0.5 truncate text-[8px] text-[#888]">{summary}</p>
        <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-[#333]">
          <div
            className={`h-full rounded-full ${
              isComplete ? "bg-[#7ddf7d]" : isActive ? "bg-[#ff764d]" : "bg-[#555]"
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>
      </button>
      {showArrow && (
        <span className="my-0.5 text-[10px] leading-none text-[#555]" aria-hidden>
          ↓
        </span>
      )}
    </div>
  );
}

export function GlobalTimeline() {
  const tracks = useMusicStore((s) => s.tracks);
  const projectTree = useMusicStore((s) => s.projectTree);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const step = useMusicStore((s) => s.step);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const aiPrompt = useMusicStore((s) => s.aiPrompt);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const measureChords = useMusicStore((s) => s.measureChords);
  const playbackPosition = useMusicStore((s) => s.playbackPosition);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const tempo = useMusicStore((s) => s.globalSettings.tempo);
  const navigateCompositionLevel = useMusicStore((s) => s.navigateCompositionLevel);

  const snapshot = useMemo(
    () =>
      buildCompositionTimeline({
        tracks,
        projectTree,
        selectedProjectNodeId,
        activeMeasure,
        step,
        timeSignature,
        aiPrompt,
        leitmotif,
        measureChords,
      }),
    [
      tracks,
      projectTree,
      selectedProjectNodeId,
      activeMeasure,
      step,
      timeSignature,
      aiPrompt,
      leitmotif,
      measureChords,
    ]
  );

  const totalBeats = getTotalBeats(tracks);
  const playheadX =
    totalBeats > 0 ? (playbackPosition / totalBeats) * WIDTH : 0;

  const crescendoPath = `M 0 ${HEIGHT * 0.8}
    Q ${WIDTH * 0.25} ${HEIGHT * 0.6} ${WIDTH * 0.5} ${HEIGHT * 0.4}
    Q ${WIDTH * 0.75} ${HEIGHT * 0.2} ${WIDTH} ${HEIGHT * 0.1}`;

  return (
    <footer className="flex flex-col bg-[#141414]">
      <div className="border-b border-[#222] px-3 py-2">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#aaa]">
            Global Timeline — Form Structure
          </span>
          <span className="text-[9px] text-[#666]">
            {snapshot.totalMeasures} measures · click a level to jump
          </span>
        </div>

        <div className="flex items-start gap-1 overflow-x-auto pb-1">
          {snapshot.levels.map((level, index) => (
            <div key={level.id} className="flex shrink-0 items-start">
              <LevelChip
                label={level.label}
                summary={level.summary}
                progress={level.progress}
                isActive={level.isActive}
                isComplete={level.isComplete}
                showArrow={index < snapshot.levels.length - 1}
                onClick={() =>
                  navigateCompositionLevel(level.id as CompositionTimelineLevelId)
                }
              />
              {index < snapshot.levels.length - 1 && (
                <span
                  className="hidden self-center px-0.5 text-[#444] sm:inline"
                  aria-hidden
                >
                  →
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between border-b border-[#222] px-3 py-1">
        <span className="text-[9px] uppercase tracking-wider text-[#666]">
          Dynamics / playback
        </span>
        <span className="font-mono text-[9px] text-[#666]">
          {playbackPosition.toFixed(1)} / {totalBeats} beats · {tempo} BPM
          {isPlaying && <span className="ml-2 text-[#7ddf7d]">● Playing</span>}
        </span>
      </div>
      <div className="h-14 overflow-x-auto px-3 py-1">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-full w-full min-w-[320px]"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="crescendoGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#333" />
              <stop offset="100%" stopColor="#ff764d" />
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <line
              key={t}
              x1={t * WIDTH}
              y1={0}
              x2={t * WIDTH}
              y2={HEIGHT}
              stroke="#2a2a2a"
              strokeWidth={1}
            />
          ))}
          <path
            d={crescendoPath}
            fill="none"
            stroke="url(#crescendoGrad)"
            strokeWidth={2}
          />
          <path
            d={`${crescendoPath} L ${WIDTH} ${HEIGHT} L 0 ${HEIGHT} Z`}
            fill="url(#crescendoGrad)"
            opacity={0.12}
          />
          {totalBeats > 0 && (
            <>
              <line
                x1={playheadX}
                y1={0}
                x2={playheadX}
                y2={HEIGHT}
                stroke="#7ddf7d"
                strokeWidth={2}
              />
              <circle cx={playheadX} cy={HEIGHT * 0.15} r={3} fill="#7ddf7d" />
            </>
          )}
        </svg>
      </div>
    </footer>
  );
}
