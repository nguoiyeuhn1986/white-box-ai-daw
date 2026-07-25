/**
 * Phase 12.4 — Sequencer integration for durable semantic merge.
 */

import {
  normalizeSemanticMergeBranchSnapshot,
  resolveCollaborationConflict,
  type CollaborationOperation,
  type SemanticMergeBranchSnapshot,
} from "@/lib/collaboration";
import type { CollaborationDurableRepository } from "../repository";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  CollaborationServerResult,
  DurableCollaborationOperation,
  DurableCollaborationProject,
} from "../types";
import type { ServerSemanticMergeService } from "./service";

export type SemanticMergeSequencerContext = Readonly<{
  principal: AuthenticatedCollaborationPrincipal;
  operation: CollaborationOperation;
  project: DurableCollaborationProject;
  recent: readonly DurableCollaborationOperation[];
  headSnapshot: SemanticMergeBranchSnapshot;
  baseSnapshot: SemanticMergeBranchSnapshot;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
  semanticMergeEnabled: boolean;
}>;

export type SemanticMergeSequencerDecision =
  | Readonly<{ action: "continue" }>
  | Readonly<{
      action: "conflict";
      code: "OPERATION_CONFLICT" | "MERGE_REVIEW_REQUIRED";
      message: string;
      mergeSessionId?: string;
      classification?: string;
    }>
  | Readonly<{ action: "duplicate"; mergeSessionId: string }>;

export function recentOperationsRequireManualReview(
  recent: readonly DurableCollaborationOperation[],
  operation: CollaborationOperation
): boolean {
  for (const record of recent) {
    const resolution = resolveCollaborationConflict(
      record.operation,
      operation
    );
    if (resolution.relation === "manual") return true;
  }
  return false;
}

export async function evaluateSemanticMergeForSequencer(input: {
  service: ServerSemanticMergeService;
  repository: CollaborationDurableRepository;
  context: SemanticMergeSequencerContext;
}): Promise<CollaborationServerResult<SemanticMergeSequencerDecision>> {
  if (
    !recentOperationsRequireManualReview(
      input.context.recent,
      input.context.operation
    )
  ) {
    return { ok: true, value: { action: "continue" } };
  }

  const evaluation = await input.service.evaluateIncomingOperation({
    principal: input.context.principal,
    project: input.context.project,
    headSnapshot: normalizeSemanticMergeBranchSnapshot(input.context.headSnapshot),
    baseSnapshot: normalizeSemanticMergeBranchSnapshot(input.context.baseSnapshot),
    incomingOperation: input.context.operation,
    nowUnixMs: input.context.nowUnixMs,
    auditEventId: input.context.auditEventId,
  });
  if (!evaluation.ok) return evaluation;

  if (evaluation.value.action === "commit") {
    return { ok: true, value: { action: "continue" } };
  }
  if (evaluation.value.action === "duplicate") {
    return {
      ok: true,
      value: {
        action: "duplicate",
        mergeSessionId: String(evaluation.value.session.id),
      },
    };
  }

  if (!input.context.semanticMergeEnabled) {
    return {
      ok: true,
      value: {
        action: "conflict",
        code: "OPERATION_CONFLICT",
        message:
          "Concurrent structural/topology operation requires review",
      },
    };
  }

  return {
    ok: true,
    value: {
      action: "conflict",
      code: "MERGE_REVIEW_REQUIRED",
      message: "Semantic merge review is required before commit",
      mergeSessionId: String(evaluation.value.session.id),
      classification: evaluation.value.classification,
    },
  };
}
