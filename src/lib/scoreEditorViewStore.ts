import type { HarmonyDisplayMode } from "@/types/harmonyTimeline";
import {
  normalizePitchMode,
  type ScorePitchMode,
  type AnyPitchModeInput,
} from "@/lib/orchestralScore/transposition/pitchMode";

export type ScoreLayoutMode = "full" | "part";
export type ScoreScrollMode = "page" | "continuous";
export type { ScorePitchMode };

export interface ScoreEditorViewState {
  layoutMode: ScoreLayoutMode;
  scrollMode: ScoreScrollMode;
  pitchMode: ScorePitchMode;
  harmonyLaneExpanded: boolean;
  harmonyDisplayMode: HarmonyDisplayMode;
  harmonyAnalysisMode: boolean;
  aiSuggestionsVisible: boolean;
  trackControlLaneVisible: boolean;
  focusInspectorVisible: boolean;
}

const STORAGE_KEY = "white-box-score-editor-view";

const DEFAULT_STATE: ScoreEditorViewState = {
  layoutMode: "full",
  scrollMode: "continuous",
  pitchMode: "concert",
  harmonyLaneExpanded: true,
  harmonyDisplayMode: "roman",
  harmonyAnalysisMode: false,
  aiSuggestionsVisible: true,
  trackControlLaneVisible: true,
  focusInspectorVisible: true,
};

function readPersistedState(): ScoreEditorViewState {
  if (typeof localStorage === "undefined") return DEFAULT_STATE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<ScoreEditorViewState> & {
      pitchMode?: AnyPitchModeInput;
    };
    return {
      ...DEFAULT_STATE,
      ...parsed,
      pitchMode: normalizePitchMode(parsed.pitchMode),
      harmonyDisplayMode:
        parsed.harmonyDisplayMode === "functional" ||
        parsed.harmonyDisplayMode === "jazz" ||
        parsed.harmonyDisplayMode === "roman"
          ? parsed.harmonyDisplayMode
          : DEFAULT_STATE.harmonyDisplayMode,
      aiSuggestionsVisible:
        typeof parsed.aiSuggestionsVisible === "boolean"
          ? parsed.aiSuggestionsVisible
          : DEFAULT_STATE.aiSuggestionsVisible,
      trackControlLaneVisible:
        typeof parsed.trackControlLaneVisible === "boolean"
          ? parsed.trackControlLaneVisible
          : DEFAULT_STATE.trackControlLaneVisible,
      focusInspectorVisible:
        typeof parsed.focusInspectorVisible === "boolean"
          ? parsed.focusInspectorVisible
          : DEFAULT_STATE.focusInspectorVisible,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function persistState(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

let state: ScoreEditorViewState = { ...DEFAULT_STATE };
let hydratedFromStorage = false;

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

/** Apply localStorage after mount so SSR/hydration snapshots stay DEFAULT. */
export function hydrateScoreEditorViewFromStorage(): void {
  if (hydratedFromStorage) return;
  hydratedFromStorage = true;
  const next = readPersistedState();
  state = next;
  emit();
}

export function getScoreEditorViewSnapshot(): ScoreEditorViewState {
  return state;
}

export function getScoreEditorViewServerSnapshot(): ScoreEditorViewState {
  return DEFAULT_STATE;
}

export function subscribeScoreEditorView(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetScoreEditorViewForTests(): void {
  state = { ...DEFAULT_STATE };
  hydratedFromStorage = false;
  emit();
}

export function setScoreLayoutMode(mode: ScoreLayoutMode) {
  if (state.layoutMode === mode) return;
  state = { ...state, layoutMode: mode };
  persistState();
  emit();
}

export function setScoreScrollMode(mode: ScoreScrollMode) {
  if (state.scrollMode === mode) return;
  state = { ...state, scrollMode: mode };
  persistState();
  emit();
}

/**
 * Pitch mode is a view/edit interpretation only.
 * Must not create musical history or mutate note data.
 */
export function setScorePitchMode(mode: AnyPitchModeInput) {
  const normalized = normalizePitchMode(mode);
  if (state.pitchMode === normalized) return;
  state = { ...state, pitchMode: normalized };
  persistState();
  emit();
}

export function setHarmonyLaneExpanded(expanded: boolean) {
  if (state.harmonyLaneExpanded === expanded) return;
  state = { ...state, harmonyLaneExpanded: expanded };
  persistState();
  emit();
}

export function setHarmonyDisplayMode(mode: HarmonyDisplayMode) {
  if (state.harmonyDisplayMode === mode) return;
  state = { ...state, harmonyDisplayMode: mode };
  persistState();
  emit();
}

export function setHarmonyAnalysisMode(enabled: boolean) {
  if (state.harmonyAnalysisMode === enabled) return;
  state = { ...state, harmonyAnalysisMode: enabled };
  persistState();
  emit();
}

export function setAiSuggestionsVisible(visible: boolean) {
  if (state.aiSuggestionsVisible === visible) return;
  state = { ...state, aiSuggestionsVisible: visible };
  persistState();
  emit();
}

export function setTrackControlLaneVisible(visible: boolean) {
  if (state.trackControlLaneVisible === visible) return;
  state = { ...state, trackControlLaneVisible: visible };
  persistState();
  emit();
}

export function setFocusInspectorVisible(visible: boolean) {
  if (state.focusInspectorVisible === visible) return;
  state = { ...state, focusInspectorVisible: visible };
  persistState();
  emit();
}
