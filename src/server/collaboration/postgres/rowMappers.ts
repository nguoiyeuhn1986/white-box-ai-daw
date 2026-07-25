/**
 * Phase 10.3 — PostgreSQL row mapping and JSONB validation.
 */

import {
  asCollaborationActorId,
  asCollaborationProjectId,
  validateCollaborationCheckpoint,
  validateCollaborationOperation,
  type CollaborationCheckpoint,
  type CollaborationOperation,
  type CollaborationProjectId,
  type CollaborationRole,
} from "@/lib/collaboration";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationInviteId,
} from "../identity";
import type {
  CollaborationAuditAction,
  CollaborationInviteStatus,
  CollaborationProjectStatus,
  DurableCollaborationAuditEvent,
  DurableCollaborationCheckpoint,
  DurableCollaborationInvite,
  DurableCollaborationMember,
  DurableCollaborationOperation,
  DurableCollaborationProject,
  DurableOperationDisposition,
  DurableOperationIntegrityReceipt,
  OperationIntegrityKeyState,
  OperationIntegrityPublicKeyRecord,
} from "../types";

export class PostgresRowMappingError extends Error {
  readonly label: string;

  constructor(label: string, message: string) {
    super(message);
    this.name = "PostgresRowMappingError";
    this.label = label;
  }
}

export function parsePostgresBigint(
  value: string | number | bigint | null | undefined,
  label: string
): number {
  if (value === null || value === undefined) {
    throw new PostgresRowMappingError(label, `${label} is required`);
  }

  let asBigInt: bigint;
  try {
    asBigInt = typeof value === "bigint" ? value : BigInt(value);
  } catch {
    throw new PostgresRowMappingError(label, `${label} is not a valid bigint`);
  }

  const asNumber = Number(asBigInt);
  if (!Number.isSafeInteger(asNumber) || BigInt(asNumber) !== asBigInt) {
    throw new PostgresRowMappingError(
      label,
      `${label} is outside the safe integer range`
    );
  }
  return asNumber;
}

function parseJsonValue(
  value: unknown,
  label: string
): Record<string, unknown> {
  if (value === null || value === undefined) {
    throw new PostgresRowMappingError(label, `${label} is required`);
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new PostgresRowMappingError(label, `${label} must be a JSON object`);
      }
      return parsed as Record<string, unknown>;
    } catch (error) {
      if (error instanceof PostgresRowMappingError) throw error;
      throw new PostgresRowMappingError(label, `${label} is not valid JSON`);
    }
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  throw new PostgresRowMappingError(label, `${label} must be a JSON object`);
}

export function parseStoredCollaborationOperation(
  value: unknown
): CollaborationOperation {
  let parsed: CollaborationOperation;
  try {
    parsed = parseJsonValue(value, "operation_json") as CollaborationOperation;
  } catch (error) {
    if (error instanceof PostgresRowMappingError) throw error;
    throw new PostgresRowMappingError(
      "operation_json",
      error instanceof Error ? error.message : "Operation JSON is invalid"
    );
  }
  let diagnostics;
  try {
    diagnostics = validateCollaborationOperation(parsed);
  } catch (error) {
    throw new PostgresRowMappingError(
      "operation_json",
      error instanceof Error ? error.message : "Operation JSON failed validation"
    );
  }
  if (diagnostics.length > 0) {
    throw new PostgresRowMappingError(
      "operation_json",
      diagnostics.map((entry) => entry.message).join("; ")
    );
  }
  return parsed;
}

export function parseStoredCollaborationCheckpoint(
  value: unknown
): CollaborationCheckpoint {
  const parsed = parseJsonValue(value, "checkpoint_json") as CollaborationCheckpoint;
  const diagnostics = validateCollaborationCheckpoint(parsed);
  if (diagnostics.length > 0) {
    throw new PostgresRowMappingError(
      "checkpoint_json",
      diagnostics.map((entry) => entry.message).join("; ")
    );
  }
  return parsed;
}

function rowValue(
  row: Record<string, unknown>,
  key: string
): string | number | bigint | null | undefined {
  const value = row[key];
  if (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint"
  ) {
    return value;
  }
  return undefined;
}

export function mapProjectRow(
  row: Record<string, unknown>
): DurableCollaborationProject {
  const archivedAt = rowValue(row, "archived_at_ms");
  return Object.freeze({
    id: asCollaborationProjectId(String(row.project_id)),
    name: String(row.name),
    ownerAccountId: asCollaborationAccountId(String(row.owner_account_id)),
    status: String(row.status) as CollaborationProjectStatus,
    headRevision: parsePostgresBigint(rowValue(row, "head_revision"), "head_revision"),
    headFingerprint: String(row.head_fingerprint),
    lastServerSequence: parsePostgresBigint(
      rowValue(row, "last_server_sequence"),
      "last_server_sequence"
    ),
    checkpointServerSequence: parsePostgresBigint(
      rowValue(row, "checkpoint_server_sequence"),
      "checkpoint_server_sequence"
    ),
    createdAtUnixMs: parsePostgresBigint(rowValue(row, "created_at_ms"), "created_at_ms"),
    updatedAtUnixMs: parsePostgresBigint(rowValue(row, "updated_at_ms"), "updated_at_ms"),
    ...(archivedAt === null || archivedAt === undefined
      ? {}
      : {
          archivedAtUnixMs: parsePostgresBigint(archivedAt, "archived_at_ms"),
        }),
    version: parsePostgresBigint(rowValue(row, "version"), "version"),
  });
}

export function mapMemberRow(
  row: Record<string, unknown>
): DurableCollaborationMember {
  return Object.freeze({
    projectId: asCollaborationProjectId(String(row.project_id)),
    accountId: asCollaborationAccountId(String(row.account_id)),
    actorId: asCollaborationActorId(String(row.actor_id)),
    displayName: String(row.display_name),
    role: String(row.role) as CollaborationRole,
    joinedAtUnixMs: parsePostgresBigint(rowValue(row, "joined_at_ms"), "joined_at_ms"),
    updatedAtUnixMs: parsePostgresBigint(rowValue(row, "updated_at_ms"), "updated_at_ms"),
  });
}

export function mapInviteRow(
  row: Record<string, unknown>
): DurableCollaborationInvite {
  const acceptedBy = rowValue(row, "accepted_by_account_id");
  const acceptedAt = rowValue(row, "accepted_at_ms");
  const revokedAt = rowValue(row, "revoked_at_ms");
  const emailHint = row.email_hint;
  return Object.freeze({
    id: asCollaborationInviteId(String(row.invite_id)),
    projectId: asCollaborationProjectId(String(row.project_id)),
    invitedByAccountId: asCollaborationAccountId(
      String(row.invited_by_account_id)
    ),
    role: String(row.role) as Exclude<CollaborationRole, "owner">,
    tokenDigest: String(row.token_digest),
    ...(emailHint === null || emailHint === undefined
      ? {}
      : { emailHint: String(emailHint) }),
    status: String(row.status) as CollaborationInviteStatus,
    createdAtUnixMs: parsePostgresBigint(rowValue(row, "created_at_ms"), "created_at_ms"),
    expiresAtUnixMs: parsePostgresBigint(rowValue(row, "expires_at_ms"), "expires_at_ms"),
    ...(acceptedBy === null || acceptedBy === undefined
      ? {}
      : {
          acceptedByAccountId: asCollaborationAccountId(String(acceptedBy)),
        }),
    ...(acceptedAt === null || acceptedAt === undefined
      ? {}
      : {
          acceptedAtUnixMs: parsePostgresBigint(
            acceptedAt,
            "accepted_at_ms"
          ),
        }),
    ...(revokedAt === null || revokedAt === undefined
      ? {}
      : {
          revokedAtUnixMs: parsePostgresBigint(revokedAt, "revoked_at_ms"),
        }),
  });
}

export function mapOperationRow(
  row: Record<string, unknown>
): DurableCollaborationOperation {
  const operation = parseStoredCollaborationOperation(row.operation_json);
  return Object.freeze({
    projectId: asCollaborationProjectId(String(row.project_id)),
    serverSequence: parsePostgresBigint(rowValue(row, "server_sequence"), "server_sequence"),
    operation,
    disposition: String(row.disposition) as DurableOperationDisposition,
    resultingRevision: parsePostgresBigint(
      rowValue(row, "resulting_revision"),
      "resulting_revision"
    ),
    resultingFingerprint: String(row.resulting_fingerprint),
    committedAtUnixMs: parsePostgresBigint(
      rowValue(row, "committed_at_ms"),
      "committed_at_ms"
    ),
  });
}

export function mapCheckpointRow(
  row: Record<string, unknown>
): DurableCollaborationCheckpoint {
  const checkpoint = parseStoredCollaborationCheckpoint(row.checkpoint_json);
  return Object.freeze({
    projectId: asCollaborationProjectId(String(row.project_id)),
    serverSequence: parsePostgresBigint(rowValue(row, "server_sequence"), "server_sequence"),
    checkpoint,
    committedAtUnixMs: parsePostgresBigint(
      rowValue(row, "committed_at_ms"),
      "committed_at_ms"
    ),
  });
}

export function mapAuditRow(
  row: Record<string, unknown>
): DurableCollaborationAuditEvent {
  const metadata = parseJsonValue(row.metadata_json, "metadata_json");
  const targetId = row.target_id;
  const sanitizedMetadata: Record<string, string | number | boolean | null> =
    {};
  for (const [key, value] of Object.entries(metadata)) {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      sanitizedMetadata[key] = value;
    }
  }
  return Object.freeze({
    id: asCollaborationAuditEventId(String(row.audit_event_id)),
    projectId: asCollaborationProjectId(String(row.project_id)),
    actorAccountId: asCollaborationAccountId(String(row.actor_account_id)),
    action: String(row.action) as CollaborationAuditAction,
    occurredAtUnixMs: parsePostgresBigint(rowValue(row, "occurred_at_ms"), "occurred_at_ms"),
    ...(targetId === null || targetId === undefined
      ? {}
      : { targetId: String(targetId) }),
    metadata: Object.freeze(sanitizedMetadata),
  });
}

export function mapIntegrityReceiptRow(
  row: Record<string, unknown>
): DurableOperationIntegrityReceipt {
  return Object.freeze({
    projectId: asCollaborationProjectId(String(row.project_id)),
    serverSequence: parsePostgresBigint(
      rowValue(row, "server_sequence"),
      "server_sequence"
    ),
    operationId: String(row.operation_id),
    operationFingerprint: String(row.operation_fingerprint),
    disposition: String(row.disposition) as DurableOperationDisposition,
    resultingRevision: parsePostgresBigint(
      rowValue(row, "resulting_revision"),
      "resulting_revision"
    ),
    resultingFingerprint: String(row.resulting_fingerprint),
    committedAtUnixMs: parsePostgresBigint(
      rowValue(row, "committed_at_ms"),
      "committed_at_ms"
    ),
    previousReceiptDigest: String(row.previous_receipt_digest),
    payloadDigest: String(row.payload_digest),
    signingKeyId: String(row.signing_key_id),
    signature: String(row.signature),
    purpose: "server-integrity",
  });
}

export function mapIntegrityKeyRow(
  row: Record<string, unknown>
): OperationIntegrityPublicKeyRecord {
  const publicKeyJwk = parseJsonValue(row.public_key_jwk, "public_key_jwk");
  return Object.freeze({
    signingKeyId: String(row.signing_key_id),
    state: String(row.state) as OperationIntegrityKeyState,
    publicKeyJwk: publicKeyJwk as JsonWebKey,
    createdAtUnixMs: parsePostgresBigint(
      rowValue(row, "created_at_ms"),
      "created_at_ms"
    ),
  });
}

export function integrityReceiptToInsertParams(
  receipt: DurableOperationIntegrityReceipt
) {
  return [
    String(receipt.projectId),
    receipt.serverSequence,
    receipt.operationId,
    receipt.operationFingerprint,
    receipt.disposition,
    receipt.resultingRevision,
    receipt.resultingFingerprint,
    receipt.committedAtUnixMs,
    receipt.previousReceiptDigest,
    receipt.payloadDigest,
    receipt.signingKeyId,
    receipt.signature,
    receipt.purpose,
  ] as const;
}

export function integrityKeyToInsertParams(
  record: OperationIntegrityPublicKeyRecord
) {
  return [
    record.signingKeyId,
    record.state,
    JSON.stringify(record.publicKeyJwk),
    record.createdAtUnixMs,
  ] as const;
}

export function projectToInsertParams(project: DurableCollaborationProject) {
  return [
    String(project.id),
    project.name,
    String(project.ownerAccountId),
    project.status,
    project.headRevision,
    project.headFingerprint,
    project.lastServerSequence,
    project.checkpointServerSequence,
    project.createdAtUnixMs,
    project.updatedAtUnixMs,
    project.archivedAtUnixMs ?? null,
    project.version,
  ] as const;
}

export function memberToInsertParams(member: DurableCollaborationMember) {
  return [
    String(member.projectId),
    String(member.accountId),
    String(member.actorId),
    member.displayName,
    member.role,
    member.joinedAtUnixMs,
    member.updatedAtUnixMs,
  ] as const;
}

export function inviteToInsertParams(invite: DurableCollaborationInvite) {
  return [
    String(invite.id),
    String(invite.projectId),
    String(invite.invitedByAccountId),
    invite.role,
    invite.tokenDigest,
    invite.emailHint ?? null,
    invite.status,
    invite.createdAtUnixMs,
    invite.expiresAtUnixMs,
    invite.acceptedByAccountId ? String(invite.acceptedByAccountId) : null,
    invite.acceptedAtUnixMs ?? null,
    invite.revokedAtUnixMs ?? null,
  ] as const;
}

export function operationToInsertParams(
  operation: DurableCollaborationOperation
) {
  return [
    String(operation.projectId),
    operation.serverSequence,
    String(operation.operation.id),
    String(operation.operation.actorId),
    operation.operation.clientSequence,
    operation.operation.contentFingerprint,
    JSON.stringify(operation.operation),
    operation.disposition,
    operation.resultingRevision,
    operation.resultingFingerprint,
    operation.committedAtUnixMs,
  ] as const;
}

export function checkpointToInsertParams(
  checkpoint: DurableCollaborationCheckpoint
) {
  return [
    String(checkpoint.projectId),
    String(checkpoint.checkpoint.id),
    checkpoint.serverSequence,
    checkpoint.checkpoint.contentFingerprint,
    JSON.stringify(checkpoint.checkpoint),
    checkpoint.committedAtUnixMs,
  ] as const;
}

export function auditToInsertParams(event: DurableCollaborationAuditEvent) {
  return [
    String(event.id),
    String(event.projectId),
    String(event.actorAccountId),
    event.action,
    event.occurredAtUnixMs,
    event.targetId ?? null,
    JSON.stringify(event.metadata),
  ] as const;
}

export function projectIdParam(projectId: CollaborationProjectId): string {
  return String(projectId);
}
