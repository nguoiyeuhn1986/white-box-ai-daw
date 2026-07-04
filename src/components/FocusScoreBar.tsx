"use client";

import { useCallback, useRef } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import { playTracks, stopPlayback } from "@/services/audioEngine";
import { useComposerFocus } from "@/hooks/useComposerFocus";
import { useFocusInspectorVisible } from "@/hooks/useWorkspaceMenuPanel";
import { toggleFocusInspector } from "@/lib/composerFocusStore";
import { ACCENT } from "@/lib/designTokens";
import type { TrackFamily } from "@/types/music";

const TRACK_TABS: { id: TrackFamily; label: string }[] = [
  { id: "strings", label: "Dây" },
  { id: "woodwinds", label: "Gỗ" },
  { id: "brass", label: "Đồng" },
  { id: "percussion", label: "Gõ" },
];

export function FocusScoreBar() {
  const { disable } = useComposerFocus();
  const inspectorVisible = useFocusInspectorVisible();
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const setActiveTrack = useMusicStore((s) => s.setActiveTrack);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const tracks = useMusicStore((s) => s.tracks);
  const tempo = useMusicStore((s) => s.globalSettings.tempo);
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const aiConductor = useMusicStore((s) => s.aiConductor);
  const setAiConductor = useMusicStore((s) => s.setAiConductor);
  const setPlaying = useMusicStore((s) => s.setPlaying);
  const setPlaybackPosition = useMusicStore((s) => s.setPlaybackPosition);
  const playingRef = useRef(false);

  const noteCount =
    tracks.strings.length +
    tracks.woodwinds.length +
    tracks.brass.length +
    tracks.percussion.length;

  const handlePlay = useCallback(async () => {
    if (isPlaying || playingRef.current) {
      stopPlayback();
      setPlaying(false);
      setPlaybackPosition(0);
      playingRef.current = false;
      return;
    }
    if (noteCount === 0) return;

    playingRef.current = true;
    setPlaying(true);
    setPlaybackPosition(0);
    try {
      await playTracks(tracks, tempo, mixerLevels, (beats) =>
        setPlaybackPosition(beats)
      );
    } catch (err) {
      console.error("Playback failed:", err);
    } finally {
      playingRef.current = false;
      setPlaying(false);
      setPlaybackPosition(0);
    }
  }, [
    isPlaying,
    mixerLevels,
    noteCount,
    setPlaybackPosition,
    setPlaying,
    tempo,
    tracks,
  ]);

  return (
    <header className="flex h-9 shrink-0 items-center gap-2 border-b border-[#2a2a2a] bg-[#0a0a0a] px-2">
      <button
        type="button"
        onClick={disable}
        title="Exit Focus Score Mode (F)"
        className="flex shrink-0 items-center gap-1.5 rounded border border-[#ffd166] bg-[#2a2418] px-2.5 py-1 text-[10px] font-semibold text-[#ffd166] hover:bg-[#3d3520]"
      >
        <span aria-hidden>←</span>
        Exit Focus
        <kbd className="hidden rounded border border-[#555] bg-[#1a1a1a] px-1 font-mono text-[9px] text-[#aaa] sm:inline">
          F
        </kbd>
      </button>

      <div className="mx-1 h-4 w-px bg-[#333]" aria-hidden />

      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
        {TRACK_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTrack(t.id)}
            className={`shrink-0 rounded px-2.5 py-1 text-[10px] font-medium transition-colors ${
              activeTrack === t.id
                ? "bg-[#333] text-white"
                : "text-[#777] hover:bg-[#1a1a1a] hover:text-[#ccc]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          role="switch"
          aria-checked={inspectorVisible}
          aria-label="Toggle inspector panel"
          onClick={toggleFocusInspector}
          title="Toggle Inspector (I)"
          className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ffd166] ${
            inspectorVisible
              ? "border-[#555] bg-[#222] text-white"
              : "border-[#333] text-[#666] hover:text-[#aaa]"
          }`}
        >
          Inspector
        </button>

        <button
          type="button"
          onClick={handlePlay}
          disabled={noteCount === 0}
          className="flex h-7 w-7 items-center justify-center rounded text-[#ccc] hover:bg-[#1f1f1f] disabled:opacity-40"
          title={isPlaying ? "Dừng" : "Phát"}
        >
          {isPlaying ? "⏸" : "▶"}
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={aiConductor}
          onClick={() => setAiConductor(!aiConductor)}
          title="AI Conductor"
          className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium ${
            aiConductor ? "text-white" : "text-[#666] hover:text-[#aaa]"
          }`}
          style={
            aiConductor
              ? { backgroundColor: `${ACCENT.ai}22`, color: "#c4b5fd" }
              : undefined
          }
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: aiConductor ? ACCENT.ai : "#444" }}
          />
          AI
        </button>
      </div>
    </header>
  );
}
