import type { HarmonicRecommendation } from "@/harmony/harmonicRecommendation/types";
import type { GlobalSettings, Tracks } from "@/types/music";

export interface HarmonicRecommendationApplyState {
  tracks: Tracks;
  measureChords: Record<number, string>;
  globalSettings: GlobalSettings;
}

export interface HarmonicRecommendationApplyResult
  extends HarmonicRecommendationApplyState {
  modulateToKey?: string;
  messageVi?: string;
  messageEn?: string;
}

/** Áp dụng patch từ Harmonic Recommendation Engine lên state store. */
export function applyHarmonicRecommendation(
  rec: HarmonicRecommendation,
  state: HarmonicRecommendationApplyState
): HarmonicRecommendationApplyResult {
  const next: HarmonicRecommendationApplyResult = {
    tracks: state.tracks,
    measureChords: { ...state.measureChords },
    globalSettings: { ...state.globalSettings },
    messageVi: rec.reasonVi,
    messageEn: rec.reasonEn,
  };

  const patch = rec.patch;
  if (!patch || patch.action === "info_only") {
    return next;
  }

  if (patch.action === "modulate" && patch.modulateToKey) {
    next.modulateToKey = patch.modulateToKey;
    return next;
  }

  if (patch.measureChords) {
    next.measureChords = {
      ...next.measureChords,
      ...patch.measureChords,
    };
  }

  return next;
}
