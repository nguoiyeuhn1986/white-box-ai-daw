/**
 * Phase 8.1 — Validated collaboration identities.
 */

import type {
  CollaborationActorId,
  CollaborationCheckpointId,
  CollaborationCommentId,
  CollaborationCommentThreadId,
  CollaborationOperationId,
  CollaborationProjectId,
  CollaborationSessionId,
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
export function asCollaborationActorId(value: string): CollaborationActorId {
  return asSafeId<CollaborationActorId>(value, "actorId");
}

export function asCollaborationSessionId(value: string): CollaborationSessionId {
  return asSafeId<CollaborationSessionId>(value, "sessionId");
}

export function asCollaborationProjectId(value: string): CollaborationProjectId {
  return asSafeId<CollaborationProjectId>(value, "projectId");
}

export function asCollaborationOperationId(
  value: string
): CollaborationOperationId {
  return asSafeId<CollaborationOperationId>(value, "operationId");
}

export function asCollaborationCommentThreadId(
  value: string
): CollaborationCommentThreadId {
  return asSafeId<CollaborationCommentThreadId>(value, "commentThreadId");
}

export function asCollaborationCommentId(
  value: string
): CollaborationCommentId {
  return asSafeId<CollaborationCommentId>(value, "commentId");
}

export function asCollaborationCheckpointId(
  value: string
): CollaborationCheckpointId {
  return asSafeId<CollaborationCheckpointId>(value, "checkpointId");
}

export function collaborationOperationId(
  actorId: CollaborationActorId,
  clientSequence: number
): CollaborationOperationId {
  if (!Number.isSafeInteger(clientSequence) || clientSequence < 1) {
    throw new TypeError("clientSequence must be a positive safe integer");
  }
  return asCollaborationOperationId(
    `op:${String(actorId)}:${String(clientSequence)}`
  );
}
