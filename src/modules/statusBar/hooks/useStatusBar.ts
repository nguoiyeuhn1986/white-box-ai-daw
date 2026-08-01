"use client";

import { useMemo, useSyncExternalStore } from "react";
import { buildStatusBarSnapshot, resolveStatusIdentity } from "@/lib/statusBar";
import { useMusicStore } from "@/store/useMusicStore";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import {
  getFullScoreInteractionServerSnapshot,
  getFullScoreInteractionSnapshot,
  subscribeFullScoreInteraction,
} from "@/lib/fullScoreInteraction";
import type { StatusBarSnapshot } from "../types";
import { useStatusBarMemory } from "./useStatusBarMemory";

export function useStatusBar(): StatusBarSnapshot {
  const memory = useStatusBarMemory();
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
  const inputCaret = useMusicStore((s) => s.inputCaret);
  const { layoutMode } = useScoreEditorView();
  const fullScore = useSyncExternalStore(
    subscribeFullScoreInteraction,
    getFullScoreInteractionSnapshot,
    getFullScoreInteractionServerSnapshot
  );

  return useMemo(() => {
    const identity = resolveStatusIdentity({
      layoutMode,
      fullScore,
      activeInstrument,
      activeTrack,
      selectedNoteIds,
      tracks,
      inputCaret,
    });
    const snapshot = buildStatusBarSnapshot({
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
      identity,
    });
    return {
      ...snapshot,
      memoryGb: memory.value,
      memoryAvailable: memory.available,
    };
  }, [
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
    inputCaret,
    layoutMode,
    fullScore,
    memory.value,
    memory.available,
  ]);
}
