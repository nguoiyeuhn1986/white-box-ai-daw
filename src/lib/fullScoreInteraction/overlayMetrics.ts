/**
 * Phase 3B.6 — Overlay metrics (dev / diagnostics).
 *
 * Interaction-local only. Never touches engraving cache or EditRevision.
 */

export type FullScoreOverlayMetrics = {
  visibleOverlayItemCount: number;
  lastResolveDurationMs: number;
  staleGeometryDiscardCount: number;
};

export function createFullScoreOverlayMetrics(): FullScoreOverlayMetrics {
  return {
    visibleOverlayItemCount: 0,
    lastResolveDurationMs: 0,
    staleGeometryDiscardCount: 0,
  };
}
