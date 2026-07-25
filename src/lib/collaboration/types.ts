/**
 * Phase 8.1 — Provider-neutral collaboration protocol model.
 */

import type { EditTransaction } from "@/lib/editing/commandBus";

export type CollaborationActorId = string & {
  readonly __brand: "CollaborationActorId";
};
export type CollaborationSessionId = string & {
  readonly __brand: "CollaborationSessionId";
};
export type CollaborationProjectId = string & {
  readonly __brand: "CollaborationProjectId";
};
export type CollaborationOperationId = string & {
  readonly __brand: "CollaborationOperationId";
};
export type CollaborationCommentThreadId = string & {
  readonly __brand: "CollaborationCommentThreadId";
};
export type CollaborationCommentId = string & {
  readonly __brand: "CollaborationCommentId";
};
export type CollaborationCheckpointId = string & {
  readonly __brand: "CollaborationCheckpointId";
};

export const COLLABORATION_PROTOCOL_VERSION = 1 as const;

export type CollaborationRole = "owner" | "editor" | "commenter" | "viewer";

export type CollaborationCapability =
  | "read"
  | "edit"
  | "comment"
  | "manageComments"
  | "invite"
  | "manageRoles"
  | "checkpoint"
  | "manageResolution";

export type CollaborationOperationKind =
  | "edit"
  | "comment"
  | "commentResolution";

export type CollaborationScopeKind =
  | "note"
  | "relation"
  | "measure"
  | "staff"
  | "instrument"
  | "scoreEvent"
  | "layout"
  | "topology"
  | "comment"
  | "project";

export type CollaborationMutationClass =
  | "insert"
  | "update"
  | "delete"
  | "structural"
  | "metadata";

export type CollaborationScope = Readonly<{
  kind: CollaborationScopeKind;
  entityIds: readonly string[];
  measureIds: readonly string[];
  mutation: CollaborationMutationClass;
}>;

export type CollaborationVectorClock = Readonly<Record<string, number>>;

export type CollaborationOperation = Readonly<{
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  id: CollaborationOperationId;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  actorId: CollaborationActorId;
  clientSequence: number;
  baseRevision: number;
  lamport: number;
  vectorClock: CollaborationVectorClock;
  kind: CollaborationOperationKind;
  scope: CollaborationScope;
  transaction?: EditTransaction;
  payload?: Readonly<Record<string, unknown>>;
  createdAtUnixMs: number;
  contentFingerprint: string;
}>;

export type ConfirmedCollaborationOperation = Readonly<{
  serverSequence: number;
  operation: CollaborationOperation;
}>;

export type CollaborationDiagnosticSeverity =
  | "info"
  | "warning"
  | "error";

export type CollaborationDiagnostic = Readonly<{
  code: string;
  severity: CollaborationDiagnosticSeverity;
  message?: string;
  operationId?: CollaborationOperationId;
  entityIds?: readonly string[];
}>;

export type CollaborationParticipant = Readonly<{
  actorId: CollaborationActorId;
  displayName: string;
  role: CollaborationRole;
  color: string;
}>;

export type CollaborationConnectionStatus =
  | "offline"
  | "connecting"
  | "online"
  | "reconnecting"
  | "closed";

export type CollaborationPresenceSelection = Readonly<{
  noteIds: readonly string[];
  measureIds: readonly string[];
  staffIds: readonly string[];
}>;

export type CollaborationPresence = Readonly<{
  actorId: CollaborationActorId;
  sessionId: CollaborationSessionId;
  displayName: string;
  color: string;
  surface: "fullScore" | "currentPart" | "project";
  activeInstrumentId?: string;
  activeMeasureId?: string;
  selection: CollaborationPresenceSelection;
  cursor?: Readonly<{
    measureId: string;
    staffId: string;
    offsetNumerator: number;
    offsetDenominator: number;
  }>;
  heartbeatAtUnixMs: number;
  expiresAtUnixMs: number;
}>;

export type CollaborationAnchor = Readonly<{
  kind: "project" | "measure" | "staff" | "note" | "range";
  entityIds: readonly string[];
  measureIds: readonly string[];
}>;

export type CollaborationCommentMessage = Readonly<{
  id: CollaborationCommentId;
  authorId: CollaborationActorId;
  body: string;
  createdAtUnixMs: number;
  editedAtUnixMs?: number;
}>;

export type CollaborationCommentThread = Readonly<{
  id: CollaborationCommentThreadId;
  projectId: CollaborationProjectId;
  anchor: CollaborationAnchor;
  messages: readonly CollaborationCommentMessage[];
  status: "open" | "resolved";
  createdBy: CollaborationActorId;
  createdAtUnixMs: number;
  resolvedBy?: CollaborationActorId;
  resolvedAtUnixMs?: number;
}>;

export type CollaborationSessionPolicy = Readonly<{
  maxOperationBytes: number;
  maxPendingOperations: number;
  maxConfirmedOperations: number;
  maxPresenceSelections: number;
  maxCommentLength: number;
  presenceTtlMs: number;
  checkpointEveryOperations: number;
}>;

export const DEFAULT_COLLABORATION_SESSION_POLICY: CollaborationSessionPolicy =
  Object.freeze({
    maxOperationBytes: 512 * 1024,
    maxPendingOperations: 2_000,
    maxConfirmedOperations: 20_000,
    maxPresenceSelections: 500,
    maxCommentLength: 8_000,
    presenceTtlMs: 30_000,
    checkpointEveryOperations: 500,
  });
