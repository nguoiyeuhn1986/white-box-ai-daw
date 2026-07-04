import type { LayoutCacheEntry } from "./types";

const MAX_ENTRIES = 48;

let hits = 0;
let misses = 0;

export class LayoutCache<T> {
  private readonly map = new Map<string, LayoutCacheEntry<T>>();

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) {
      misses++;
      return undefined;
    }
    hits++;
    entry.at = Date.now();
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.map.size >= MAX_ENTRIES) {
      let oldestKey: string | null = null;
      let oldestAt = Infinity;
      for (const [k, e] of this.map) {
        if (e.at < oldestAt) {
          oldestAt = e.at;
          oldestKey = k;
        }
      }
      if (oldestKey) this.map.delete(oldestKey);
    }
    this.map.set(key, { key, value, at: Date.now() });
  }

  clear(): void {
    this.map.clear();
  }
}

export const scoreLayoutCache = new LayoutCache<unknown>();

export function layoutCacheStats(): { hits: number; misses: number } {
  return { hits, misses };
}

export function fingerprintNotes(
  notes: { id: string; time: number; pitch: string; duration: number }[],
  measureBeats: number,
  minMeasures: number
): string {
  const head = notes
    .slice(0, 24)
    .map((n) => `${n.id}:${n.time}:${n.pitch}:${n.duration}`)
    .join("|");
  return `${head}::${notes.length}::${measureBeats}::${minMeasures}`;
}
