export const FALLBACK_MIN_WIDTH = 360;
export const FALLBACK_MAX_WIDTH = 4096;
export const FALLBACK_MIN_HEIGHT = 200;
export const FALLBACK_MAX_HEIGHT = 8192;

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function clampFallbackDimension(
  value: number,
  fallback: number,
  min: number,
  max: number
): number {
  return Math.min(max, Math.max(min, finite(value, fallback)));
}

export function resolveFallbackGeometry(input: {
  visibleInstrumentCount: number;
  barsPerPage: number;
  staveWidth: number;
  paddingLeft: number;
  heightPerInstrument: number;
  heightPadding: number;
}): { width: number; height: number } {
  const instruments = Math.max(0, Math.floor(finite(input.visibleInstrumentCount, 0)));
  const bars = Math.max(1, Math.floor(finite(input.barsPerPage, 1)));
  const staveWidth = Math.max(0, finite(input.staveWidth, 0));
  const paddingLeft = Math.max(0, finite(input.paddingLeft, 0));
  const heightPerInstrument = Math.max(0, finite(input.heightPerInstrument, 0));
  const heightPadding = Math.max(0, finite(input.heightPadding, 0));

  return {
    width: clampFallbackDimension(
      paddingLeft + bars * staveWidth + 24,
      FALLBACK_MIN_WIDTH,
      FALLBACK_MIN_WIDTH,
      FALLBACK_MAX_WIDTH
    ),
    height: clampFallbackDimension(
      instruments * heightPerInstrument + heightPadding,
      FALLBACK_MIN_HEIGHT,
      FALLBACK_MIN_HEIGHT,
      FALLBACK_MAX_HEIGHT
    ),
  };
}
