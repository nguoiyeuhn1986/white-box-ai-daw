import { clampPageIndex } from "@/lib/engraving/orchestralViewResolver";

/**
 * Phase 2E.6 — which pages are mounted vs prefetched for Page View.
 * Only the current page is mounted in the DOM. Adjacent pages warm the
 * shared system artifact cache. Distant pages are neither mounted nor
 * actively prefetched on this pass.
 */
export type PageMountWindow = {
  /** Inclusive page index that must be in the DOM. */
  mountedPageIndex: number;
  /** Adjacent pages to warm into the system cache (not mounted). */
  prefetchPageIndices: number[];
  pageCount: number;
};

export function resolvePageMountWindow(
  pageIndex: number,
  pageCount: number
): PageMountWindow {
  const count = Math.max(1, Math.floor(pageCount) || 1);
  const mountedPageIndex = clampPageIndex(pageIndex, count);
  const prefetchPageIndices: number[] = [];

  const prev = mountedPageIndex - 1;
  const next = mountedPageIndex + 1;
  if (prev >= 0) prefetchPageIndices.push(prev);
  if (next < count) prefetchPageIndices.push(next);

  return {
    mountedPageIndex,
    prefetchPageIndices,
    pageCount: count,
  };
}

/** True when a page should be present in the React tree. */
export function isPageMounted(
  pageIndex: number,
  window: PageMountWindow
): boolean {
  return pageIndex === window.mountedPageIndex;
}

/** True when a page is an adjacent prefetch target (not mounted). */
export function isPagePrefetchTarget(
  pageIndex: number,
  window: PageMountWindow
): boolean {
  return window.prefetchPageIndices.includes(pageIndex);
}
