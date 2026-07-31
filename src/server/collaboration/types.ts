/**
 * Phase 9.1 — Server-owned collaboration identities and durable records.
 *
 * These records deliberately separate authenticated accounts from protocol
 * actors. Clients may present an actor id, but only the server maps that actor
 * to an authenticated account and project membership.
 */

import type {
  CollaborationActorId,
  CollaborationCheckpoint,
  CollaborationOperation,
  CollaborationProjectId,
  CollaborationRole,
  CollaborationSessionId,
} from "@/lib/collaboration";
import type { EncryptedOperationEnvelope } from "@/lib/collaboration/e2ee/encryptedOperationPipeline";

export type CollaborationAccountId = string & {
  readonly __brand: "CollaborationAccountId";
};

export type CollaborationInviteId = string & {
  readonly __brand: "CollaborationInviteId";
};

export type CollaborationAuditEventId = string & {
  readonly __brand: "CollaborationAuditEventId";
};

export type CollaborationAuthSessionId = string & {
  readonly __brand: "CollaborationAuthSessionId";
};

export type AuthenticatedCollaborationPrincipal = Readonly<{
  accountId: CollaborationAccountId;
  actorId: CollaborationActorId;
  authSessionId: CollaborationAuthSessionId;
  displayName: string;
  authenticatedAtUnixMs: number;
  expiresAtUnixMs: number;
}>;

export type CollaborationProjectStatus = "active" | "archived";

export type DurableCollaborationProject = Readonly<{
  id: CollaborationProjectId;
  name: string;
  ownerAccountId: CollaborationAccountId;
  status: CollaborationProjectStatus;
  headRevision: number;
  headFingerprint: string;
  lastServerSequence: number;
  checkpointServerSequence: number;
  createdAtUnixMs: number;
  updatedAtUnixMs: number;
  archivedAtUnixMs?: number;
  version: number;
}>;

export type DurableCollaborationMember = Readonly<{
  projectId: CollaborationProjectId;
  accountId: CollaborationAccountId;
  actorId: CollaborationActorId;
  displayName: string;
  role: CollaborationRole;
  joinedAtUnixMs: number;
  updatedAtUnixMs: number;
}>;

export type CollaborationInviteStatus =
  | "pending"
  | "accepted"
  | "revoked"
  | "expired";

export type DurableCollaborationInvite = Readonly<{
  id: CollaborationInviteId;
  projectId: CollaborationProjectId;
  invitedByAccountId: CollaborationAccountId;
  role: Exclude<CollaborationRole, "owner">;
  tokenDigest: string;
  emailHint?: string;
  status: CollaborationInviteStatus;
  createdAtUnixMs: number;
  expiresAtUnixMs: number;
  acceptedByAccountId?: CollaborationAccountId;
  acceptedAtUnixMs?: number;
  revokedAtUnixMs?: number;
}>;

export type DurableOperationDisposition =
  | "applied"
  | "noop"
  | "superseded";

export type DurableCollaborationOperation = Readonly<{
  projectId: CollaborationProjectId;
  serverSequence: number;
  operation: CollaborationOperation;
  disposition: DurableOperationDisposition;
  resultingRevision: number;
  resultingFingerprint: string;
  committedAtUnixMs: number;
}>;

/** Opaque E2EE record. The server has no application operation field. */
export type DurableEncryptedCollaborationOperation = Readonly<{
  projectId: CollaborationProjectId;
  serverSequence: number;
  envelope: EncryptedOperationEnvelope;
  committedAtUnixMs: number;
}>;

/** Opaque checkpoint storage is distinct from MLS group-state persistence. */
export type DurableEncryptedCollaborationCheckpoint = Readonly<{
  projectId: CollaborationProjectId;
  serverSequence: number;
  envelope: EncryptedOperationEnvelope;
  committedAtUnixMs: number;
}>;

export type OperationIntegrityKeyState = "active" | "retiring" | "revoked";

export type DurableOperationIntegritySignedPayload = Readonly<{
  purpose: "server-integrity";
  projectId: string;
  serverSequence: number;
  operationId: string;
  operationFingerprint: string;
  disposition: DurableOperationDisposition;
  resultingRevision: number;
  resultingFingerprint: string;
  committedAtUnixMs: number;
  previousReceiptDigest: string;
}>;

export type DurableOperationIntegrityReceipt = Readonly<{
  projectId: CollaborationProjectId;
  serverSequence: number;
  operationId: string;
  operationFingerprint: string;
  disposition: DurableOperationDisposition;
  resultingRevision: number;
  resultingFingerprint: string;
  committedAtUnixMs: number;
  previousReceiptDigest: string;
  payloadDigest: string;
  signingKeyId: string;
  signature: string;
  purpose: "server-integrity";
}>;

export type OperationIntegrityPublicKeyRecord = Readonly<{
  signingKeyId: string;
  state: OperationIntegrityKeyState;
  publicKeyJwk: JsonWebKey;
  createdAtUnixMs: number;
}>;

export type OperationIntegrityViolationCode =
  | "INTEGRITY_SIGNATURE_INVALID"
  | "INTEGRITY_PAYLOAD_TAMPERED"
  | "INTEGRITY_SEQUENCE_REORDERED"
  | "INTEGRITY_RECEIPT_MISSING"
  | "INTEGRITY_CROSS_PROJECT"
  | "INTEGRITY_BROKEN_PREDECESSOR"
  | "INTEGRITY_UNKNOWN_KEY"
  | "INTEGRITY_REVOKED_KEY";

export type OperationIntegrityVerificationResult =
  | Readonly<{ ok: true }>
  | Readonly<{
      ok: false;
      code: OperationIntegrityViolationCode;
      message: string;
    }>;

export type CommitDurableOperationResult = Readonly<{
  operation: DurableCollaborationOperation;
  integrityReceipt: DurableOperationIntegrityReceipt;
}>;

export type DurableCollaborationCheckpoint = Readonly<{
  projectId: CollaborationProjectId;
  serverSequence: number;
  checkpoint: CollaborationCheckpoint;
  committedAtUnixMs: number;
}>;

export type CollaborationAuditAction =
  | "project.created"
  | "project.renamed"
  | "project.archived"
  | "project.restored"
  | "member.role_changed"
  | "member.removed"
  | "invite.created"
  | "invite.accepted"
  | "invite.revoked"
  | "operation.committed"
  | "operation.rejected"
  | "checkpoint.committed"
  | "merge.session.opened"
  | "merge.session.resolved"
  | "merge.session.aborted"
  | "merge.resolution.committed"
  | "session.connected"
  | "session.disconnected";

export type DurableCollaborationAuditEvent = Readonly<{
  id: CollaborationAuditEventId;
  projectId: CollaborationProjectId;
  actorAccountId: CollaborationAccountId;
  action: CollaborationAuditAction;
  occurredAtUnixMs: number;
  targetId?: string;
  metadata: Readonly<Record<string, string | number | boolean | null>>;
}>;

export type CollaborationServerConnection = Readonly<{
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  principal: AuthenticatedCollaborationPrincipal;
  connectedAtUnixMs: number;
  lastSeenAtUnixMs: number;
  lastAcknowledgedServerSequence: number;
}>;

export type CollaborationServerPolicy = Readonly<{
  maxProjectNameLength: number;
  maxMembersPerProject: number;
  maxPendingInvitesPerProject: number;
  inviteTtlMs: number;
  maxReplayOperations: number;
  maxConnectionsPerAccount: number;
  maxConnectionsPerProject: number;
  maxOperationsPerWindow: number;
  operationRateWindowMs: number;
  maxFrameBytes: number;
}>;

export const DEFAULT_COLLABORATION_SERVER_POLICY: CollaborationServerPolicy =
  Object.freeze({
    maxProjectNameLength: 160,
    maxMembersPerProject: 200,
    maxPendingInvitesPerProject: 100,
    inviteTtlMs: 7 * 24 * 60 * 60 * 1_000,
    maxReplayOperations: 20_000,
    maxConnectionsPerAccount: 8,
    maxConnectionsPerProject: 200,
    maxOperationsPerWindow: 240,
    operationRateWindowMs: 60_000,
    maxFrameBytes: 1024 * 1024,
  });

export type CollaborationServerErrorCode =
  | "AUTH_REQUIRED"
  | "AUTH_EXPIRED"
  | "PROJECT_NOT_FOUND"
  | "PROJECT_ARCHIVED"
  | "MEMBERSHIP_REQUIRED"
  | "PERMISSION_DENIED"
  | "OWNER_INVARIANT"
  | "INVITE_INVALID"
  | "INVITE_EXPIRED"
  | "INVITE_REVOKED"
  | "CAPACITY_EXCEEDED"
  | "RATE_LIMITED"
  | "DEVICE_SIGNATURE_REQUIRED"
  | "DEVICE_KEY_UNKNOWN"
  | "DEVICE_BINDING_MISMATCH"
  | "DEVICE_KEY_REVOKED"
  | "DEVICE_KEY_LOST"
  | "DEVICE_SIGNATURE_INVALID"
  | "OPERATION_INVALID"
  | "OPERATION_FORK"
  | "OPERATION_CONFLICT"
  | "MERGE_REVIEW_REQUIRED"
  | "MERGE_SESSION_NOT_FOUND"
  | "MERGE_STALE_HEAD"
  | "MERGE_PLAN_INVALID"
  | "SEQUENCE_CONFLICT"
  | "CHECKPOINT_INVALID"
  | "REPLAY_LIMIT_EXCEEDED"
  | "LEASE_HELD"
  | "BACKUP_INVALID"
  | "BACKUP_SCHEMA_MISMATCH"
  | "BACKUP_CHECKSUM_MISMATCH"
  | "BACKUP_SEQUENCE_GAP"
  | "BACKUP_CHECKPOINT_MISMATCH"
  | "BACKUP_RECEIPT_CHAIN_INVALID"
  | "BACKUP_COLLISION"
  | "BACKUP_FORBIDDEN_CONTENT"
  | "INTERNAL_ERROR";

export type CollaborationServerError = Readonly<{
  code: CollaborationServerErrorCode;
  message: string;
  retryable: boolean;
  operationId?: string;
  mergeSessionId?: string;
}>;

export type CollaborationServerResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: CollaborationServerError }>;
