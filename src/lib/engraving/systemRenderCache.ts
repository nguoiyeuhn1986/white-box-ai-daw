import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import type { SystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";

export type SystemRenderCacheStats = {
  hits: number;
  misses: number;
  evictions: number;
  /** Current number of retained entries. */
  entries: number;
  /** Approximate retained payload bytes. */
  bytes: number;
  maxEntries: number;
  byteBudget: number;
};

export type SystemRenderCacheOptions = {
  /** Soft cap on entry count (LRU eviction). Default: 64. */
  maxEntries?: number;
  /** Soft cap on approximate retained bytes. Default: 16 MiB. */
  byteBudget?: number;
};

type CacheEntry = {
  key: SystemRenderCacheKey;
  artifact: OrchestralSystemArtifact;
  bytes: number;
};

export const DEFAULT_SYSTEM_RENDER_CACHE_MAX_ENTRIES = 64;
export const DEFAULT_SYSTEM_RENDER_CACHE_BYTE_BUDGET = 16 * 1024 * 1024;

/**
 * Approximate UTF-16 string cost + fixed metadata overhead.
 * Good enough for eviction budgeting; not an exact heap profiler.
 */
export function estimateOrchestralSystemArtifactBytes(
  artifact: OrchestralSystemArtifact
): number {
  const diagnosticsJson =
    artifact.diagnostics === null ? 0 : JSON.stringify(artifact.diagnostics).length * 2;
  return (
    128 +
    artifact.systemId.length * 2 +
    artifact.svgMarkup.length * 2 +
    diagnosticsJson
  );
}

/**
 * In-memory LRU cache of serializable orchestral system artifacts.
 * Phase 2E.4 — no page prefetch; callers decide what to insert.
 */
export class SystemRenderCache {
  private readonly maxEntries: number;
  private readonly byteBudget: number;
  /** Insertion order = LRU → MRU (Map preserves order). */
  private readonly map = new Map<SystemRenderCacheKey, CacheEntry>();
  private bytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(options: SystemRenderCacheOptions = {}) {
    this.maxEntries = Math.max(
      1,
      Math.floor(options.maxEntries ?? DEFAULT_SYSTEM_RENDER_CACHE_MAX_ENTRIES)
    );
    this.byteBudget = Math.max(
      1,
      Math.floor(options.byteBudget ?? DEFAULT_SYSTEM_RENDER_CACHE_BYTE_BUDGET)
    );
  }

  get(key: SystemRenderCacheKey): OrchestralSystemArtifact | undefined {
    const entry = this.map.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    // Refresh LRU position.
    this.map.delete(key);
    this.map.set(key, entry);
    this.hits += 1;
    return entry.artifact;
  }

  has(key: SystemRenderCacheKey): boolean {
    return this.map.has(key);
  }

  /**
   * Insert or replace an artifact. Returns false when the single entry cannot
   * fit the byte budget (entry is not stored).
   */
  set(key: SystemRenderCacheKey, artifact: OrchestralSystemArtifact): boolean {
    const bytes = estimateOrchestralSystemArtifactBytes(artifact);
    if (bytes > this.byteBudget) {
      // Oversized payloads are never retained.
      if (this.map.has(key)) {
        this.delete(key);
      }
      return false;
    }

    const existing = this.map.get(key);
    if (existing) {
      this.map.delete(key);
      this.bytes -= existing.bytes;
    }

    this.map.set(key, { key, artifact, bytes });
    this.bytes += bytes;
    this.evictToLimits();
    return this.map.has(key);
  }

  delete(key: SystemRenderCacheKey): boolean {
    const existing = this.map.get(key);
    if (!existing) return false;
    this.map.delete(key);
    this.bytes -= existing.bytes;
    return true;
  }

  clear(): void {
    this.map.clear();
    this.bytes = 0;
  }

  /** Drop every entry whose cache key belongs to one of the given system ids. */
  invalidateSystemIds(systemIds: readonly string[]): number {
    if (systemIds.length === 0) return 0;
    const targets = new Set(systemIds);
    let removed = 0;
    for (const key of [...this.map.keys()]) {
      const parts = key.split("|");
      // sys-art-v1|systemId|...
      const systemId = parts.length >= 2 ? parts[1] : undefined;
      if (!systemId || !targets.has(systemId)) continue;
      if (this.delete(key)) removed += 1;
    }
    return removed;
  }

  getStats(): SystemRenderCacheStats {
    return {
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      entries: this.map.size,
      bytes: this.bytes,
      maxEntries: this.maxEntries,
      byteBudget: this.byteBudget,
    };
  }

  /** Reset hit/miss/eviction counters without clearing entries. */
  resetStats(): void {
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
  }

  private evictToLimits(): void {
    while (
      this.map.size > this.maxEntries ||
      this.bytes > this.byteBudget
    ) {
      const oldestKey = this.map.keys().next().value as
        | SystemRenderCacheKey
        | undefined;
      if (oldestKey === undefined) break;
      const oldest = this.map.get(oldestKey);
      if (!oldest) {
        this.map.delete(oldestKey);
        continue;
      }
      this.map.delete(oldestKey);
      this.bytes -= oldest.bytes;
      this.evictions += 1;
    }
  }
}
