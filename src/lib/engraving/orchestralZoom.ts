export const ORCHESTRAL_ZOOM_MIN = 0.5;
export const ORCHESTRAL_ZOOM_MAX = 2;
export const ORCHESTRAL_ZOOM_STEP = 0.1;
export const ORCHESTRAL_ZOOM_DEFAULT = 1;

export const ORCHESTRAL_ZOOM_PRESETS = [
  0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2,
] as const;

export type OrchestralZoomMode =
  | { kind: "percentage"; value: number }
  | { kind: "fitWidth" };

export function clampOrchestralZoom(value: number): number {
  if (!Number.isFinite(value)) return ORCHESTRAL_ZOOM_DEFAULT;
  const stepped = Math.round(value * 100) / 100;
  return Math.min(ORCHESTRAL_ZOOM_MAX, Math.max(ORCHESTRAL_ZOOM_MIN, stepped));
}

export function zoomIn(value: number): number {
  return clampOrchestralZoom(value + ORCHESTRAL_ZOOM_STEP);
}

export function zoomOut(value: number): number {
  return clampOrchestralZoom(value - ORCHESTRAL_ZOOM_STEP);
}

export function resetZoom(): number {
  return ORCHESTRAL_ZOOM_DEFAULT;
}

/**
 * Fit Width scale = viewportWidth / unscaledContentWidth, clamped to zoom range.
 */
export function computeFitWidthScale(input: {
  viewportWidth: number;
  unscaledContentWidth: number;
  horizontalPadding?: number;
}): number {
  const padding = input.horizontalPadding ?? 24;
  const usable = Math.max(1, input.viewportWidth - padding);
  const content = Math.max(1, input.unscaledContentWidth);
  if (!Number.isFinite(usable) || !Number.isFinite(content) || content <= 0) {
    return ORCHESTRAL_ZOOM_DEFAULT;
  }
  return clampOrchestralZoom(usable / content);
}

export function resolveZoomScale(
  mode: OrchestralZoomMode,
  fitWidthInput?: {
    viewportWidth: number;
    unscaledContentWidth: number;
    horizontalPadding?: number;
  }
): number {
  if (mode.kind === "fitWidth") {
    if (!fitWidthInput) return ORCHESTRAL_ZOOM_DEFAULT;
    return computeFitWidthScale(fitWidthInput);
  }
  return clampOrchestralZoom(mode.value);
}

export function formatZoomPercent(scale: number): string {
  return `${Math.round(clampOrchestralZoom(scale) * 100)}%`;
}

export function nearestZoomPreset(value: number): number {
  const clamped = clampOrchestralZoom(value);
  let best: number = ORCHESTRAL_ZOOM_PRESETS[0];
  let bestDist = Math.abs(best - clamped);
  for (const preset of ORCHESTRAL_ZOOM_PRESETS) {
    const dist = Math.abs(preset - clamped);
    if (dist < bestDist) {
      best = preset;
      bestDist = dist;
    }
  }
  return best;
}

/** Explicit scaled layout box so overflow scroll metrics match visual scale. */
export function computeScaledContentBox(input: {
  unscaledWidth: number;
  unscaledHeight: number;
  scale: number;
}): { scaledWidth: number; scaledHeight: number; scale: number } {
  const scale = clampOrchestralZoom(input.scale);
  return {
    scale,
    scaledWidth: Math.max(1, Math.round(input.unscaledWidth * scale)),
    scaledHeight: Math.max(1, Math.round(input.unscaledHeight * scale)),
  };
}

export function computeScrollCapability(input: {
  viewportWidth: number;
  viewportHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  epsilon?: number;
}): { canScrollX: boolean; canScrollY: boolean } {
  const epsilon = input.epsilon ?? 2;
  return {
    canScrollX: input.scrollWidth > input.viewportWidth + epsilon,
    canScrollY: input.scrollHeight > input.viewportHeight + epsilon,
  };
}
