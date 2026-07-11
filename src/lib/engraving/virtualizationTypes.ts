/**
 * Phase 2E.1 — pure virtualization types for Continuous View.
 * Coordinates:
 * - logical: unscaled engraving space (VexFlow / layout y)
 * - pixel: viewport / scroll space after CSS zoom (pixel = logical * zoom)
 */

/** Stable system identity used by layout + virtual window. */
export type VirtualSystemId = string;

/** One vertically placed system in logical Continuous coordinates. */
export type VirtualSystemPlacement = {
  systemId: VirtualSystemId;
  systemIndex: number;
  /** Top edge in logical (unscaled) px. */
  y: number;
  /** Height in logical px. */
  height: number;
};

/** Inclusive index window into a sorted system list. */
export type VirtualSystemIndexRange = {
  /** Inclusive start index. */
  startIndex: number;
  /** Inclusive end index. */
  endIndex: number;
};

/** Empty / unresolved window. */
export type EmptyVirtualSystemWindow = {
  empty: true;
  startIndex: -1;
  endIndex: -1;
  visibleStartIndex: -1;
  visibleEndIndex: -1;
  overscanStartIndex: -1;
  overscanEndIndex: -1;
  systemCount: 0;
};

/** Non-empty resolved window with visible + overscan ranges. */
export type ResolvedVirtualSystemWindow = {
  empty: false;
  /** Visible systems intersecting the viewport (inclusive). */
  visibleStartIndex: number;
  visibleEndIndex: number;
  /** Visible expanded by overscan, clamped to [0, systemCount-1]. */
  overscanStartIndex: number;
  overscanEndIndex: number;
  /** Alias of overscan range — systems that should mount/render. */
  startIndex: number;
  endIndex: number;
  systemCount: number;
};

export type VirtualSystemWindow =
  | EmptyVirtualSystemWindow
  | ResolvedVirtualSystemWindow;

export type ViewportLogicalRect = {
  /** Logical scroll offset (top of viewport in content space). */
  scrollTopLogical: number;
  /** Logical viewport height. */
  viewportHeightLogical: number;
};

export type ResolveVirtualSystemWindowInput = {
  /** Systems sorted by ascending `y` (Continuous layout order). */
  systems: readonly VirtualSystemPlacement[];
  scrollTopLogical: number;
  viewportHeightLogical: number;
  /**
   * Extra systems before/after the visible range.
   * Default should be applied by the resolver (typically 1).
   */
  overscan?: number;
};

export type PixelLogicalZoom = {
  /** CSS zoom scale; must be > 0. */
  zoom: number;
};
