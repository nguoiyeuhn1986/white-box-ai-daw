/**
 * Phase 12.1 — Validated semantic merge identities.
 */

import type {
  SemanticMergeConflictId,
  SemanticMergePlanId,
  SemanticMergeRequestId,
  SemanticMergeResolutionId,
} from "./types";

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function asSafeId<T extends string>(value: string, label: string): T {
  if (!SAFE_ID.test(value)) {
    throw new TypeError(
      `${label} must be 1-128 safe ASCII identifier characters`
    );
  }
  return value as T;
}

export function asSemanticMergeRequestId(
  value: string
): SemanticMergeRequestId {
  return asSafeId<SemanticMergeRequestId>(value, "semanticMergeRequestId");
}

export function asSemanticMergePlanId(value: string): SemanticMergePlanId {
  return asSafeId<SemanticMergePlanId>(value, "semanticMergePlanId");
}

export function asSemanticMergeConflictId(
  value: string
): SemanticMergeConflictId {
  return asSafeId<SemanticMergeConflictId>(value, "semanticMergeConflictId");
}

export function asSemanticMergeResolutionId(
  value: string
): SemanticMergeResolutionId {
  return asSafeId<SemanticMergeResolutionId>(
    value,
    "semanticMergeResolutionId"
  );
}
