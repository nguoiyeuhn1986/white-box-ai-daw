/**
 * Phase 3E.9 — Session clipboard fragment store (not in score history).
 */

import {
  createInMemoryClipboardFragmentStore,
  type ClipboardFragmentStore,
} from "@/lib/clipboard";

const store: ClipboardFragmentStore = createInMemoryClipboardFragmentStore();

/** Shared Full Score ↔ Current Part session clipboard (in-memory only). */
export function getFullScoreClipboardFragmentStore(): ClipboardFragmentStore {
  return store;
}

/** Test-only reset. */
export function resetFullScoreClipboardFragmentStoreForTests(): void {
  store.clear();
}
