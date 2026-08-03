/**
 * Phase 3E.2 — Narrow clipboard fragment store.
 * Outside score state. No OS/system clipboard integration.
 */

import type { ClipboardFragment } from "./types";
import { normalizeClipboardFragment } from "./fragment";

export type ClipboardFragmentStore = {
  read(): ClipboardFragment | null;
  write(fragment: ClipboardFragment): void;
  clear(): void;
};

/**
 * In-memory clipboard fragment store for tests and session orchestration.
 * Does not hold OrchestralScoreDocument or store methods.
 */
export function createInMemoryClipboardFragmentStore(
  initial: ClipboardFragment | null = null
): ClipboardFragmentStore {
  let current: ClipboardFragment | null = initial
    ? normalizeClipboardFragment(initial)
    : null;
  return {
    read() {
      return current ? normalizeClipboardFragment(current) : null;
    },
    write(fragment: ClipboardFragment) {
      current = normalizeClipboardFragment(fragment);
    },
    clear() {
      current = null;
    },
  };
}
