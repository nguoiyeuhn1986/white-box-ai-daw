export const CORRUPT_SCORE_KEY_PREFIX = "white-box-score-corrupt-";

export type PersistedScoreRecoveryLog = {
  reason: string;
  backupKey?: string;
  timestamp: string;
};

export function corruptScoreBackupKey(timestamp = Date.now()): string {
  return `${CORRUPT_SCORE_KEY_PREFIX}${timestamp}`;
}

export function backupCorruptPersistedPayload(
  raw: string,
  reason: string
): string | null {
  if (typeof localStorage === "undefined") {
    logPersistedScoreRecoveryWarning(reason);
    return null;
  }

  const backupKey = corruptScoreBackupKey();
  try {
    localStorage.setItem(backupKey, raw);
    logPersistedScoreRecoveryWarning(reason, backupKey);
    return backupKey;
  } catch {
    logPersistedScoreRecoveryWarning(`${reason} (backup write failed)`);
    return null;
  }
}

export function logPersistedScoreRecoveryWarning(
  reason: string,
  backupKey?: string
): void {
  const entry: PersistedScoreRecoveryLog = {
    reason,
    backupKey,
    timestamp: new Date().toISOString(),
  };

  if (typeof console !== "undefined" && typeof console.warn === "function") {
    console.warn("[OrchestralScore] Persisted score recovery", entry);
  }
}
