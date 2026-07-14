import type {
  EmptyVirtualSystemWindow,
  PixelLogicalZoom,
  ResolveVirtualSystemWindowInput,
  ResolvedVirtualSystemWindow,
  VirtualSystemIndexRange,
  VirtualSystemPlacement,
  VirtualSystemWindow,
} from "@/lib/engraving/virtualizationTypes";

export const DEFAULT_SYSTEM_OVERSCAN = 1;

export const EMPTY_VIRTUAL_SYSTEM_WINDOW: EmptyVirtualSystemWindow = {
  empty: true,
  startIndex: -1,
  endIndex: -1,
  visibleStartIndex: -1,
  visibleEndIndex: -1,
  overscanStartIndex: -1,
  overscanEndIndex: -1,
  systemCount: 0,
};

/** pixel → logical (unscaled engraving space). */
export function pixelToLogicalOffset(
  pixelOffset: number,
  zoom: number
): number {
  const scale = sanitizeZoom(zoom);
  return pixelOffset / scale;
}

/** logical → pixel (CSS-scaled scroll/viewport space). */
export function logicalToPixelOffset(
  logicalOffset: number,
  zoom: number
): number {
  return logicalOffset * sanitizeZoom(zoom);
}

export function pixelRectToLogical(input: {
  scrollTopPx: number;
  viewportHeightPx: number;
  zoom: number;
}): { scrollTopLogical: number; viewportHeightLogical: number } {
  return {
    scrollTopLogical: pixelToLogicalOffset(input.scrollTopPx, input.zoom),
    viewportHeightLogical: pixelToLogicalOffset(
      input.viewportHeightPx,
      input.zoom
    ),
  };
}

export function logicalRectToPixel(input: {
  scrollTopLogical: number;
  viewportHeightLogical: number;
  zoom: number;
}): { scrollTopPx: number; viewportHeightPx: number } {
  return {
    scrollTopPx: logicalToPixelOffset(input.scrollTopLogical, input.zoom),
    viewportHeightPx: logicalToPixelOffset(
      input.viewportHeightLogical,
      input.zoom
    ),
  };
}

export function clampZoom(zoom: number, min = 0.01, max = 8): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(max, Math.max(min, zoom));
}

function sanitizeZoom(zoom: number): number {
  const z = clampZoom(zoom);
  return z > 0 ? z : 1;
}

/** Clamp an inclusive index range into [0, systemCount - 1]. */
export function clampSystemIndexRange(
  range: VirtualSystemIndexRange,
  systemCount: number
): VirtualSystemIndexRange | EmptyVirtualSystemWindow {
  if (systemCount <= 0) return EMPTY_VIRTUAL_SYSTEM_WINDOW;
  const startIndex = Math.max(0, Math.min(systemCount - 1, range.startIndex));
  const endIndex = Math.max(0, Math.min(systemCount - 1, range.endIndex));
  if (startIndex > endIndex) {
    return { startIndex: endIndex, endIndex: startIndex };
  }
  return { startIndex, endIndex };
}

export function clampScrollTopLogical(
  scrollTopLogical: number,
  contentHeightLogical: number,
  viewportHeightLogical: number
): number {
  if (!Number.isFinite(scrollTopLogical)) return 0;
  const maxScroll = Math.max(
    0,
    contentHeightLogical - Math.max(0, viewportHeightLogical)
  );
  return Math.min(maxScroll, Math.max(0, scrollTopLogical));
}

/**
 * First index whose system bottom (y + height) is > offset.
 * Systems are sorted by ascending y.
 */
export function lowerBoundSystemIndexByOffset(
  systems: readonly VirtualSystemPlacement[],
  offsetLogical: number
): number {
  let lo = 0;
  let hi = systems.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const system = systems[mid]!;
    if (system.y + system.height <= offsetLogical) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * First index whose system top y is >= offset.
 */
export function lowerBoundSystemIndexByTop(
  systems: readonly VirtualSystemPlacement[],
  offsetLogical: number
): number {
  let lo = 0;
  let hi = systems.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (systems[mid]!.y < offsetLogical) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Inclusive visible index range for systems intersecting
 * [scrollTop, scrollTop + viewportHeight) in logical space.
 */
export function resolveVisibleSystemRange(
  systems: readonly VirtualSystemPlacement[],
  scrollTopLogical: number,
  viewportHeightLogical: number
): VirtualSystemIndexRange | EmptyVirtualSystemWindow {
  if (systems.length === 0) return EMPTY_VIRTUAL_SYSTEM_WINDOW;

  const viewTop = scrollTopLogical;
  const viewBottom = scrollTopLogical + Math.max(0, viewportHeightLogical);

  // First system that is not entirely above the viewport.
  let startIndex = lowerBoundSystemIndexByOffset(systems, viewTop);
  if (startIndex >= systems.length) return EMPTY_VIRTUAL_SYSTEM_WINDOW;

  // First system whose top is at/after the viewport bottom → last visible is mid-1.
  const endExclusive = lowerBoundSystemIndexByTop(systems, viewBottom);
  if (endExclusive <= startIndex) {
    // Viewport has zero height or sits inside a single system gap — keep start if it intersects.
    const system = systems[startIndex]!;
    if (system.y < viewBottom && system.y + system.height > viewTop) {
      return { startIndex, endIndex: startIndex };
    }
    return EMPTY_VIRTUAL_SYSTEM_WINDOW;
  }

  let endIndex = endExclusive - 1;

  // Guard: ensure endpoints actually intersect (gaps / float edge cases).
  while (
    startIndex <= endIndex &&
    systems[startIndex]!.y + systems[startIndex]!.height <= viewTop
  ) {
    startIndex += 1;
  }
  while (endIndex >= startIndex && systems[endIndex]!.y >= viewBottom) {
    endIndex -= 1;
  }

  if (startIndex > endIndex) return EMPTY_VIRTUAL_SYSTEM_WINDOW;
  return { startIndex, endIndex };
}

export function expandRangeWithOverscan(
  range: VirtualSystemIndexRange,
  systemCount: number,
  overscan: number
): VirtualSystemIndexRange | EmptyVirtualSystemWindow {
  if (systemCount <= 0) return EMPTY_VIRTUAL_SYSTEM_WINDOW;
  const pad = Math.max(0, Math.floor(overscan));
  return clampSystemIndexRange(
    {
      startIndex: range.startIndex - pad,
      endIndex: range.endIndex + pad,
    },
    systemCount
  );
}

/**
 * Resolve the virtual mount window for Continuous View.
 * Pure: no DOM, React, or VexFlow.
 */
export function resolveVirtualSystemWindow(
  input: ResolveVirtualSystemWindowInput
): VirtualSystemWindow {
  const systems = input.systems;
  const systemCount = systems.length;
  if (systemCount === 0) return EMPTY_VIRTUAL_SYSTEM_WINDOW;

  const visible = resolveVisibleSystemRange(
    systems,
    input.scrollTopLogical,
    input.viewportHeightLogical
  );
  if ("empty" in visible && visible.empty) {
    return EMPTY_VIRTUAL_SYSTEM_WINDOW;
  }

  const visibleRange = visible as VirtualSystemIndexRange;
  const overscan = input.overscan ?? DEFAULT_SYSTEM_OVERSCAN;
  const withOverscan = expandRangeWithOverscan(
    visibleRange,
    systemCount,
    overscan
  );
  if ("empty" in withOverscan && withOverscan.empty) {
    return EMPTY_VIRTUAL_SYSTEM_WINDOW;
  }

  const mount = withOverscan as VirtualSystemIndexRange;
  const resolved: ResolvedVirtualSystemWindow = {
    empty: false,
    visibleStartIndex: visibleRange.startIndex,
    visibleEndIndex: visibleRange.endIndex,
    overscanStartIndex: mount.startIndex,
    overscanEndIndex: mount.endIndex,
    startIndex: mount.startIndex,
    endIndex: mount.endIndex,
    systemCount,
  };
  return resolved;
}

/** Slice placements for a resolved (non-empty) window. */
export function sliceSystemsForWindow<T extends VirtualSystemPlacement>(
  systems: readonly T[],
  window: VirtualSystemWindow
): T[] {
  if (window.empty) return [];
  return systems.slice(window.startIndex, window.endIndex + 1);
}

/** Convenience: pixel viewport → virtual window via zoom. */
export function resolveVirtualSystemWindowFromPixels(input: {
  systems: readonly VirtualSystemPlacement[];
  scrollTopPx: number;
  viewportHeightPx: number;
  zoom: number;
  overscan?: number;
}): VirtualSystemWindow {
  const logical = pixelRectToLogical({
    scrollTopPx: input.scrollTopPx,
    viewportHeightPx: input.viewportHeightPx,
    zoom: input.zoom,
  });
  return resolveVirtualSystemWindow({
    systems: input.systems,
    scrollTopLogical: logical.scrollTopLogical,
    viewportHeightLogical: logical.viewportHeightLogical,
    overscan: input.overscan,
  });
}

export type { PixelLogicalZoom };
