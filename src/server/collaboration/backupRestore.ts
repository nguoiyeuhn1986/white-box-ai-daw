/**
 * Phase 10.7 — Collaboration backup manifest, restore validation, and recovery drills.
 *
 * Domain core never shells out to pg_dump or external backup tools.
 */

import {
  collaborationFingerprint,
  createCollaborationOperationLog,
  ingestConfirmedCollaborationOperation,
  stableJsonStringify,
  type CollaborationProjectId,
} from "@/lib/collaboration";
import { COLLABORATION_POSTGRES_SCHEMA_VERSION } from "./postgresSchema";
import type { OperationIntegrityService } from "./operationIntegrity";
import type { CollaborationDurableRepository } from "./repository";
import type {
  CollaborationServerResult,
  DurableCollaborationAuditEvent,
  DurableCollaborationCheckpoint,
  DurableCollaborationInvite,
  DurableCollaborationMember,
  DurableCollaborationOperation,
  DurableCollaborationProject,
  DurableOperationIntegrityReceipt,
  OperationIntegrityPublicKeyRecord,
} from "./types";

export const COLLABORATION_BACKUP_FORMAT_VERSION = 1 as const;
export const COLLABORATION_BACKUP_FINGERPRINT_NAMESPACE = "colb" as const;
export const COLLABORATION_BACKUP_REDACTED_INVITE_TOKEN =
  "[redacted]" as const;

const FORBIDDEN_BACKUP_SUBSTRINGS = [
  "postgresql://",
  "postgres://",
  "bearer ",
  "authorization:",
  '"d":',
  "private_key",
  "database_url",
  "db_url",
] as const;

export type CollaborationRestoreCollisionPolicy =
  | "abort"
  | "skip-existing"
  | "replace-if-older";

export type CollaborationBackupProjectManifest = Readonly<{
  projectId: string;
  lastServerSequence: number;
  checkpointServerSequence: number;
  headRevision: number;
  headFingerprint: string;
  receiptChainHeadDigest: string | null;
  operationCount: number;
  checkpointCount: number;
}>;

export type CollaborationBackupManifest = Readonly<{
  formatVersion: typeof COLLABORATION_BACKUP_FORMAT_VERSION;
  schemaVersion: number;
  createdAtUnixMs: number;
  projectCount: number;
  projects: readonly CollaborationBackupProjectManifest[];
  payloadChecksum: string;
}>;

export type CollaborationBackupSnapshot = Readonly<{
  projects: readonly DurableCollaborationProject[];
  members: readonly DurableCollaborationMember[];
  invites: readonly DurableCollaborationInvite[];
  operations: readonly DurableCollaborationOperation[];
  checkpoints: readonly DurableCollaborationCheckpoint[];
  audits: readonly DurableCollaborationAuditEvent[];
  integrityReceipts: readonly DurableOperationIntegrityReceipt[];
  integrityPublicKeys?: readonly OperationIntegrityPublicKeyRecord[];
}>;

export type CollaborationBackupBundle = Readonly<{
  manifest: CollaborationBackupManifest;
  payload: CollaborationBackupSnapshot;
}>;

export type CollaborationRecoveryDrillProjectReport = Readonly<{
  projectId: string;
  validationStatus: "passed" | "failed";
  lastServerSequence: number;
  checkpointServerSequence: number;
  receiptChainStatus: "passed" | "failed" | "skipped";
  issues: readonly string[];
}>;

export type CollaborationRecoveryDrillReport = Readonly<{
  drillId: string;
  completedAtUnixMs: number;
  schemaVersion: number;
  projectCount: number;
  overallStatus: "passed" | "failed";
  projects: readonly CollaborationRecoveryDrillProjectReport[];
}>;

function validationFailure(
  message: string,
  code:
    | "BACKUP_INVALID"
    | "BACKUP_SCHEMA_MISMATCH"
    | "BACKUP_CHECKSUM_MISMATCH"
    | "BACKUP_SEQUENCE_GAP"
    | "BACKUP_CHECKPOINT_MISMATCH"
    | "BACKUP_RECEIPT_CHAIN_INVALID"
    | "BACKUP_COLLISION"
    | "BACKUP_FORBIDDEN_CONTENT" = "BACKUP_INVALID"
): CollaborationServerResult<never> {
  return {
    ok: false,
    error: {
      code,
      retryable: code === "BACKUP_CHECKSUM_MISMATCH",
      message,
    },
  };
}

function sanitizeInviteForBackup(
  invite: DurableCollaborationInvite
): DurableCollaborationInvite {
  return Object.freeze({
    ...invite,
    tokenDigest: COLLABORATION_BACKUP_REDACTED_INVITE_TOKEN,
  });
}

export function sanitizeCollaborationBackupSnapshot(
  snapshot: CollaborationBackupSnapshot
): CollaborationBackupSnapshot {
  return Object.freeze({
    ...snapshot,
    invites: Object.freeze(
      snapshot.invites.map((invite) => sanitizeInviteForBackup(invite))
    ),
    integrityPublicKeys: snapshot.integrityPublicKeys
      ? Object.freeze(
          snapshot.integrityPublicKeys.map((record) =>
            Object.freeze({
              ...record,
              publicKeyJwk: Object.freeze({ ...record.publicKeyJwk }),
            })
          )
        )
      : undefined,
  });
}

export function scanCollaborationBackupForbiddenContent(
  value: unknown
): readonly string[] {
  const serialized = stableJsonStringify(value).toLowerCase();
  const issues: string[] = [];
  for (const token of FORBIDDEN_BACKUP_SUBSTRINGS) {
    if (serialized.includes(token.toLowerCase())) {
      issues.push(`Forbidden backup content detected: ${token}`);
    }
  }
  if (/"token_digest"\s*:\s*"[^[]/i.test(serialized)) {
    issues.push("Invite token digest must be redacted in backup payload");
  }
  return Object.freeze(issues);
}

export function digestCollaborationBackupPayload(
  payload: CollaborationBackupSnapshot
): string {
  return collaborationFingerprint(
    sanitizeCollaborationBackupSnapshot(payload),
    COLLABORATION_BACKUP_FINGERPRINT_NAMESPACE
  );
}

function projectOperations(
  snapshot: CollaborationBackupSnapshot,
  projectId: CollaborationProjectId
): readonly DurableCollaborationOperation[] {
  return snapshot.operations
    .filter((operation) => operation.projectId === projectId)
    .sort((left, right) => left.serverSequence - right.serverSequence);
}

function projectCheckpoints(
  snapshot: CollaborationBackupSnapshot,
  projectId: CollaborationProjectId
): readonly DurableCollaborationCheckpoint[] {
  return snapshot.checkpoints
    .filter((checkpoint) => checkpoint.projectId === projectId)
    .sort((left, right) => left.serverSequence - right.serverSequence);
}

function projectReceipts(
  snapshot: CollaborationBackupSnapshot,
  projectId: CollaborationProjectId
): readonly DurableOperationIntegrityReceipt[] {
  return snapshot.integrityReceipts
    .filter((receipt) => receipt.projectId === projectId)
    .sort((left, right) => left.serverSequence - right.serverSequence);
}

export function buildCollaborationBackupManifest(input: {
  schemaVersion?: number;
  createdAtUnixMs: number;
  payload: CollaborationBackupSnapshot;
}): CollaborationBackupManifest {
  const sanitized = sanitizeCollaborationBackupSnapshot(input.payload);
  const projects = sanitized.projects.map((project) => {
    const operations = projectOperations(sanitized, project.id);
    const checkpoints = projectCheckpoints(sanitized, project.id);
    const receipts = projectReceipts(sanitized, project.id);
    return Object.freeze({
      projectId: String(project.id),
      lastServerSequence: project.lastServerSequence,
      checkpointServerSequence: project.checkpointServerSequence,
      headRevision: project.headRevision,
      headFingerprint: project.headFingerprint,
      receiptChainHeadDigest: receipts.at(-1)?.payloadDigest ?? null,
      operationCount: operations.length,
      checkpointCount: checkpoints.length,
    });
  });

  const manifestWithoutChecksum = Object.freeze({
    formatVersion: COLLABORATION_BACKUP_FORMAT_VERSION,
    schemaVersion: input.schemaVersion ?? COLLABORATION_POSTGRES_SCHEMA_VERSION,
    createdAtUnixMs: input.createdAtUnixMs,
    projectCount: projects.length,
    projects: Object.freeze(projects),
  });

  return Object.freeze({
    ...manifestWithoutChecksum,
    payloadChecksum: collaborationFingerprint(
      {
        ...manifestWithoutChecksum,
        payloadDigest: digestCollaborationBackupPayload(sanitized),
      },
      COLLABORATION_BACKUP_FINGERPRINT_NAMESPACE
    ),
  });
}

export function createCollaborationBackupBundle(input: {
  schemaVersion?: number;
  createdAtUnixMs: number;
  payload: CollaborationBackupSnapshot;
}): CollaborationBackupBundle {
  const payload = sanitizeCollaborationBackupSnapshot(input.payload);
  return Object.freeze({
    payload,
    manifest: buildCollaborationBackupManifest({
      schemaVersion: input.schemaVersion,
      createdAtUnixMs: input.createdAtUnixMs,
      payload,
    }),
  });
}

export async function collectCollaborationBackupSnapshot(input: {
  repository: CollaborationDurableRepository;
  projectIds: readonly CollaborationProjectId[];
  maxOperationsPerProject?: number;
}): Promise<CollaborationBackupSnapshot> {
  const maxOperations = input.maxOperationsPerProject ?? 20_000;
  const projects: DurableCollaborationProject[] = [];
  const members: DurableCollaborationMember[] = [];
  const invites: DurableCollaborationInvite[] = [];
  const operations: DurableCollaborationOperation[] = [];
  const checkpoints: DurableCollaborationCheckpoint[] = [];
  const audits: DurableCollaborationAuditEvent[] = [];
  const integrityReceipts: DurableOperationIntegrityReceipt[] = [];

  for (const projectId of input.projectIds) {
    const project = await input.repository.getProject(projectId);
    if (!project) continue;
    projects.push(project);
    members.push(...(await input.repository.listMembers(projectId)));
    invites.push(...(await input.repository.listInvites(projectId)));
    operations.push(
      ...(await input.repository.listOperationsAfter(projectId, 0, maxOperations))
    );
    const latestCheckpoint = await input.repository.latestCheckpoint(projectId);
    if (latestCheckpoint) checkpoints.push(latestCheckpoint);
    audits.push(...(await input.repository.listAuditEvents(projectId)));
    integrityReceipts.push(
      ...(await input.repository.listIntegrityReceipts(projectId))
    );
  }

  return Object.freeze({
    projects: Object.freeze(projects),
    members: Object.freeze(members),
    invites: Object.freeze(invites),
    operations: Object.freeze(operations),
    checkpoints: Object.freeze(checkpoints),
    audits: Object.freeze(audits),
    integrityReceipts: Object.freeze(integrityReceipts),
  });
}

function validateSequenceContinuity(
  project: DurableCollaborationProject,
  operations: readonly DurableCollaborationOperation[]
): readonly string[] {
  const issues: string[] = [];
  if (operations.length === 0) {
    if (project.lastServerSequence !== 0) {
      issues.push("Project head requires operations but backup contains none");
    }
    return issues;
  }
  const first = operations[0]!.serverSequence;
  const expectedStart = project.checkpointServerSequence + 1;
  if (project.lastServerSequence > project.checkpointServerSequence && first !== expectedStart) {
    issues.push(
      `Operation replay does not start at checkpoint watermark (${String(expectedStart)})`
    );
  }
  let expected = first;
  for (const operation of operations) {
    if (operation.serverSequence !== expected) {
      issues.push(
        `Operation server sequence gap near ${String(operation.serverSequence)}`
      );
      break;
    }
    expected += 1;
  }
  if (operations.at(-1)!.serverSequence !== project.lastServerSequence) {
    issues.push("Backed-up operations do not reach the project head sequence");
  }
  return issues;
}

function validateCheckpointProjectConsistency(
  project: DurableCollaborationProject,
  checkpoints: readonly DurableCollaborationCheckpoint[]
): readonly string[] {
  const issues: string[] = [];
  if (project.checkpointServerSequence > project.lastServerSequence) {
    issues.push("Checkpoint watermark exceeds project head sequence");
  }
  const latest = checkpoints.at(-1);
  if (!latest && project.checkpointServerSequence > 0) {
    issues.push("Checkpoint watermark is set but no checkpoint record exists");
    return issues;
  }
  if (latest) {
    if (latest.serverSequence !== project.checkpointServerSequence) {
      issues.push("Latest checkpoint sequence does not match project watermark");
    }
    if (
      latest.checkpoint.snapshot.sourceRevision !== project.headRevision ||
      latest.checkpoint.snapshot.sourceFingerprint !== project.headFingerprint
    ) {
      issues.push(
        "Latest checkpoint snapshot does not match durable project head"
      );
    }
  }
  return issues;
}

async function validateReceiptChain(
  integrity: OperationIntegrityService,
  projectId: CollaborationProjectId,
  receipts: readonly DurableOperationIntegrityReceipt[]
): Promise<readonly string[]> {
  if (receipts.length === 0) return [];
  const verified = await integrity.verifyChain({ projectId, receipts });
  if (verified.ok) return [];
  return [verified.message];
}

export async function validateCollaborationBackupBundle(input: {
  bundle: CollaborationBackupBundle;
  expectedSchemaVersion?: number;
  integrity: OperationIntegrityService;
}): Promise<CollaborationServerResult<CollaborationBackupBundle>> {
  const expectedSchemaVersion =
    input.expectedSchemaVersion ?? COLLABORATION_POSTGRES_SCHEMA_VERSION;
  const { manifest, payload } = input.bundle;

  if (manifest.formatVersion !== COLLABORATION_BACKUP_FORMAT_VERSION) {
    return validationFailure(
      "Collaboration backup format version is unsupported",
      "BACKUP_SCHEMA_MISMATCH"
    );
  }
  if (manifest.schemaVersion !== expectedSchemaVersion) {
    return validationFailure(
      "Collaboration backup schema version is incompatible",
      "BACKUP_SCHEMA_MISMATCH"
    );
  }
  if (manifest.projectCount !== manifest.projects.length) {
    return validationFailure("Backup manifest project count is inconsistent");
  }

  const forbidden = scanCollaborationBackupForbiddenContent({
    manifest,
    payload,
  });
  if (forbidden.length > 0) {
    return validationFailure(forbidden[0]!, "BACKUP_FORBIDDEN_CONTENT");
  }

  const recomputed = buildCollaborationBackupManifest({
    schemaVersion: manifest.schemaVersion,
    createdAtUnixMs: manifest.createdAtUnixMs,
    payload,
  });
  if (recomputed.payloadChecksum !== manifest.payloadChecksum) {
    return validationFailure(
      "Collaboration backup checksum does not match payload",
      "BACKUP_CHECKSUM_MISMATCH"
    );
  }

  for (const projectManifest of manifest.projects) {
    const project = payload.projects.find(
      (candidate) => String(candidate.id) === projectManifest.projectId
    );
    if (!project) {
      return validationFailure(
        `Backup manifest references missing project ${projectManifest.projectId}`
      );
    }
    const operations = projectOperations(
      payload,
      project.id
    ).filter(
      (operation) => operation.serverSequence > project.checkpointServerSequence
    );
    const sequenceIssues = validateSequenceContinuity(project, operations);
    if (sequenceIssues.length > 0) {
      return validationFailure(sequenceIssues[0]!, "BACKUP_SEQUENCE_GAP");
    }

    const checkpointIssues = validateCheckpointProjectConsistency(
      project,
      projectCheckpoints(payload, project.id)
    );
    if (checkpointIssues.length > 0) {
      return validationFailure(checkpointIssues[0]!, "BACKUP_CHECKPOINT_MISMATCH");
    }

    const receiptIssues = await validateReceiptChain(
      input.integrity,
      project.id,
      projectReceipts(payload, project.id)
    );
    if (receiptIssues.length > 0) {
      return validationFailure(
        receiptIssues[0]!,
        "BACKUP_RECEIPT_CHAIN_INVALID"
      );
    }

    if (
      projectManifest.receiptChainHeadDigest !==
      (projectReceipts(payload, project.id).at(-1)?.payloadDigest ?? null)
    ) {
      return validationFailure(
        "Backup manifest receipt-chain head does not match payload receipts",
        "BACKUP_RECEIPT_CHAIN_INVALID"
      );
    }
  }

  return { ok: true, value: input.bundle };
}

export async function validateCollaborationRestoreCollisionPolicy(input: {
  repository: CollaborationDurableRepository;
  bundle: CollaborationBackupBundle;
  policy: CollaborationRestoreCollisionPolicy;
}): Promise<CollaborationServerResult<readonly CollaborationProjectId[]>> {
  const restorable: CollaborationProjectId[] = [];
  for (const project of input.bundle.payload.projects) {
    const existing = await input.repository.getProject(project.id);
    if (!existing) {
      restorable.push(project.id);
      continue;
    }
    if (input.policy === "abort") {
      return validationFailure(
        `Project ${String(project.id)} already exists`,
        "BACKUP_COLLISION"
      );
    }
    if (input.policy === "skip-existing") {
      continue;
    }
    if (
      project.version > existing.version ||
      project.lastServerSequence > existing.lastServerSequence
    ) {
      restorable.push(project.id);
      continue;
    }
  }
  return { ok: true, value: Object.freeze(restorable) };
}

export async function createCollaborationRecoveryDrillReport(input: {
  drillId: string;
  completedAtUnixMs: number;
  bundle: CollaborationBackupBundle;
  integrity: OperationIntegrityService;
  expectedSchemaVersion?: number;
}): Promise<CollaborationRecoveryDrillReport> {
  const bundleValidation = await validateCollaborationBackupBundle({
    bundle: input.bundle,
    expectedSchemaVersion: input.expectedSchemaVersion,
    integrity: input.integrity,
  });
  const bundleIssue = bundleValidation.ok ? undefined : bundleValidation.error.message;

  const projectReports: CollaborationRecoveryDrillProjectReport[] = [];
  for (const project of input.bundle.payload.projects) {
    const issues: string[] = [];
    if (bundleIssue) issues.push(bundleIssue);
    const operations = projectOperations(
      input.bundle.payload,
      project.id
    ).filter(
      (operation) => operation.serverSequence > project.checkpointServerSequence
    );
    issues.push(...validateSequenceContinuity(project, operations));
    issues.push(
      ...validateCheckpointProjectConsistency(
        project,
        projectCheckpoints(input.bundle.payload, project.id)
      )
    );
    const receipts = projectReceipts(input.bundle.payload, project.id);
    let receiptChainStatus: CollaborationRecoveryDrillProjectReport["receiptChainStatus"] =
      receipts.length === 0 ? "skipped" : "passed";
    if (receipts.length > 0) {
      const receiptIssues = await validateReceiptChain(
        input.integrity,
        project.id,
        receipts
      );
      if (receiptIssues.length > 0) {
        receiptChainStatus = "failed";
        issues.push(...receiptIssues);
      }
    }

    projectReports.push(
      Object.freeze({
        projectId: String(project.id),
        validationStatus: issues.length === 0 ? "passed" : "failed",
        lastServerSequence: project.lastServerSequence,
        checkpointServerSequence: project.checkpointServerSequence,
        receiptChainStatus,
        issues: Object.freeze(issues),
      })
    );
  }

  return Object.freeze({
    drillId: input.drillId,
    completedAtUnixMs: input.completedAtUnixMs,
    schemaVersion:
      input.expectedSchemaVersion ?? COLLABORATION_POSTGRES_SCHEMA_VERSION,
    projectCount: projectReports.length,
    overallStatus: projectReports.every(
      (report) => report.validationStatus === "passed"
    )
      ? "passed"
      : "failed",
    projects: Object.freeze(projectReports),
  });
}

export function assertCollaborationRecoveryDrillReportSanitized(
  report: CollaborationRecoveryDrillReport
): readonly string[] {
  return scanCollaborationBackupForbiddenContent(report);
}

export async function verifyCompactedBackupOperationCoverage(input: {
  project: DurableCollaborationProject;
  operations: readonly DurableCollaborationOperation[];
}): Promise<CollaborationServerResult<undefined>> {
  const covered = input.operations.every(
    (operation) => operation.serverSequence > input.project.checkpointServerSequence
  );
  if (!covered) {
    return validationFailure(
      "Backup includes operations at or below the checkpoint watermark",
      "BACKUP_CHECKPOINT_MISMATCH"
    );
  }
  if (input.project.lastServerSequence > input.project.checkpointServerSequence) {
    let log = createCollaborationOperationLog(input.project.checkpointServerSequence);
    for (const operation of input.operations) {
      const ingested = ingestConfirmedCollaborationOperation({
        log,
        serverSequence: operation.serverSequence,
        operation: operation.operation,
        maxEntries: Math.max(1, input.operations.length),
      });
      if (ingested.status === "rejected") {
        return validationFailure(
          "Backed-up operation log is not contiguous after checkpoint",
          "BACKUP_SEQUENCE_GAP"
        );
      }
      log = ingested.log;
    }
    if (log.lastServerSequence !== input.project.lastServerSequence) {
      return validationFailure(
        "Backed-up tail operations do not reach project head",
        "BACKUP_SEQUENCE_GAP"
      );
    }
  }
  return { ok: true, value: undefined };
}
