/**
 * Phase 12.4 — Content-free merge audit helpers.
 */

import { deepFreezeCanonical, type CollaborationProjectId } from "@/lib/collaboration";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  DurableCollaborationAuditEvent,
} from "../types";
import type { CollaborationMergeSessionId } from "./repository";

export function mergeSessionOpenedAudit(input: {
  id: CollaborationAuditEventId;
  projectId: CollaborationProjectId;
  principal: AuthenticatedCollaborationPrincipal;
  mergeSessionId: CollaborationMergeSessionId;
  incomingOperationId: string;
  classification: string;
  nowUnixMs: number;
}): DurableCollaborationAuditEvent {
  return deepFreezeCanonical({
    id: input.id,
    projectId: input.projectId,
    actorAccountId: input.principal.accountId,
    action: "merge.session.opened",
    occurredAtUnixMs: input.nowUnixMs,
    targetId: String(input.mergeSessionId),
    metadata: {
      incomingOperationId: input.incomingOperationId,
      classification: input.classification,
    },
  });
}

export function mergeResolutionCommittedAudit(input: {
  id: CollaborationAuditEventId;
  projectId: CollaborationProjectId;
  principal: AuthenticatedCollaborationPrincipal;
  mergeSessionId: CollaborationMergeSessionId;
  conflictId: string;
  resolutionKind: string;
  nowUnixMs: number;
}): DurableCollaborationAuditEvent {
  return deepFreezeCanonical({
    id: input.id,
    projectId: input.projectId,
    actorAccountId: input.principal.accountId,
    action: "merge.resolution.committed",
    occurredAtUnixMs: input.nowUnixMs,
    targetId: String(input.mergeSessionId),
    metadata: {
      conflictId: input.conflictId,
      resolutionKind: input.resolutionKind,
    },
  });
}

export function mergeSessionResolvedAudit(input: {
  id: CollaborationAuditEventId;
  projectId: CollaborationProjectId;
  principal: AuthenticatedCollaborationPrincipal;
  mergeSessionId: CollaborationMergeSessionId;
  nowUnixMs: number;
}): DurableCollaborationAuditEvent {
  return deepFreezeCanonical({
    id: input.id,
    projectId: input.projectId,
    actorAccountId: input.principal.accountId,
    action: "merge.session.resolved",
    occurredAtUnixMs: input.nowUnixMs,
    targetId: String(input.mergeSessionId),
    metadata: {},
  });
}

export function mergeSessionAbortedAudit(input: {
  id: CollaborationAuditEventId;
  projectId: CollaborationProjectId;
  principal: AuthenticatedCollaborationPrincipal;
  mergeSessionId: CollaborationMergeSessionId;
  nowUnixMs: number;
}): DurableCollaborationAuditEvent {
  return deepFreezeCanonical({
    id: input.id,
    projectId: input.projectId,
    actorAccountId: input.principal.accountId,
    action: "merge.session.aborted",
    occurredAtUnixMs: input.nowUnixMs,
    targetId: String(input.mergeSessionId),
    metadata: {},
  });
}

export function mergeAuditMetadataIsContentFree(
  event: DurableCollaborationAuditEvent
): boolean {
  const serialized = JSON.stringify(event.metadata).toLowerCase();
  const forbidden = [
    "password",
    "secret",
    "token",
    "credential",
    "operation_json",
    "payload",
    "score",
    "snapshot",
  ];
  return !forbidden.some((token) => serialized.includes(token));
}
