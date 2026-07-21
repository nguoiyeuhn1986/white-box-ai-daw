/**
 * Phase 6.8 — Branded offline render request IDs.
 */

export type OfflineRenderRequestId = string & {
  readonly __brand: "OfflineRenderRequestId";
};

export function asOfflineRenderRequestId(
  value: string
): OfflineRenderRequestId {
  return value as OfflineRenderRequestId;
}

export function derivedOfflineRenderRequestId(input: {
  documentId: string;
  sourceRevision: number;
  playbackProjectionId: string;
  playbackConfigurationId: string;
  rangeFingerprint: string;
}): OfflineRenderRequestId {
  const parts = [
    input.documentId,
    String(input.sourceRevision),
    input.playbackProjectionId,
    input.playbackConfigurationId,
    input.rangeFingerprint,
  ];
  return asOfflineRenderRequestId(`offline-render-${parts.join(":")}`);
}
