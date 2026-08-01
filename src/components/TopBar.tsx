"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import {
  exportAudioOffline,
  playTracks,
  stopPlayback,
  subscribeSampleLoad,
  type SampleLoadProgress,
} from "@/services/audioEngine";
import {
  downloadBlob,
  exportMIDI,
  exportSheet,
} from "@/services/exportService";
import { ProjectOverviewDrawer } from "@/components/ProjectOverviewDrawer";
import { ViewPanelsMenu } from "@/components/workstation/ViewPanelsMenu";
import { useComposerFocus } from "@/hooks/useComposerFocus";
import { ExportCenter } from "@/components/ExportCenter";
import { ACCENT } from "@/lib/designTokens";

export function TopBar() {
  const tempo = useMusicStore((s) => s.globalSettings.tempo);
  const key = useMusicStore((s) => s.globalSettings.key);
  const aiConductor = useMusicStore((s) => s.aiConductor);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const tracks = useMusicStore((s) => s.tracks);
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const setAiConductor = useMusicStore((s) => s.setAiConductor);
  const setPlaying = useMusicStore((s) => s.setPlaying);
  const setPlaybackPosition = useMusicStore((s) => s.setPlaybackPosition);
  const { active: focusActive, toggle: toggleFocus } = useComposerFocus();

  const [exportOpen, setExportOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [sampleLoad, setSampleLoad] = useState<SampleLoadProgress | null>(null);
  const playingRef = useRef(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeSampleLoad(setSampleLoad), []);

  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(event.target as Node)
      ) {
        setExportOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [exportOpen]);

  const handleStop = useCallback(() => {
    stopPlayback();
    setPlaying(false);
    setPlaybackPosition(0);
    playingRef.current = false;
  }, [setPlaying, setPlaybackPosition]);

  const handlePlay = useCallback(async () => {
    if (isPlaying || playingRef.current) {
      handleStop();
      return;
    }

    const total =
      tracks.strings.length +
      tracks.woodwinds.length +
      tracks.brass.length +
      tracks.percussion.length;

    if (total === 0) return;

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
  }, [handleStop, isPlaying, mixerLevels, setPlaybackPosition, setPlaying, tempo, tracks]);

  const handleExport = async (type: "midi" | "xml" | "wav") => {
    setExporting(type);
    try {
      if (type === "midi") {
        const blob = await exportMIDI(tracks, tempo);
        downloadBlob(blob, "white-box-score.mid");
      } else if (type === "xml") {
        downloadBlob(exportSheet(tracks, key, tempo), "white-box-score.musicxml");
      } else {
        const blob = await exportAudioOffline(tracks, tempo, mixerLevels);
        downloadBlob(blob, "white-box-render.wav");
      }
      setExportOpen(false);
    } finally {
      setExporting(null);
    }
  };

  const noteCount =
    tracks.strings.length +
    tracks.woodwinds.length +
    tracks.brass.length +
    tracks.percussion.length;

  const samplesLoading =
    sampleLoad !== null && sampleLoad.total > 0 && !sampleLoad.ready;

  return (
    <>
      <header className="relative z-50 flex h-[52px] shrink-0 items-center gap-2 border-b border-[#2a2a2a] bg-[#0f0f0f] px-3">
        {/* Logo */}
        <div className="flex items-center gap-2 pr-1">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[11px] font-bold text-white"
            style={{ backgroundColor: ACCENT.ai }}
          >
            WB
          </div>
          <span className="hidden text-xs font-semibold text-[#ccc] sm:inline">
            White Box
          </span>
        </div>

        <Divider />

        {/* Transport */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            data-playback-action={isPlaying ? "pause" : "play"}
            onClick={handlePlay}
            disabled={noteCount === 0 || samplesLoading}
            className="flex h-7 w-7 items-center justify-center rounded text-[#ccc] hover:bg-[#1f1f1f] disabled:opacity-40"
            title={isPlaying ? "Pause" : "Play"}
          >
            {samplesLoading ? "…" : isPlaying ? "⏸" : "▶"}
          </button>
          <button
            type="button"
            data-playback-action="stop"
            onClick={handleStop}
            className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#1f1f1f]"
            style={{ color: ACCENT.error }}
            title="Stop"
          >
            ⏹
          </button>
        </div>

        <Divider />

        {/* Tempo & Key */}
        <div className="flex items-center gap-3 font-mono text-[11px]">
          <span className="text-[#666]">
            <span className="text-[#555]">♩</span>{" "}
            <strong className="text-[#ccc]">{tempo}</strong>
          </span>
          <span className="text-[#666]">
            <span className="text-[#555]">Key</span>{" "}
            <strong className="text-[#ccc]">{key}</strong>
          </span>
        </div>

        <Divider />

        <ViewPanelsMenu />

        <button
          type="button"
          onClick={() => setProjectOpen((o) => !o)}
          className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
            projectOpen
              ? "text-white"
              : "text-[#aaa] hover:bg-[#1f1f1f] hover:text-white"
          }`}
          style={projectOpen ? { backgroundColor: `${ACCENT.ai}33`, color: "#c4b5fd" } : undefined}
        >
          Project
        </button>

        <button
          type="button"
          onClick={toggleFocus}
          title="Focus Score Mode (F)"
          className={`hidden rounded px-2 py-1 text-[10px] lg:inline ${
            focusActive
              ? "bg-[#1a1a1a] text-[#ffd166]"
              : "text-[#555] hover:text-[#888]"
          }`}
        >
          {focusActive ? "◉ Score" : "◎ Score"}
        </button>

        <div className="flex-1" />

        {/* AI */}
        <button
          type="button"
          role="switch"
          aria-checked={aiConductor}
          onClick={() => setAiConductor(!aiConductor)}
          className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
            aiConductor
              ? "text-white"
              : "text-[#666] hover:bg-[#1f1f1f] hover:text-[#aaa]"
          }`}
          style={aiConductor ? { backgroundColor: `${ACCENT.ai}22`, color: "#c4b5fd" } : undefined}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: aiConductor ? ACCENT.ai : "#444" }}
          />
          AI {aiConductor ? "ON" : "OFF"}
        </button>

        <Divider />

        {/* Export */}
        <ExportCenter />

        <div className="relative hidden" ref={exportMenuRef}>
          <button
            type="button"
            disabled={noteCount === 0 || !!exporting}
            onClick={() => setExportOpen((o) => !o)}
            className="rounded border border-[#333] bg-[#1a1a1a] px-2.5 py-1 text-[11px] font-medium text-[#ddd] hover:border-[#444] hover:bg-[#222] disabled:opacity-40"
          >
            {exporting ? "…" : "Export"}
          </button>

          {exportOpen && (
            <div className="absolute right-0 top-full z-50 mt-1 min-w-[150px] rounded border border-[#333] bg-[#1a1a1a] py-1 shadow-xl">
              <ExportItem label="MIDI" onClick={() => handleExport("midi")} />
              <ExportItem label="MusicXML" onClick={() => handleExport("xml")} />
              <ExportItem label="Audio WAV" onClick={() => handleExport("wav")} />
            </div>
          )}
        </div>
      </header>

      <ProjectOverviewDrawer open={projectOpen} onClose={() => setProjectOpen(false)} />
    </>
  );
}

function Divider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`h-4 w-px shrink-0 bg-[#333] ${className}`}
      aria-hidden
    />
  );
}

function ExportItem({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full px-3 py-1.5 text-left text-[11px] text-[#ccc] hover:bg-[#252525]"
    >
      {label}
    </button>
  );
}
