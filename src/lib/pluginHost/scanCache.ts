/**
 * Phase 6.7 — Plugin scan cache (separate from score state).
 */

import type { AudioPluginDescriptorId } from "./identity";
import type { AudioPluginDescriptor, AudioPluginInstallationLocation } from "./types";

export type PluginScanCacheEntry = {
  readonly scannedAtMs: number;
  readonly descriptors: readonly AudioPluginDescriptor[];
  readonly installations: readonly AudioPluginInstallationLocation[];
  readonly quarantinedDescriptorIds: readonly AudioPluginDescriptorId[];
};

export type PluginScanCache = {
  get(): PluginScanCacheEntry | undefined;
  set(entry: PluginScanCacheEntry): PluginScanCache;
  clear(): PluginScanCache;
};

export function createPluginScanCache(
  initial?: PluginScanCacheEntry
): PluginScanCache {
  let entry = initial;

  return Object.freeze({
    get() {
      return entry;
    },
    set(next: PluginScanCacheEntry) {
      entry = Object.freeze({
        ...next,
        descriptors: Object.freeze([...next.descriptors]),
        installations: Object.freeze([...next.installations]),
        quarantinedDescriptorIds: Object.freeze([
          ...next.quarantinedDescriptorIds,
        ]),
      });
      return createPluginScanCache(entry);
    },
    clear() {
      entry = undefined;
      return createPluginScanCache();
    },
  });
}
