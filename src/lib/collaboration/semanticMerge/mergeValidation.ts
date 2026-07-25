/**
 * Phase 12.2 — Semantic merge engine result validation.
 */

import { validateSemanticMergePlan, validateSemanticMergeRequest } from "./normalization";
import type { SemanticThreeWayMergeResult } from "./threeWayMerge";

export function validateSemanticThreeWayMergeResult(
  result: SemanticThreeWayMergeResult
): void {
  validateSemanticMergeRequest(result.request);
  validateSemanticMergePlan(result.plan);
  if (result.plan.requestId !== result.request.id) {
    throw new TypeError("Semantic merge plan request id mismatch");
  }
  if (result.proofs.length !== result.plan.resolutions.length) {
    throw new TypeError("Semantic merge proofs must align with resolutions");
  }
  for (const proof of result.proofs) {
    const resolution = result.plan.resolutions.find(
      (candidate) => String(candidate.conflictId) === proof.conflictId
    );
    if (!resolution) {
      throw new TypeError(`Missing resolution for proof ${proof.conflictId}`);
    }
    if (resolution.relation !== proof.relation) {
      throw new TypeError(`Proof relation mismatch for ${proof.conflictId}`);
    }
    if (resolution.disposition !== proof.disposition) {
      throw new TypeError(`Proof disposition mismatch for ${proof.conflictId}`);
    }
  }
  if (result.status === "noop" && result.createsRevision) {
    throw new TypeError("No-op merge results cannot create a revision");
  }
  if (result.status === "reject") {
    const hasReject = result.plan.resolutions.some(
      (resolution) => resolution.disposition === "reject"
    );
    if (!hasReject) {
      throw new TypeError("Rejected merge results require a reject disposition");
    }
  }
}

export function semanticMergeEngineResultIsImmutable(
  result: SemanticThreeWayMergeResult
): boolean {
  return (
    Object.isFrozen(result) &&
    Object.isFrozen(result.request) &&
    Object.isFrozen(result.plan) &&
    Object.isFrozen(result.proofs) &&
    Object.isFrozen(result.diagnostics)
  );
}
