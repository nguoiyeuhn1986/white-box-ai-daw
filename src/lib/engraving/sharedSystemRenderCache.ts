import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";

/**
 * Process-wide orchestral system artifact cache shared by Continuous and Page
 * View. Width remains part of each entry key, so mode-specific widths coexist.
 */
let sharedCache: SystemRenderCache | null = null;

export function getSharedOrchestralSystemRenderCache(): SystemRenderCache {
  if (!sharedCache) {
    sharedCache = new SystemRenderCache();
  }
  return sharedCache;
}

/** Test helper — replaces the shared instance. */
export function setSharedOrchestralSystemRenderCacheForTests(
  cache: SystemRenderCache | null
): void {
  sharedCache = cache;
}
