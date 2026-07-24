/**
 * Phase 8.9 — Pure collaboration session runtime.
 *
 * The session coordinates clocks, permissions, pending operations, confirmed
 * ordering, conflicts, presence, and review metadata. Applying score edits is
 * intentionally delegated to commandBridge.ts.
 */

import type { EditTransaction } from "@/lib/editing/commandBus";
import {
  createCollaborationClock,
  observeCollaborationClock,
  tickCollaborationClock,
  type CollaborationClock,
} from "./clock";
import {
  createCollaborationCommentState,
  type CollaborationCommentState,
} from "./comments";
import { resolveCollaborationConflict } from "./conflictResolution";
import { deepFreezeCanonical } from "./canonicalJson";
import {
  acknowledgeOfflineCollaborationOperation,
  createCollaborationOfflineQueue,
  enqueueOfflineCollaborationOperation,
  quarantineExternalCollaborationOperation,
  quarantineOfflineCollaborationOperation,
  type CollaborationOfflineQueue,
} from "./offlineQueue";
import {
  createCollaborationOperationLog,
  ingestConfirmedCollaborationOperation,
  type CollaborationOperationLog,
} from "./operationLog";
import {
  createCollaborationOperation,
  validateCollaborationOperation,
} from "./operation";
import { authorizeCollaborationOperation } from "./permissions";
import {
  createCollaborationPresenceState,
  type CollaborationPresenceState,
} from "./presence";
import type {
  CollaborationActorId,
  CollaborationConnectionStatus,
  CollaborationDiagnostic,
  CollaborationOperation,
  CollaborationParticipant,
  CollaborationProjectId,
  CollaborationRole,
  CollaborationScope,
  CollaborationSessionId,
  CollaborationSessionPolicy,
} from "./types";
import { DEFAULT_COLLABORATION_SESSION_POLICY } from "./types";

export type CollaborationSessionState = Readonly<{
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  localActorId: CollaborationActorId;
  connectionStatus: CollaborationConnectionStatus;
  participants: readonly CollaborationParticipant[];
  clock: CollaborationClock;
  operationLog: CollaborationOperationLog;
  offlineQueue: CollaborationOfflineQueue;
  /** Confirmed remote operations awaiting command-bus completion. */
  remoteApplications: readonly CollaborationOperation[];
  presence: CollaborationPresenceState;
  comments: CollaborationCommentState;
  policy: CollaborationSessionPolicy;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

export type QueueLocalCollaborationEditResult = Readonly<{
  status: "queued" | "rejected";
  state: CollaborationSessionState;
  operation?: CollaborationOperation;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

export type ReceiveConfirmedCollaborationOperationResult = Readonly<{
  status:
    | "apply"
    | "acknowledged"
    | "duplicate"
    | "superseded"
    | "quarantined"
    | "rejected";
  state: CollaborationSessionState;
  operationToApply?: CollaborationOperation;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

function normalizeParticipants(
  participants: readonly CollaborationParticipant[]
): readonly CollaborationParticipant[] {
  const seen = new Set<string>();
  return participants
    .map((participant) => {
      if (seen.has(String(participant.actorId))) {
        throw new TypeError(`Duplicate participant ${String(participant.actorId)}`);
      }
      seen.add(String(participant.actorId));
      return deepFreezeCanonical({
        ...participant,
        displayName: participant.displayName.trim().slice(0, 120),
        color: participant.color.trim().slice(0, 32),
      });
    })
    .sort((a, b) => String(a.actorId).localeCompare(String(b.actorId)));
}

export function createCollaborationSession(input: {
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  localParticipant: CollaborationParticipant;
  participants?: readonly CollaborationParticipant[];
  comments?: CollaborationCommentState;
  policy?: CollaborationSessionPolicy;
}): CollaborationSessionState {
  const candidates = input.participants ?? [input.localParticipant];
  const withLocal = candidates.some(
    (participant) => participant.actorId === input.localParticipant.actorId
  )
    ? candidates
    : [...candidates, input.localParticipant];
  return deepFreezeCanonical({
    projectId: input.projectId,
    sessionId: input.sessionId,
    localActorId: input.localParticipant.actorId,
    connectionStatus: "offline" as const,
    participants: normalizeParticipants(withLocal),
    clock: createCollaborationClock(input.localParticipant.actorId),
    operationLog: createCollaborationOperationLog(),
    offlineQueue: createCollaborationOfflineQueue(),
    remoteApplications: [],
    presence: createCollaborationPresenceState(),
    comments: input.comments ?? createCollaborationCommentState(),
    policy: input.policy ?? DEFAULT_COLLABORATION_SESSION_POLICY,
    diagnostics: [],
  });
}

export function localCollaborationParticipant(
  state: CollaborationSessionState
): CollaborationParticipant {
  const participant = state.participants.find(
    (candidate) => candidate.actorId === state.localActorId
  );
  if (!participant) {
    throw new Error("Local collaboration participant is missing");
  }
  return participant;
}

export function setCollaborationConnectionStatus(
  state: CollaborationSessionState,
  connectionStatus: CollaborationConnectionStatus
): CollaborationSessionState {
  if (state.connectionStatus === "closed" && connectionStatus !== "closed") {
    return deepFreezeCanonical({
      ...state,
      diagnostics: [
        ...state.diagnostics,
        {
          code: "COLLAB_SESSION_CLOSED",
          severity: "warning" as const,
          message: "Closed collaboration session cannot reconnect",
        },
      ],
    });
  }
  return state.connectionStatus === connectionStatus
    ? state
    : deepFreezeCanonical({ ...state, connectionStatus });
}

export function replaceCollaborationParticipants(
  state: CollaborationSessionState,
  participants: readonly CollaborationParticipant[]
): CollaborationSessionState {
  const normalized = normalizeParticipants(participants);
  if (
    !normalized.some(
      (participant) => participant.actorId === state.localActorId
    )
  ) {
    throw new TypeError("Participant update cannot remove local actor");
  }
  return deepFreezeCanonical({ ...state, participants: normalized });
}

export function queueLocalCollaborationEdit(input: {
  state: CollaborationSessionState;
  transaction: EditTransaction;
  scope: CollaborationScope;
  baseRevision: number;
  createdAtUnixMs: number;
}): QueueLocalCollaborationEditResult {
  const local = localCollaborationParticipant(input.state);
  const clock = tickCollaborationClock(input.state.clock);
  const clientSequence = clock.vector[String(local.actorId)]!;
  const operation = createCollaborationOperation({
    projectId: input.state.projectId,
    sessionId: input.state.sessionId,
    actorId: local.actorId,
    clientSequence,
    baseRevision: input.baseRevision,
    lamport: clock.lamport,
    vectorClock: clock.vector,
    kind: "edit",
    scope: input.scope,
    transaction: input.transaction,
    createdAtUnixMs: input.createdAtUnixMs,
  });
  const authorization = authorizeCollaborationOperation(local.role, operation);
  if (authorization.some((item) => item.severity === "error")) {
    return {
      status: "rejected",
      state: input.state,
      diagnostics: authorization,
    };
  }
  const queued = enqueueOfflineCollaborationOperation({
    queue: input.state.offlineQueue,
    operation,
    nowUnixMs: input.createdAtUnixMs,
    maxPending: input.state.policy.maxPendingOperations,
  });
  if (queued.status === "rejected") {
    return {
      status: "rejected",
      state: input.state,
      diagnostics: queued.diagnostics,
    };
  }
  return {
    status: "queued",
    state: deepFreezeCanonical({
      ...input.state,
      clock,
      offlineQueue: queued.queue,
      diagnostics: [...input.state.diagnostics, ...queued.diagnostics],
    }),
    operation,
    diagnostics: queued.diagnostics,
  };
}

function roleForOperation(
  state: CollaborationSessionState,
  operation: CollaborationOperation
): CollaborationRole | undefined {
  return state.participants.find(
    (participant) => participant.actorId === operation.actorId
  )?.role;
}

export function receiveConfirmedCollaborationOperation(input: {
  state: CollaborationSessionState;
  serverSequence: number;
  operation: CollaborationOperation;
}): ReceiveConfirmedCollaborationOperationResult {
  const { operation } = input;
  const diagnostics: CollaborationDiagnostic[] = [
    ...validateCollaborationOperation(operation, input.state.policy),
  ];
  if (operation.projectId !== input.state.projectId) {
    diagnostics.push({
      code: "COLLAB_PROJECT_SCOPE_MISMATCH",
      severity: "error",
      message: "Confirmed operation belongs to another project",
      operationId: operation.id,
    });
  }
  const role = roleForOperation(input.state, operation);
  if (!role) {
    diagnostics.push({
      code: "COLLAB_ACTOR_NOT_PARTICIPANT",
      severity: "error",
      message: "Operation actor is not an active participant",
      operationId: operation.id,
    });
  } else {
    diagnostics.push(...authorizeCollaborationOperation(role, operation));
  }
  if (diagnostics.some((item) => item.severity === "error")) {
    return {
      status: "rejected",
      state: input.state,
      diagnostics,
    };
  }

  const ingested = ingestConfirmedCollaborationOperation({
    log: input.state.operationLog,
    serverSequence: input.serverSequence,
    operation,
    maxEntries: input.state.policy.maxConfirmedOperations,
  });
  diagnostics.push(...ingested.diagnostics);
  if (ingested.status === "rejected") {
    return {
      status: "rejected",
      state: deepFreezeCanonical({
        ...input.state,
        diagnostics: [...input.state.diagnostics, ...diagnostics],
      }),
      diagnostics,
    };
  }
  if (ingested.status === "duplicate") {
    const pendingApplication = input.state.remoteApplications.find(
      (candidate) => candidate.id === operation.id
    );
    if (pendingApplication) {
      return {
        status: "apply",
        state: input.state,
        operationToApply: pendingApplication,
        diagnostics,
      };
    }
    return {
      status: "duplicate",
      state: input.state,
      diagnostics,
    };
  }

  let queue = input.state.offlineQueue;
  let remoteApplications = input.state.remoteApplications;
  let status: ReceiveConfirmedCollaborationOperationResult["status"] = "apply";
  let operationToApply: CollaborationOperation | undefined = operation;
  const isLocalAck = queue.pending.some(
    (record) => record.operation.id === operation.id
  );
  if (isLocalAck) {
    queue = acknowledgeOfflineCollaborationOperation(
      queue,
      String(operation.id)
    );
    status = "acknowledged";
    operationToApply = undefined;
  } else {
    for (const pending of [...queue.pending]) {
      const resolution = resolveCollaborationConflict(
        pending.operation,
        operation
      );
      diagnostics.push(...resolution.diagnostics);
      if (resolution.relation === "manual") {
        status = "quarantined";
        operationToApply = undefined;
        queue = quarantineExternalCollaborationOperation({
          queue,
          operation,
          errorCode: "COLLAB_STRUCTURAL_CONFLICT_REQUIRES_REVIEW",
        });
      } else if (
        resolution.relation === "winner" &&
        resolution.winnerId === pending.operation.id
      ) {
        if (status !== "quarantined") {
          status = "superseded";
          operationToApply = undefined;
        }
      } else if (
        resolution.relation === "winner" &&
        resolution.loserId === pending.operation.id
      ) {
        queue = quarantineOfflineCollaborationOperation({
          queue,
          operationId: String(pending.operation.id),
          errorCode: "COLLAB_PENDING_SUPERSEDED_BY_CONFIRMED_REMOTE",
        });
      }
    }
  }
  if (
    status === "apply" &&
    !remoteApplications.some((candidate) => candidate.id === operation.id)
  ) {
    remoteApplications = [...remoteApplications, operation];
  }

  const clock = observeCollaborationClock(
    input.state.clock,
    operation.lamport,
    operation.vectorClock
  );
  const nextState = deepFreezeCanonical({
    ...input.state,
    clock,
    operationLog: ingested.log,
    offlineQueue: queue,
    remoteApplications,
    diagnostics: [...input.state.diagnostics, ...diagnostics],
  });
  return {
    status,
    state: nextState,
    ...(operationToApply ? { operationToApply } : {}),
    diagnostics,
  };
}

export function completeRemoteCollaborationApplication(input: {
  state: CollaborationSessionState;
  operationId: string;
  result: "applied" | "noop" | "rejected";
  errorCode?: string;
}): CollaborationSessionState {
  const operation = input.state.remoteApplications.find(
    (candidate) => String(candidate.id) === input.operationId
  );
  if (!operation) return input.state;

  const remoteApplications = input.state.remoteApplications.filter(
    (candidate) => String(candidate.id) !== input.operationId
  );
  if (input.result !== "rejected") {
    return deepFreezeCanonical({
      ...input.state,
      remoteApplications,
    });
  }
  const diagnostic: CollaborationDiagnostic = {
    code: input.errorCode ?? "COLLAB_REMOTE_COMMAND_APPLICATION_REJECTED",
    severity: "error",
    message: "Confirmed remote operation failed canonical command application",
    operationId: operation.id,
  };
  return deepFreezeCanonical({
    ...input.state,
    remoteApplications,
    offlineQueue: quarantineExternalCollaborationOperation({
      queue: input.state.offlineQueue,
      operation,
      errorCode: diagnostic.code,
    }),
    diagnostics: [...input.state.diagnostics, diagnostic],
  });
}
