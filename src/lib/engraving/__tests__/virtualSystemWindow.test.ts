import { describe, expect, it } from "vitest";
import type { VirtualSystemPlacement } from "@/lib/engraving/virtualizationTypes";
import {
  DEFAULT_SYSTEM_OVERSCAN,
  EMPTY_VIRTUAL_SYSTEM_WINDOW,
  clampScrollTopLogical,
  clampSystemIndexRange,
  clampZoom,
  expandRangeWithOverscan,
  logicalToPixelOffset,
  lowerBoundSystemIndexByOffset,
  lowerBoundSystemIndexByTop,
  pixelRectToLogical,
  pixelToLogicalOffset,
  resolveVirtualSystemWindow,
  resolveVirtualSystemWindowFromPixels,
  resolveVisibleSystemRange,
  sliceSystemsForWindow,
} from "@/lib/engraving/virtualSystemWindow";

function place(
  index: number,
  y: number,
  height: number
): VirtualSystemPlacement {
  return {
    systemId: `sys-${index}`,
    systemIndex: index,
    y,
    height,
  };
}

/** Five systems of height 100 stacked with no gap: [0,100), [100,200), ... */
function stackedSystems(count = 5, height = 100): VirtualSystemPlacement[] {
  return Array.from({ length: count }, (_, i) => place(i, i * height, height));
}

describe("Phase 2E.1 — virtual system range resolver", () => {
  describe("pixel ↔ logical", () => {
    it("converts pixel to logical with zoom", () => {
      expect(pixelToLogicalOffset(200, 2)).toBe(100);
      expect(pixelToLogicalOffset(100, 0.5)).toBe(200);
      expect(pixelToLogicalOffset(0, 1)).toBe(0);
    });

    it("converts logical to pixel with zoom", () => {
      expect(logicalToPixelOffset(100, 2)).toBe(200);
      expect(logicalToPixelOffset(200, 0.5)).toBe(100);
    });

    it("round-trips pixel ↔ logical", () => {
      const zoom = 1.25;
      const logical = 480;
      const pixel = logicalToPixelOffset(logical, zoom);
      expect(pixelToLogicalOffset(pixel, zoom)).toBeCloseTo(logical, 10);
    });

    it("pixelRectToLogical scales both scroll and viewport height", () => {
      expect(
        pixelRectToLogical({
          scrollTopPx: 250,
          viewportHeightPx: 500,
          zoom: 2,
        })
      ).toEqual({
        scrollTopLogical: 125,
        viewportHeightLogical: 250,
      });
    });

    it("clampZoom rejects non-finite and clamps bounds", () => {
      expect(clampZoom(Number.NaN)).toBe(1);
      expect(clampZoom(0)).toBe(0.01);
      expect(clampZoom(100)).toBe(8);
      expect(clampZoom(1.5)).toBe(1.5);
    });
  });

  describe("binary search bounds", () => {
    const systems = stackedSystems(5);

    it("lowerBoundSystemIndexByOffset finds first system not fully above offset", () => {
      expect(lowerBoundSystemIndexByOffset(systems, 0)).toBe(0);
      expect(lowerBoundSystemIndexByOffset(systems, 100)).toBe(1);
      expect(lowerBoundSystemIndexByOffset(systems, 250)).toBe(2);
      expect(lowerBoundSystemIndexByOffset(systems, 500)).toBe(5);
    });

    it("lowerBoundSystemIndexByTop finds first system at/after offset", () => {
      expect(lowerBoundSystemIndexByTop(systems, 0)).toBe(0);
      expect(lowerBoundSystemIndexByTop(systems, 100)).toBe(1);
      expect(lowerBoundSystemIndexByTop(systems, 99)).toBe(1);
      expect(lowerBoundSystemIndexByTop(systems, 500)).toBe(5);
    });
  });

  describe("visible range", () => {
    const systems = stackedSystems(5);

    it("returns empty for empty systems", () => {
      expect(resolveVisibleSystemRange([], 0, 400)).toEqual(
        EMPTY_VIRTUAL_SYSTEM_WINDOW
      );
    });

    it("returns the intersecting inclusive range", () => {
      expect(resolveVisibleSystemRange(systems, 0, 150)).toEqual({
        startIndex: 0,
        endIndex: 1,
      });
      expect(resolveVisibleSystemRange(systems, 120, 100)).toEqual({
        startIndex: 1,
        endIndex: 2,
      });
      expect(resolveVisibleSystemRange(systems, 400, 100)).toEqual({
        startIndex: 4,
        endIndex: 4,
      });
    });

    it("returns empty when viewport is entirely past content", () => {
      expect(resolveVisibleSystemRange(systems, 1000, 200)).toEqual(
        EMPTY_VIRTUAL_SYSTEM_WINDOW
      );
    });

    it("handles zero-height viewport inside a system", () => {
      expect(resolveVisibleSystemRange(systems, 50, 0)).toEqual({
        startIndex: 0,
        endIndex: 0,
      });
    });
  });

  describe("overscan + clamp", () => {
    it("expandRangeWithOverscan pads and clamps", () => {
      expect(
        expandRangeWithOverscan({ startIndex: 0, endIndex: 0 }, 5, 1)
      ).toEqual({ startIndex: 0, endIndex: 1 });
      expect(
        expandRangeWithOverscan({ startIndex: 2, endIndex: 3 }, 5, 2)
      ).toEqual({ startIndex: 0, endIndex: 4 });
      expect(
        expandRangeWithOverscan({ startIndex: 4, endIndex: 4 }, 5, 1)
      ).toEqual({ startIndex: 3, endIndex: 4 });
    });

    it("clampSystemIndexRange handles empty and inverted ranges", () => {
      expect(clampSystemIndexRange({ startIndex: 0, endIndex: 2 }, 0)).toEqual(
        EMPTY_VIRTUAL_SYSTEM_WINDOW
      );
      expect(clampSystemIndexRange({ startIndex: 3, endIndex: 1 }, 5)).toEqual({
        startIndex: 1,
        endIndex: 3,
      });
    });

    it("clampScrollTopLogical clamps to content", () => {
      expect(clampScrollTopLogical(-10, 1000, 200)).toBe(0);
      expect(clampScrollTopLogical(900, 1000, 200)).toBe(800);
      expect(clampScrollTopLogical(100, 1000, 200)).toBe(100);
    });
  });

  describe("resolveVirtualSystemWindow", () => {
    const systems = stackedSystems(5);

    it("returns empty state for no systems", () => {
      expect(
        resolveVirtualSystemWindow({
          systems: [],
          scrollTopLogical: 0,
          viewportHeightLogical: 400,
        })
      ).toEqual(EMPTY_VIRTUAL_SYSTEM_WINDOW);
    });

    it("applies default overscan of 1", () => {
      expect(DEFAULT_SYSTEM_OVERSCAN).toBe(1);
      const window = resolveVirtualSystemWindow({
        systems,
        scrollTopLogical: 0,
        viewportHeightLogical: 100,
      });
      expect(window.empty).toBe(false);
      if (window.empty) return;
      expect(window.visibleStartIndex).toBe(0);
      expect(window.visibleEndIndex).toBe(0);
      expect(window.overscanStartIndex).toBe(0);
      expect(window.overscanEndIndex).toBe(1);
      expect(window.startIndex).toBe(0);
      expect(window.endIndex).toBe(1);
      expect(window.systemCount).toBe(5);
    });

    it("overscan can be disabled", () => {
      const window = resolveVirtualSystemWindow({
        systems,
        scrollTopLogical: 200,
        viewportHeightLogical: 100,
        overscan: 0,
      });
      expect(window.empty).toBe(false);
      if (window.empty) return;
      expect(window.visibleStartIndex).toBe(2);
      expect(window.visibleEndIndex).toBe(2);
      expect(window.startIndex).toBe(2);
      expect(window.endIndex).toBe(2);
    });

    it("sliceSystemsForWindow returns mountable placements", () => {
      const window = resolveVirtualSystemWindow({
        systems,
        scrollTopLogical: 150,
        viewportHeightLogical: 100,
        overscan: 1,
      });
      const slice = sliceSystemsForWindow(systems, window);
      expect(slice.map((s) => s.systemIndex)).toEqual([0, 1, 2, 3]);
    });

    it("resolveVirtualSystemWindowFromPixels uses zoom", () => {
      // At zoom=2, 200px scroll = 100 logical → system 1 visible.
      const window = resolveVirtualSystemWindowFromPixels({
        systems,
        scrollTopPx: 200,
        viewportHeightPx: 200,
        zoom: 2,
        overscan: 0,
      });
      expect(window.empty).toBe(false);
      if (window.empty) return;
      expect(window.visibleStartIndex).toBe(1);
      expect(window.visibleEndIndex).toBe(1);
    });
  });
});
