/**
 * Phase 12.4 — Durable merge session repository contracts.
 */

import type {
  CollaborationActorId,
  CollaborationProjectId,
  ManualMergeResolutionKind,
} from "@/lib/collaboration";
import type {
  CollaborationAccountId,
  CollaborationServerResult,
  CommitDurableOperationResult,
  DurableCollaborationAuditEvent,
  DurableCollaborationOperation,
  DurableCollaborationProject,
} from "../types";

export type CollaborationMergeSessionId = string & {
  readonly __brand: "CollaborationMergeSessionId";
};

export type MergeSessionStatus = "open" | "resolved" | "aborted";

export type MergeConflictClassification =
  | "auto"
  | "manual"
  | "topology"
  | "structural";

export type MergeConflictResolutionState = "pending" | "resolved" | "aborted";

export type DurableCollaborationMergeSession = Readonly<{
  id: CollaborationMergeSessionId;
  projectId: CollaborationProjectId;
  status: MergeSessionStatus;
  incomingOperationId: string;
  incomingOperationFingerprint: string;
  baseRevision: number;
  baseFingerprint: string;
  headRevision: number;
  headFingerprint: string;
  planFingerprint: string;
  requestFingerprint: string;
  submitterAccountId: CollaborationAccountId;
  submitterActorId: CollaborationActorId;
  submitterDisplayName: string;
  classification: MergeConflictClassification;
  createdAtUnixMs: number;
  updatedAtUnixMs: number;
  resolvedAtUnixMs?: number;
  version: number;
}>;

export type DurableCollaborationMergeConflict = Readonly<{
  sessionId: CollaborationMergeSessionId;
  projectId: CollaborationProjectId;
  conflictId: string;
  relation: string;
  disposition: string;
  scopeLabel: string;
  entityLabel: string;
  classification: MergeConflictClassification;
  candidateDispositions: readonly string[];
  headOperationFingerprint: string;
  incomingOperationFingerprint: string;
  resolutionState: MergeConflictResolutionState;
}>;

export type DurableCollaborationMergeResolution = Readonly<{
  sessionId: CollaborationMergeSessionId;
  projectId: CollaborationProjectId;
  conflictId: string;
  kind: ManualMergeResolutionKind;
  resolutionFingerprint: string;
  resolvedByAccountId: CollaborationAccountId;
  resolvedByActorId: CollaborationActorId;
  expectedProjectVersion: number;
  expectedHeadFingerprint: string;
  resolvedAtUnixMs: number;
}>;

export type DurableOperationLineageMetadata = Readonly<{
  projectId: CollaborationProjectId;
  operationId: string;
  mergeSessionId?: CollaborationMergeSessionId;
  planFingerprint?: string;
}>;

export type CommitDurableMergeTransactionInput = Readonly<{
  expectedProjectVersion: number;
  expectedLastServerSequence: number;
  expectedMergeSessionVersion: number;
  session: DurableCollaborationMergeSession;
  conflicts: readonly DurableCollaborationMergeConflict[];
  resolution?: DurableCollaborationMergeResolution;
  operation?: DurableCollaborationOperation;
  nextProject: DurableCollaborationProject;
  lineage?: DurableOperationLineageMetadata;
  auditEvents: readonly DurableCollaborationAuditEvent[];
}>;

export type CommitDurableMergeTransactionResult = Readonly<{
  session: DurableCollaborationMergeSession;
  operation?: CommitDurableOperationResult;
}>;

export type OpenDurableMergeSessionInput = Readonly<{
  session: DurableCollaborationMergeSession;
  conflicts: readonly DurableCollaborationMergeConflict[];
  auditEvent: DurableCollaborationAuditEvent;
}>;

export interface CollaborationMergeRepository {
  findMergeSessionByIncomingOperationId(
    projectId: CollaborationProjectId,
    incomingOperationId: string
  ): Promise<DurableCollaborationMergeSession | undefined>;
  getMergeSession(
    projectId: CollaborationProjectId,
    sessionId: CollaborationMergeSessionId
  ): Promise<DurableCollaborationMergeSession | undefined>;
  listMergeConflicts(
    projectId: CollaborationProjectId,
    sessionId: CollaborationMergeSessionId
  ): Promise<readonly DurableCollaborationMergeConflict[]>;
  listOpenMergeSessions(
    projectId: CollaborationProjectId
  ): Promise<readonly DurableCollaborationMergeSession[]>;
  openMergeSession(
    input: OpenDurableMergeSessionInput
  ): Promise<CollaborationServerResult<DurableCollaborationMergeSession>>;
  commitMergeTransaction(
    input: CommitDurableMergeTransactionInput
  ): Promise<CollaborationServerResult<CommitDurableMergeTransactionResult>>;
}

export function asCollaborationMergeSessionId(
  value: string
): CollaborationMergeSessionId {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)) {
    throw new TypeError("mergeSessionId must be a bounded identifier");
  }
  return value as CollaborationMergeSessionId;
}
