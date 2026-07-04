export type ScoreLayoutMode = "full" | "part";
export type ScoreScrollMode = "page" | "continuous";
export type ScorePitchMode = "concert" | "transposed";

export interface ScoreEditorViewState {
  layoutMode: ScoreLayoutMode;
  scrollMode: ScoreScrollMode;
  pitchMode: ScorePitchMode;
}

let state: ScoreEditorViewState = {
  layoutMode: "full",
  scrollMode: "continuous",
  pitchMode: "concert",
};

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function getScoreEditorViewSnapshot(): ScoreEditorViewState {
  return state;
}

export function getScoreEditorViewServerSnapshot(): ScoreEditorViewState {
  return state;
}

export function subscribeScoreEditorView(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setScoreLayoutMode(mode: ScoreLayoutMode) {
  if (state.layoutMode === mode) return;
  state = { ...state, layoutMode: mode };
  emit();
}

export function setScoreScrollMode(mode: ScoreScrollMode) {
  if (state.scrollMode === mode) return;
  state = { ...state, scrollMode: mode };
  emit();
}

export function setScorePitchMode(mode: ScorePitchMode) {
  if (state.pitchMode === mode) return;
  state = { ...state, pitchMode: mode };
  emit();
}
