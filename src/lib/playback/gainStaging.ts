/**
 * Phase 6.4 — Decibel ↔ linear gain conversion helpers.
 *
 * Model validation avoids hard clipping; limiting belongs to the audio backend.
 */

export function dbToLinearGain(db: number): number {
  if (!Number.isFinite(db)) return 0;
  if (db <= -120) return 0;
  return Math.pow(10, db / 20);
}

export function linearGainToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 0) return -120;
  return 20 * Math.log10(linear);
}

/** Round-trip helper for tests — preserves precision within tolerance. */
export function roundTripDb(db: number): number {
  return linearGainToDb(dbToLinearGain(db));
}
