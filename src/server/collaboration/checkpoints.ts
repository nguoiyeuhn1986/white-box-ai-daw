/**
 * Phase 9.5 — Durable checkpoint creation, compaction, and recovery plans.
 */

import {
  buildCollaborationCheckpoint,
  createCollaborationOperationLog,
  deepFreezeCanonical,
  ingestConfirmedCollaborationOperation,
  validateCollaborationCheckpoint,
  type CollaborationCheckpointId,
  type CollaborationCommentState,
  type CollaborationProjectId,
  type CollaborationVectorClock,
} from "@/lib/collaboration";
import { authorizeCollaborationProjectAccess } from "./access";
import type { AuthoritativeCollaborationProjection } from "./projection";
import {
  durableCheckpointFrom,
  type CollaborationDurableRepository,
} from "./repository";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  CollaborationServerPolicy,
  CollaborationServerResult,
  DurableCollaborationAuditEvent,
  DurableCollaborationCheckpoint,
  DurableCollaborationOperation,
} from "./types";
import { DEFAULT_COLLABORATION_SERVER_POLICY } from "./types";

function checkpointAudit(input: {
  id: CollaborationAuditEventId;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  checkpointId: CollaborationCheckpointId;
  serverSequence: number;
  nowUnixMs: number;
}): DurableCollaborationAuditEvent {
  return deepFreezeCanonical({
    id: input.id,
    projectId: input.projectId,
    actorAccountId: input.principal.accountId,
    action: "checkpoint.committed",
    occurredAtUnixMs: input.nowUnixMs,
    targetId: String(input.checkpointId),
    metadata: { serverSequence: input.serverSequence },
  });
}

function acknowledgedVector(
  operations: readonly DurableCollaborationOperation[]
): CollaborationVectorClock {
  const vector: Record<string, number> = {};
  for (const record of operations) {
    const actor = String(record.operation.actorId);
    vector[actor] = Math.max(
      vector[actor] ?? 0,
      record.operation.clientSequence
    );
  }
  return deepFreezeCanonical(vector);
}

export async function createDurableCollaborationCheckpoint(input: {
  repository: CollaborationDurableRepository;
  projection: AuthoritativeCollaborationProjection;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  checkpointId: CollaborationCheckpointId;
  comments: CollaborationCommentState;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
  compact?: boolean;
  policy?: CollaborationServerPolicy;
}): Promise<CollaborationServerResult<DurableCollaborationCheckpoint>> {
  const access = await authorizeCollaborationProjectAccess({
    repository: input.repository,
    principal: input.principal,
    projectId: input.projectId,
    capability: "checkpoint",
    nowUnixMs: input.nowUnixMs,
  });
  if (!access.ok) return access;
  const project = access.value.project;
  const policy = input.policy ?? DEFAULT_COLLABORATION_SERVER_POLICY;
  const uncheckpointed =
    project.lastServerSequence - project.checkpointServerSequence;
  if (uncheckpointed > policy.maxReplayOperations) {
    return {
      ok: false,
      error: {
        code: "REPLAY_LIMIT_EXCEEDED",
        retryable: false,
        message: "Checkpoint interval exceeds configured replay bound",
      },
    };
  }
  const operations = await input.repository.listOperationsAfter(
    project.id,
    project.checkpointServerSequence,
    Math.max(1, policy.maxReplayOperations)
  );
  let log = createCollaborationOperationLog(
    project.checkpointServerSequence
  );
  for (const record of operations) {
    const ingested = ingestConfirmedCollaborationOperation({
      log,
      serverSequence: record.serverSequence,
      operation: record.operation,
      maxEntries: Math.max(1, policy.maxReplayOperations),
    });
    if (ingested.status === "rejected") {
      return {
        ok: false,
        error: {
          code: "CHECKPOINT_INVALID",
          retryable: false,
          message: "Durable operation log is not contiguous",
        },
      };
    }
    log = ingested.log;
  }
  if (log.lastServerSequence !== project.lastServerSequence) {
    return {
      ok: false,
      error: {
        code: "CHECKPOINT_INVALID",
        retryable: true,
        message: "Checkpoint operation replay did not reach project head",
      },
    };
  }
  const snapshot = await input.projection.snapshot(project.id);
  if (
    !snapshot ||
    snapshot.sourceRevision !== project.headRevision ||
    snapshot.sourceFingerprint !== project.headFingerprint
  ) {
    return {
      ok: false,
      error: {
        code: "CHECKPOINT_INVALID",
        retryable: true,
        message: "Authoritative snapshot does not match durable project head",
      },
    };
  }
  const checkpoint = buildCollaborationCheckpoint({
    id: input.checkpointId,
    projectId: project.id,
    createdBy: input.principal.actorId,
    createdAtUnixMs: input.nowUnixMs,
    log,
    acknowledgedVector: acknowledgedVector(operations),
    snapshot,
    comments: input.comments,
  });
  if (
    validateCollaborationCheckpoint(checkpoint).some(
      (diagnostic) => diagnostic.severity === "error"
    )
  ) {
    return {
      ok: false,
      error: {
        code: "CHECKPOINT_INVALID",
        retryable: false,
        message: "Generated collaboration checkpoint failed validation",
      },
    };
  }
  const durable = durableCheckpointFrom(checkpoint, input.nowUnixMs);
  const nextProject = deepFreezeCanonical({
    ...project,
    checkpointServerSequence: checkpoint.serverSequence,
    updatedAtUnixMs: input.nowUnixMs,
    version: project.version + 1,
  });
  const committed = await input.repository.commitCheckpoint({
    expectedProjectVersion: project.version,
    checkpoint: durable,
    nextProject,
    auditEvent: checkpointAudit({
      id: input.auditEventId,
      principal: input.principal,
      projectId: project.id,
      checkpointId: checkpoint.id,
      serverSequence: checkpoint.serverSequence,
      nowUnixMs: input.nowUnixMs,
    }),
  });
  if (committed.ok && input.compact !== false) {
    await input.repository.compactOperationsThrough(
      project.id,
      checkpoint.serverSequence
    );
  }
  return committed;
}

export type CollaborationRecoveryPlan = Readonly<{
  checkpoint?: DurableCollaborationCheckpoint;
  operations: readonly DurableCollaborationOperation[];
  projectHeadRevision: number;
  projectHeadFingerprint: string;
  projectLastServerSequence: number;
}>;

export async function buildCollaborationRecoveryPlan(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  afterServerSequence: number;
  nowUnixMs: number;
  policy?: CollaborationServerPolicy;
}): Promise<CollaborationServerResult<CollaborationRecoveryPlan>> {
  const access = await authorizeCollaborationProjectAccess({
    repository: input.repository,
    principal: input.principal,
    projectId: input.projectId,
    capability: "read",
    nowUnixMs: input.nowUnixMs,
  });
  if (!access.ok) return access;
  if (
    !Number.isSafeInteger(input.afterServerSequence) ||
    input.afterServerSequence < 0 ||
    input.afterServerSequence > access.value.project.lastServerSequence
  ) {
    return {
      ok: false,
      error: {
        code: "OPERATION_INVALID",
        retryable: false,
        message: "Recovery sequence is outside the project operation range",
      },
    };
  }
  const policy = input.policy ?? DEFAULT_COLLABORATION_SERVER_POLICY;
  const latest = await input.repository.latestCheckpoint(input.projectId);
  const requiresCheckpoint =
    input.afterServerSequence <
    access.value.project.checkpointServerSequence;
  if (requiresCheckpoint && !latest) {
    return {
      ok: false,
      error: {
        code: "CHECKPOINT_INVALID",
        retryable: false,
        message: "Compacted operation range has no durable checkpoint",
      },
    };
  }
  const replayAfter = requiresCheckpoint
    ? latest!.serverSequence
    : input.afterServerSequence;
  const replayCount =
    access.value.project.lastServerSequence - replayAfter;
  if (replayCount > policy.maxReplayOperations) {
    return {
      ok: false,
      error: {
        code: "REPLAY_LIMIT_EXCEEDED",
        retryable: false,
        message: "Recovery range exceeds configured replay bound",
      },
    };
  }
  const operations = await input.repository.listOperationsAfter(
    input.projectId,
    replayAfter,
    Math.max(1, policy.maxReplayOperations)
  );
  let expected = replayAfter + 1;
  for (const operation of operations) {
    if (operation.serverSequence !== expected) {
      return {
        ok: false,
        error: {
          code: "SEQUENCE_CONFLICT",
          retryable: false,
          message: "Durable recovery log contains a server sequence gap",
        },
      };
    }
    expected += 1;
  }
  if (expected - 1 !== access.value.project.lastServerSequence) {
    return {
      ok: false,
      error: {
        code: "SEQUENCE_CONFLICT",
        retryable: true,
        message: "Durable recovery plan did not reach project head",
      },
    };
  }
  return {
    ok: true,
    value: deepFreezeCanonical({
      ...(requiresCheckpoint && latest ? { checkpoint: latest } : {}),
      operations,
      projectHeadRevision: access.value.project.headRevision,
      projectHeadFingerprint: access.value.project.headFingerprint,
      projectLastServerSequence:
        access.value.project.lastServerSequence,
    }),
  };
}
