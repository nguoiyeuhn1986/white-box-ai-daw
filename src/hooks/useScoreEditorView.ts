"use client";

import { useSyncExternalStore } from "react";
import {
  getScoreEditorViewServerSnapshot,
  getScoreEditorViewSnapshot,
  setAiSuggestionsVisible,
  setFocusInspectorVisible,
  setHarmonyAnalysisMode,
  setHarmonyDisplayMode,
  setHarmonyLaneExpanded,
  setScoreLayoutMode,
  setScorePitchMode,
  setScoreScrollMode,
  setTrackControlLaneVisible,
  subscribeScoreEditorView,
  type ScoreLayoutMode,
  type ScorePitchMode,
  type ScoreScrollMode,
} from "@/lib/scoreEditorViewStore";
import type { HarmonyDisplayMode } from "@/types/harmonyTimeline";

export function useScoreEditorView() {
  const view = useSyncExternalStore(
    subscribeScoreEditorView,
    getScoreEditorViewSnapshot,
    getScoreEditorViewServerSnapshot
  );

  return {
    ...view,
    setLayoutMode: setScoreLayoutMode,
    setScrollMode: setScoreScrollMode,
    setPitchMode: setScorePitchMode,
    setHarmonyLaneExpanded,
    setHarmonyDisplayMode,
    setHarmonyAnalysisMode,
    setAiSuggestionsVisible,
    setTrackControlLaneVisible,
    setFocusInspectorVisible,
  };
}

export type { ScoreLayoutMode, ScorePitchMode, ScoreScrollMode, HarmonyDisplayMode };
