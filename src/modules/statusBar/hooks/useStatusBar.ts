"use client";

import { useMemo } from "react";
import { buildStatusBarSnapshot } from "@/lib/statusBar";
import { useMusicStore } from "@/store/useMusicStore";
import type { StatusBarSnapshot } from "../types";

export function useStatusBar(): StatusBarSnapshot {
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const playbackPosition = useMusicStore((s) => s.playbackPosition);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
  const tracks = useMusicStore((s) => s.tracks);
  const notationSnapGrid = useMusicStore((s) => s.notationSnapGrid);
  const notationZoom = useMusicStore((s) => s.notationZoom);
  const scoreEditMode = useMusicStore((s) => s.scoreEditMode);
  const isGenerating = useMusicStore((s) => s.isGenerating);
  const aiPipelineRunningStage = useMusicStore((s) => s.aiPipelineRunningStage);

  return useMemo(
    () =>
      buildStatusBarSnapshot({
        activeMeasure,
        playbackPosition,
        timeSignature,
        isPlaying,
        activeInstrument,
        activeTrack,
        selectedNoteIds,
        tracks,
        notationSnapGrid,
        notationZoom,
        scoreEditMode,
        isGenerating,
        aiPipelineRunningStage,
      }),
    [
      activeMeasure,
      playbackPosition,
      timeSignature,
      isPlaying,
      activeInstrument,
      activeTrack,
      selectedNoteIds,
      tracks,
      notationSnapGrid,
      notationZoom,
      scoreEditMode,
      isGenerating,
      aiPipelineRunningStage,
    ]
  );
}
