/**
 * Phase 12.4 — UI-safe merge review surface builder.
 */

import { deepFreezeCanonical } from "@/lib/collaboration";
import {
  validateMergeReviewSurfacePayload,
  type MergeReviewSurfacePayload,
} from "@/lib/collaboration/semanticMerge/protocol";
import type {
  DurableCollaborationMergeConflict,
  DurableCollaborationMergeSession,
} from "./repository";

export type MergeReviewSurfaceAccess = "resolve" | "readOnly";

export function buildMergeReviewSurface(input: {
  session: DurableCollaborationMergeSession;
  conflicts: readonly DurableCollaborationMergeConflict[];
  projectVersion: number;
  access: MergeReviewSurfaceAccess;
}): MergeReviewSurfacePayload {
  const surface = deepFreezeCanonical({
    mergeSessionId: String(input.session.id),
    projectVersion: input.projectVersion,
    headRevision: input.session.headRevision,
    headFingerprint: input.session.headFingerprint,
    planFingerprint: input.session.planFingerprint,
    requestFingerprint: input.session.requestFingerprint,
    classification: input.session.classification,
    conflicts: Object.freeze(
      input.conflicts.map((conflict) =>
        deepFreezeCanonical({
          conflictId: conflict.conflictId,
          scopeLabel: conflict.scopeLabel,
          entityLabel: conflict.entityLabel,
          classification: conflict.classification,
          relation: conflict.relation,
          disposition: conflict.disposition,
          candidateDispositions: Object.freeze(
            [...conflict.candidateDispositions].sort()
          ),
          resolutionState: conflict.resolutionState,
          submitterDisplayName: input.session.submitterDisplayName,
          submitterActorId: String(input.session.submitterActorId),
        })
      )
    ),
  });
  validateMergeReviewSurfacePayload(surface);
  return surface;
}

export function mergeReviewSurfaceIsReadOnly(access: MergeReviewSurfaceAccess): boolean {
  return access === "readOnly";
}
