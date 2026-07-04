import type { CompositionTimelineViewport } from "@/types/compositionTimeline";

const SERVER_VIEWPORT: CompositionTimelineViewport = {
  zoom: 1,
  scrollMeasure: 0,
  overview: false,
  minimapVisible: true,
  loopRegion: null,
  selectionRange: null,
};

let viewport: CompositionTimelineViewport = { ...SERVER_VIEWPORT };

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function rebuild(partial: Partial<CompositionTimelineViewport>) {
  viewport = { ...viewport, ...partial };
  emit();
}

export function subscribeCompositionTimeline(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCompositionTimelineSnapshot(): CompositionTimelineViewport {
  return viewport;
}

export function getCompositionTimelineServerSnapshot(): CompositionTimelineViewport {
  return SERVER_VIEWPORT;
}

export function setTimelineZoom(zoom: number): void {
  rebuild({ zoom: Math.min(3, Math.max(0.4, zoom)) });
}

export function zoomTimelineIn(): void {
  setTimelineZoom(viewport.zoom + 0.2);
}

export function zoomTimelineOut(): void {
  setTimelineZoom(viewport.zoom - 0.2);
}

export function setTimelineScrollMeasure(scrollMeasure: number): void {
  rebuild({ scrollMeasure: Math.max(0, scrollMeasure) });
}

export function toggleTimelineOverview(): void {
  rebuild({ overview: !viewport.overview });
}

export function toggleTimelineMinimap(): void {
  rebuild({ minimapVisible: !viewport.minimapVisible });
}

export function setTimelineLoopRegion(
  region: { start: number; end: number } | null
): void {
  rebuild({ loopRegion: region });
}

export function toggleTimelineLoop(measure: number, totalMeasures: number): void {
  if (viewport.loopRegion) {
    rebuild({ loopRegion: null });
    return;
  }
  const end = Math.min(totalMeasures - 1, measure + 3);
  rebuild({ loopRegion: { start: measure, end } });
}

export function setTimelineSelectionRange(
  range: { start: number; end: number } | null
): void {
  rebuild({ selectionRange: range });
}

export function resetCompositionTimelineForTests(): void {
  viewport = { ...SERVER_VIEWPORT };
  emit();
}
