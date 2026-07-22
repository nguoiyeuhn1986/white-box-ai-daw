/**
 * Phase 7.9 — Persisted export preferences (not runtime jobs).
 */

import type { PersistedExportPreferences } from "./types";

export const EXPORT_PREFERENCES_STORAGE_KEY = "white-box-export-preferences-v1";

export function loadExportPreferences(): PersistedExportPreferences {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(EXPORT_PREFERENCES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersistedExportPreferences;
    return Object.freeze({ ...parsed });
  } catch {
    return {};
  }
}

export function saveExportPreferences(
  preferences: PersistedExportPreferences
): PersistedExportPreferences {
  const next = Object.freeze({ ...preferences });
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(EXPORT_PREFERENCES_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

export function mergeExportPreferences(
  partial: Partial<PersistedExportPreferences>
): PersistedExportPreferences {
  return saveExportPreferences({
    ...loadExportPreferences(),
    ...partial,
  });
}

export function persistedExportPreferenceKeys(): readonly string[] {
  return Object.freeze([
    "lastFormat",
    "lastSurfaceMode",
    "pitchDisplay",
    "warningsRequireConfirmation",
    "lastSafeDirectoryRef",
  ]);
}

export const FORBIDDEN_EXPORT_PERSISTENCE_KEYS = Object.freeze([
  "activeJobs",
  "cancellationTokens",
  "fileHandles",
  "temporaryBytes",
  "workerHandles",
  "progressState",
  "absolutePaths",
]);
