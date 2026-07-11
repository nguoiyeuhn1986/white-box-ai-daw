export const ORCHESTRAL_ZOOM_MIN = 0.5;
export const ORCHESTRAL_ZOOM_MAX = 2;
export const ORCHESTRAL_ZOOM_STEP = 0.1;
export const ORCHESTRAL_ZOOM_DEFAULT = 1;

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
