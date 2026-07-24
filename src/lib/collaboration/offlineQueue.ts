/**
 * Phase 8.8 — Bounded offline operation queue with explicit retry state.
 */

import { deepFreezeCanonical } from "./canonicalJson";
import type {
  CollaborationDiagnostic,
  CollaborationOperation,
} from "./types";

export type PendingCollaborationOperation = Readonly<{
  operation: CollaborationOperation;
  attempts: number;
  nextAttemptAtUnixMs: number;
  lastErrorCode?: string;
}>;

export type CollaborationOfflineQueue = Readonly<{
  pending: readonly PendingCollaborationOperation[];
  quarantined: readonly PendingCollaborationOperation[];
}>;

export type OfflineQueueMutationResult = Readonly<{
  status: "applied" | "noop" | "rejected";
  queue: CollaborationOfflineQueue;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

export function createCollaborationOfflineQueue(): CollaborationOfflineQueue {
  return deepFreezeCanonical({ pending: [], quarantined: [] });
}

export function enqueueOfflineCollaborationOperation(input: {
  queue: CollaborationOfflineQueue;
  operation: CollaborationOperation;
  nowUnixMs: number;
  maxPending: number;
}): OfflineQueueMutationResult {
  const existing = input.queue.pending.find(
    (record) => record.operation.id === input.operation.id
  );
  if (existing) {
    if (
      existing.operation.contentFingerprint ===
      input.operation.contentFingerprint
    ) {
      return { status: "noop", queue: input.queue, diagnostics: [] };
    }
    return {
      status: "rejected",
      queue: input.queue,
      diagnostics: [
        {
          code: "COLLAB_OFFLINE_OPERATION_FORK",
          severity: "error",
          message: "Pending operation id has divergent content",
          operationId: input.operation.id,
        },
      ],
    };
  }
  if (input.queue.pending.length >= input.maxPending) {
    return {
      status: "rejected",
      queue: input.queue,
      diagnostics: [
        {
          code: "COLLAB_OFFLINE_QUEUE_FULL",
          severity: "error",
          message: "Offline operation queue reached configured capacity",
          operationId: input.operation.id,
        },
      ],
    };
  }
  return {
    status: "applied",
    queue: deepFreezeCanonical({
      ...input.queue,
      pending: [
        ...input.queue.pending,
        {
          operation: input.operation,
          attempts: 0,
          nextAttemptAtUnixMs: input.nowUnixMs,
        },
      ],
    }),
    diagnostics: [],
  };
}

export function markOfflineCollaborationAttempt(input: {
  queue: CollaborationOfflineQueue;
  operationId: string;
  nowUnixMs: number;
  errorCode?: string;
  baseDelayMs?: number;
  maxDelayMs?: number;
}): CollaborationOfflineQueue {
  const baseDelayMs = input.baseDelayMs ?? 250;
  const maxDelayMs = input.maxDelayMs ?? 30_000;
  let changed = false;
  const pending = input.queue.pending.map((record) => {
    if (String(record.operation.id) !== input.operationId) return record;
    changed = true;
    const attempts = record.attempts + 1;
    const delay = Math.min(
      maxDelayMs,
      baseDelayMs * 2 ** Math.min(attempts - 1, 16)
    );
    return {
      ...record,
      attempts,
      nextAttemptAtUnixMs: input.nowUnixMs + delay,
      ...(input.errorCode ? { lastErrorCode: input.errorCode } : {}),
    };
  });
  return changed
    ? deepFreezeCanonical({ ...input.queue, pending })
    : input.queue;
}

export function acknowledgeOfflineCollaborationOperation(
  queue: CollaborationOfflineQueue,
  operationId: string
): CollaborationOfflineQueue {
  const pending = queue.pending.filter(
    (record) => String(record.operation.id) !== operationId
  );
  return pending.length === queue.pending.length
    ? queue
    : deepFreezeCanonical({ ...queue, pending });
}

export function quarantineOfflineCollaborationOperation(input: {
  queue: CollaborationOfflineQueue;
  operationId: string;
  errorCode: string;
}): CollaborationOfflineQueue {
  const target = input.queue.pending.find(
    (record) => String(record.operation.id) === input.operationId
  );
  if (!target) return input.queue;
  return deepFreezeCanonical({
    pending: input.queue.pending.filter(
      (record) => String(record.operation.id) !== input.operationId
    ),
    quarantined: [
      ...input.queue.quarantined,
      { ...target, lastErrorCode: input.errorCode },
    ],
  });
}

export function quarantineExternalCollaborationOperation(input: {
  queue: CollaborationOfflineQueue;
  operation: CollaborationOperation;
  errorCode: string;
}): CollaborationOfflineQueue {
  const existing = input.queue.quarantined.find(
    (record) => record.operation.id === input.operation.id
  );
  if (existing) return input.queue;
  return deepFreezeCanonical({
    ...input.queue,
    quarantined: [
      ...input.queue.quarantined,
      {
        operation: input.operation,
        attempts: 0,
        nextAttemptAtUnixMs: 0,
        lastErrorCode: input.errorCode,
      },
    ],
  });
}

export function listDueOfflineCollaborationOperations(
  queue: CollaborationOfflineQueue,
  nowUnixMs: number,
  limit: number
): readonly PendingCollaborationOperation[] {
  return queue.pending
    .filter((record) => record.nextAttemptAtUnixMs <= nowUnixMs)
    .slice()
    .sort(
      (a, b) =>
        a.nextAttemptAtUnixMs - b.nextAttemptAtUnixMs ||
        a.operation.clientSequence - b.operation.clientSequence
    )
    .slice(0, Math.max(0, limit));
}
