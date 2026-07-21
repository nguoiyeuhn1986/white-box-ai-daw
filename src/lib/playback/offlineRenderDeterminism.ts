/**
 * Phase 6.8 — Deterministic offline render comparison helpers.
 */

import type { OfflineRenderPipelineResult } from "./offlineRenderTypes";

export const DEFAULT_OFFLINE_FLOAT_TOLERANCE = 1e-6;

export function offlineRenderWithinTolerance(
  a: OfflineRenderPipelineResult,
  b: OfflineRenderPipelineResult,
  tolerance = DEFAULT_OFFLINE_FLOAT_TOLERANCE
): boolean {
  if (a.status !== b.status) return false;
  if (a.files.length !== b.files.length) return false;
  if (a.manifest.durationSeconds - b.manifest.durationSeconds > tolerance) return false;

  for (let i = 0; i < a.files.length; i++) {
    const fileA = a.files[i]!;
    const fileB = b.files[i]!;
    if (fileA.stemId !== fileB.stemId) return false;
    if (fileA.frameCount !== fileB.frameCount) return false;
    if (fileA.data.length !== fileB.data.length) return false;
    for (let j = 0; j < fileA.data.length; j++) {
      if (fileA.data[j] !== fileB.data[j]) return false;
    }
  }
  return true;
}

export function offlineRenderIsDeterministic(
  a: OfflineRenderPipelineResult,
  b: OfflineRenderPipelineResult
): boolean {
  return offlineRenderWithinTolerance(a, b, 0);
}
