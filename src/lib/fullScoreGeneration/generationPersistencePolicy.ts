/**
 * Phase 5.10 — Canonical persistence boundary for generation artifacts.
 *
 * Save/load may keep applied notes/marks, narrow provenance, and section
 * semantics created by apply. Preview / provider / analysis caches stay out.
 */

export const CANONICAL_GENERATION_PERSISTED_FIELDS = Object.freeze([
  "appliedNotes",
  "appliedMarks",
  "appliedGenerationProvenance",
  "sectionSemantics",
] as const);

export type CanonicalGenerationPersistedField =
  (typeof CANONICAL_GENERATION_PERSISTED_FIELDS)[number];

export const FORBIDDEN_GENERATION_PERSISTENCE = Object.freeze([
  "activePreview",
  "previewOverlay",
  "previewGeometry",
  "providerPayload",
  "providerRawResponse",
  "sourceAnalysisCache",
  "candidateSearchGraph",
  "rejectedPlans",
  "repairUiState",
  "planLocalIdsAfterApply",
  "workflowSession",
  "apiKeys",
] as const);

export type ForbiddenGenerationPersistenceKey =
  (typeof FORBIDDEN_GENERATION_PERSISTENCE)[number];

export function isCanonicalGenerationPersistedField(
  key: string
): key is CanonicalGenerationPersistedField {
  return (CANONICAL_GENERATION_PERSISTED_FIELDS as readonly string[]).includes(
    key
  );
}

export function isForbiddenGenerationPersistenceKey(
  key: string
): key is ForbiddenGenerationPersistenceKey {
  return (FORBIDDEN_GENERATION_PERSISTENCE as readonly string[]).includes(key);
}

/** Assert a plain persistence payload has no forbidden generation keys. */
export function assertNoForbiddenGenerationPersistence(
  payload: Record<string, unknown>
): { ok: boolean; forbidden: string[] } {
  const forbidden = Object.keys(payload).filter((k) =>
    isForbiddenGenerationPersistenceKey(k)
  );
  return { ok: forbidden.length === 0, forbidden };
}
