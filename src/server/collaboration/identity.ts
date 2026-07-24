/**
 * Phase 9.1 — Validated server-side collaboration identifiers.
 */

import type {
  CollaborationAccountId,
  CollaborationAuditEventId,
  CollaborationAuthSessionId,
  CollaborationInviteId,
} from "./types";

const SAFE_SERVER_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function asSafeServerId<T extends string>(value: string, label: string): T {
  if (!SAFE_SERVER_ID.test(value)) {
    throw new TypeError(
      `${label} must be 1-128 safe ASCII identifier characters`
    );
  }
  return value as T;
}

export function asCollaborationAccountId(
  value: string
): CollaborationAccountId {
  return asSafeServerId<CollaborationAccountId>(value, "accountId");
}

export function asCollaborationInviteId(
  value: string
): CollaborationInviteId {
  return asSafeServerId<CollaborationInviteId>(value, "inviteId");
}

export function asCollaborationAuditEventId(
  value: string
): CollaborationAuditEventId {
  return asSafeServerId<CollaborationAuditEventId>(value, "auditEventId");
}

export function asCollaborationAuthSessionId(
  value: string
): CollaborationAuthSessionId {
  return asSafeServerId<CollaborationAuthSessionId>(value, "authSessionId");
}
