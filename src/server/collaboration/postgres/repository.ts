/**
 * Phase 10.3 — Concrete PostgreSQL durable repository.
 */

import {
  compareVectorClocks,
  type CollaborationCheckpoint,
  type CollaborationOperation,
  type CollaborationProjectId,
} from "@/lib/collaboration";
import type {
  CollaborationMergeSessionId,
  CommitDurableMergeTransactionInput,
  CommitDurableMergeTransactionResult,
  DurableCollaborationMergeConflict,
  DurableCollaborationMergeSession,
  OpenDurableMergeSessionInput,
} from "../semanticMerge/repository";
import { deepFreezeCanonical } from "@/lib/collaboration";
import type {
  CollaborationAccountId,
  CollaborationAuditEventId,
  CollaborationInviteId,
  CollaborationServerResult,
  CommitDurableOperationResult,
  DurableCollaborationAuditEvent,
  DurableCollaborationCheckpoint,
  DurableCollaborationInvite,
  DurableCollaborationMember,
  DurableCollaborationOperation,
  DurableCollaborationProject,
  DurableOperationIntegrityReceipt,
} from "../types";
import type {
  DurableCollaborationMergeResolution,
  DurableOperationLineageMetadata,
} from "../semanticMerge/repository";
import type {
  CollaborationDurableRepository,
  CommitDurableCheckpointInput,
  CommitDurableOperationInput,
} from "../repository";
import {
  getDefaultOperationIntegrityService,
  OPERATION_INTEGRITY_GENESIS_DIGEST,
  type OperationIntegrityService,
} from "../operationIntegrity";
import {
  isPostgresUniqueViolation,
  withPostgresTransaction,
  type PostgresPool,
  type PostgresQueryable,
} from "./client";
import {
  auditToInsertParams,
  checkpointToInsertParams,
  inviteToInsertParams,
  mapAuditRow,
  mapCheckpointRow,
  mapInviteRow,
  mapIntegrityReceiptRow,
  mapMemberRow,
  mapOperationRow,
  mapProjectRow,
  integrityKeyToInsertParams,
  integrityReceiptToInsertParams,
  memberToInsertParams,
  operationToInsertParams,
  projectIdParam,
  projectToInsertParams,
} from "./rowMappers";

const SQL = {
  selectProject:
    "SELECT * FROM collaboration_projects WHERE project_id = $1",
  selectProjectsForAccount: `
    SELECT p.*
    FROM collaboration_projects p
    INNER JOIN collaboration_members m
      ON m.project_id = p.project_id
    WHERE m.account_id = $1
    ORDER BY p.name ASC
  `,
  insertProject: `
    INSERT INTO collaboration_projects (
      project_id, name, owner_account_id, status, head_revision,
      head_fingerprint, last_server_sequence, checkpoint_server_sequence,
      created_at_ms, updated_at_ms, archived_at_ms, version
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
    )
  `,
  updateProjectCas: `
    UPDATE collaboration_projects
    SET
      name = $4,
      status = $5,
      head_revision = $6,
      head_fingerprint = $7,
      last_server_sequence = $8,
      checkpoint_server_sequence = $9,
      updated_at_ms = $10,
      archived_at_ms = $11,
      version = $12
    WHERE project_id = $1
      AND version = $2
      AND owner_account_id = $13
  `,
  selectMember:
    "SELECT * FROM collaboration_members WHERE project_id = $1 AND account_id = $2",
  selectMemberByActor:
    "SELECT * FROM collaboration_members WHERE project_id = $1 AND actor_id = $2",
  selectMembers:
    "SELECT * FROM collaboration_members WHERE project_id = $1 ORDER BY account_id ASC",
  upsertMember: `
    INSERT INTO collaboration_members (
      project_id, account_id, actor_id, display_name, role,
      joined_at_ms, updated_at_ms
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (project_id, account_id) DO UPDATE SET
      actor_id = EXCLUDED.actor_id,
      display_name = EXCLUDED.display_name,
      role = EXCLUDED.role,
      updated_at_ms = EXCLUDED.updated_at_ms
  `,
  deleteMember:
    "DELETE FROM collaboration_members WHERE project_id = $1 AND account_id = $2",
  countOwners:
    "SELECT COUNT(*)::text AS count FROM collaboration_members WHERE project_id = $1 AND role = 'owner'",
  countMembers:
    "SELECT COUNT(*)::text AS count FROM collaboration_members WHERE project_id = $1",
  insertInvite: `
    INSERT INTO collaboration_invites (
      invite_id, project_id, invited_by_account_id, role, token_digest,
      email_hint, status, created_at_ms, expires_at_ms,
      accepted_by_account_id, accepted_at_ms, revoked_at_ms
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
    )
  `,
  countPendingInvites: `
    SELECT COUNT(*)::text AS count
    FROM collaboration_invites
    WHERE project_id = $1
      AND status = 'pending'
      AND expires_at_ms > $2
  `,
  selectInvite:
    "SELECT * FROM collaboration_invites WHERE invite_id = $1",
  selectInviteByDigest:
    "SELECT * FROM collaboration_invites WHERE token_digest = $1",
  selectInvites:
    "SELECT * FROM collaboration_invites WHERE project_id = $1 ORDER BY created_at_ms ASC",
  updateInvite: `
    UPDATE collaboration_invites
    SET
      invited_by_account_id = $2,
      role = $3,
      token_digest = $4,
      email_hint = $5,
      status = $6,
      created_at_ms = $7,
      expires_at_ms = $8,
      accepted_by_account_id = $9,
      accepted_at_ms = $10,
      revoked_at_ms = $11
    WHERE invite_id = $1
  `,
  acceptInviteCas: `
    UPDATE collaboration_invites
    SET
      invited_by_account_id = $2,
      role = $3,
      token_digest = $4,
      email_hint = $5,
      status = $6,
      created_at_ms = $7,
      expires_at_ms = $8,
      accepted_by_account_id = $9,
      accepted_at_ms = $10,
      revoked_at_ms = $11
    WHERE invite_id = $1
      AND status = 'pending'
  `,
  selectOperationById: `
    SELECT * FROM collaboration_operations
    WHERE project_id = $1 AND operation_id = $2
  `,
  selectOperationByActorSequence: `
    SELECT * FROM collaboration_operations
    WHERE project_id = $1 AND actor_id = $2 AND client_sequence = $3
  `,
  selectOperationsAfter: `
    SELECT * FROM collaboration_operations
    WHERE project_id = $1 AND server_sequence > $2
    ORDER BY server_sequence ASC
    LIMIT $3
  `,
  selectOperationsAfterSequence: `
    SELECT * FROM collaboration_operations
    WHERE project_id = $1 AND server_sequence > $2
    ORDER BY server_sequence ASC
    LIMIT $3
  `,
  updateProjectForOperationCas: `
    UPDATE collaboration_projects
    SET
      name = $4,
      status = $5,
      head_revision = $6,
      head_fingerprint = $7,
      last_server_sequence = $8,
      checkpoint_server_sequence = $9,
      updated_at_ms = $10,
      archived_at_ms = $11,
      version = $12
    WHERE project_id = $1
      AND version = $2
      AND last_server_sequence = $3
  `,
  insertOperation: `
    INSERT INTO collaboration_operations (
      project_id, server_sequence, operation_id, actor_id, client_sequence,
      content_fingerprint, operation_json, disposition, resulting_revision,
      resulting_fingerprint, committed_at_ms
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
    )
  `,
  selectIntegrityReceipt: `
    SELECT * FROM collaboration_operation_integrity_receipts
    WHERE project_id = $1 AND server_sequence = $2
  `,
  selectLatestIntegrityReceipt: `
    SELECT * FROM collaboration_operation_integrity_receipts
    WHERE project_id = $1
    ORDER BY server_sequence DESC
    LIMIT 1
  `,
  selectLatestIntegrityReceiptForUpdate: `
    SELECT * FROM collaboration_operation_integrity_receipts
    WHERE project_id = $1
    ORDER BY server_sequence DESC
    LIMIT 1
    FOR UPDATE
  `,
  listIntegrityReceipts: `
    SELECT * FROM collaboration_operation_integrity_receipts
    WHERE project_id = $1
    ORDER BY server_sequence ASC
  `,
  upsertIntegrityKey: `
    INSERT INTO collaboration_operation_integrity_keys (
      signing_key_id, state, public_key_jwk, created_at_ms
    ) VALUES ($1, $2, $3, $4)
    ON CONFLICT (signing_key_id) DO UPDATE SET
      state = EXCLUDED.state,
      public_key_jwk = EXCLUDED.public_key_jwk
  `,
  insertIntegrityReceipt: `
    INSERT INTO collaboration_operation_integrity_receipts (
      project_id, server_sequence, operation_id, operation_fingerprint,
      disposition, resulting_revision, resulting_fingerprint, committed_at_ms,
      previous_receipt_digest, payload_digest, signing_key_id, signature, purpose
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
    )
  `,
  selectLatestCheckpoint: `
    SELECT * FROM collaboration_checkpoints
    WHERE project_id = $1
    ORDER BY server_sequence DESC, checkpoint_id ASC
    LIMIT 1
  `,
  updateProjectForCheckpointCas: `
    UPDATE collaboration_projects
    SET
      name = $4,
      status = $5,
      head_revision = $6,
      head_fingerprint = $7,
      last_server_sequence = $8,
      checkpoint_server_sequence = $9,
      updated_at_ms = $10,
      archived_at_ms = $11,
      version = $12
    WHERE project_id = $1
      AND version = $2
  `,
  insertCheckpoint: `
    INSERT INTO collaboration_checkpoints (
      project_id, checkpoint_id, server_sequence, content_fingerprint,
      checkpoint_json, committed_at_ms
    ) VALUES ($1, $2, $3, $4, $5, $6)
  `,
  deleteOperationsThrough: `
    DELETE FROM collaboration_operations
    WHERE project_id = $1 AND server_sequence <= $2
  `,
  insertAudit: `
    INSERT INTO collaboration_audit_events (
      audit_event_id, project_id, actor_account_id, action,
      occurred_at_ms, target_id, metadata_json
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)
  `,
  selectAuditEvents: `
    SELECT * FROM collaboration_audit_events
    WHERE project_id = $1
    ORDER BY occurred_at_ms ASC
  `,
} as const;

/**
 * Phase 10.4 extension point: operation integrity receipts are inserted in
 * the same transaction immediately after `insertOperation`.
 */
export const POSTGRES_OPERATION_INTEGRITY_RECEIPT_EXTENSION_POINT =
  "collaboration_operation_integrity_receipts" as const;

function sameDurableOperation(
  left: DurableCollaborationOperation,
  right: DurableCollaborationOperation
): boolean {
  return (
    left.serverSequence === right.serverSequence &&
    left.disposition === right.disposition &&
    left.resultingRevision === right.resultingRevision &&
    left.resultingFingerprint === right.resultingFingerprint &&
    left.committedAtUnixMs === right.committedAtUnixMs &&
    left.operation.id === right.operation.id &&
    left.operation.contentFingerprint === right.operation.contentFingerprint
  );
}

function missingIntegrityReceipt<T>(): CollaborationServerResult<T> {
  return {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      retryable: true,
      message:
        "Durable operation exists but its integrity receipt is unavailable",
    },
  };
}

async function syncIntegrityPublicKeys(
  client: PostgresQueryable,
  integrity: OperationIntegrityService
): Promise<void> {
  const records = await integrity.listPublicKeyRecords();
  for (const record of records) {
    await client.query(SQL.upsertIntegrityKey, [
      ...integrityKeyToInsertParams(record),
    ]);
  }
}

async function insertIntegrityReceipt(
  client: PostgresQueryable,
  receipt: DurableOperationIntegrityReceipt
): Promise<void> {
  await client.query(SQL.insertIntegrityReceipt, [
    ...integrityReceiptToInsertParams(receipt),
  ]);
}

function projectNotFound<T>(): CollaborationServerResult<T> {
  return {
    ok: false,
    error: {
      code: "PROJECT_NOT_FOUND",
      retryable: false,
      message: "Collaboration project was not found",
    },
  };
}

function sequenceConflict<T>(message: string): CollaborationServerResult<T> {
  return {
    ok: false,
    error: {
      code: "SEQUENCE_CONFLICT",
      retryable: true,
      message,
    },
  };
}

function operationFork(operationId: string): CollaborationServerResult<never> {
  return {
    ok: false,
    error: {
      code: "OPERATION_FORK",
      retryable: false,
      message: "Operation id or server sequence already exists",
      operationId,
    },
  };
}

async function insertAuditEvent(
  client: PostgresQueryable,
  event: DurableCollaborationAuditEvent
): Promise<void> {
  await client.query(SQL.insertAudit, [...auditToInsertParams(event)]);
}

async function assertCasRowCount(
  result: { rowCount: number | null },
  message: string
): Promise<CollaborationServerResult<never> | null> {
  if ((result.rowCount ?? 0) !== 1) {
    return sequenceConflict(message);
  }
  return null;
}

function projectUpdateParams(project: DurableCollaborationProject) {
  return [
    String(project.id),
    project.name,
    project.status,
    project.headRevision,
    project.headFingerprint,
    project.lastServerSequence,
    project.checkpointServerSequence,
    project.updatedAtUnixMs,
    project.archivedAtUnixMs ?? null,
    project.version,
    String(project.ownerAccountId),
  ] as const;
}

export function createPostgresCollaborationDurableRepository(
  pool: PostgresPool,
  options?: { integrity?: OperationIntegrityService }
): CollaborationDurableRepository {
  let integrityService = options?.integrity;
  const resolveIntegrity = async () =>
    integrityService ??
    (integrityService = await getDefaultOperationIntegrityService());

  const mergeSessions = new Map<string, DurableCollaborationMergeSession>();
  const mergeConflicts = new Map<string, DurableCollaborationMergeConflict[]>();
  const mergeResolutions = new Map<
    string,
    DurableCollaborationMergeResolution[]
  >();
  const operationLineage = new Map<string, DurableOperationLineageMetadata>();
  const mergeSessionKey = (
    projectId: CollaborationProjectId,
    sessionId: CollaborationMergeSessionId
  ) => `${String(projectId)}\u0000${String(sessionId)}`;
  const freeze = <T,>(value: T): T => deepFreezeCanonical(value) as T;

  return {
    async createProject(input) {
      if (
        input.owner.projectId !== input.project.id ||
        input.owner.accountId !== input.project.ownerAccountId ||
        input.owner.role !== "owner"
      ) {
        return {
          ok: false,
          error: {
            code: "OWNER_INVARIANT",
            retryable: false,
            message: "Project creator must be its owner member",
          },
        };
      }

      try {
        return await withPostgresTransaction(pool, async (client) => {
          await client.query(SQL.insertProject, [...projectToInsertParams(input.project)]);
          await client.query(SQL.upsertMember, [...memberToInsertParams(input.owner)]);
          await insertAuditEvent(client, input.auditEvent);
          return { ok: true, value: input.project };
        });
      } catch (error) {
        if (isPostgresUniqueViolation(error)) {
          return sequenceConflict("Project id already exists");
        }
        throw error;
      }
    },

    async getProject(projectId) {
      const result = await pool.query(SQL.selectProject, [projectIdParam(projectId)]);
      const row = result.rows[0];
      return row ? mapProjectRow(row) : undefined;
    },

    async updateProject(input) {
      if (input.project.version !== input.expectedVersion + 1) {
        return sequenceConflict("Project version compare-and-swap failed");
      }

      return withPostgresTransaction(pool, async (client) => {
        const updated = await client.query(SQL.updateProjectCas, [
          String(input.project.id),
          input.expectedVersion,
          ...projectUpdateParams(input.project).slice(1),
        ]);
        const casFailure = await assertCasRowCount(
          updated,
          "Project version compare-and-swap failed"
        );
        if (casFailure) return casFailure;
        await insertAuditEvent(client, input.auditEvent);
        return { ok: true, value: input.project };
      });
    },

    async listProjectsForAccount(accountId) {
      const result = await pool.query(SQL.selectProjectsForAccount, [
        String(accountId),
      ]);
      return result.rows.map((row) => mapProjectRow(row));
    },

    async getMember(projectId, accountId) {
      const result = await pool.query(SQL.selectMember, [
        projectIdParam(projectId),
        String(accountId),
      ]);
      const row = result.rows[0];
      return row ? mapMemberRow(row) : undefined;
    },

    async getMemberByActor(projectId, actorId) {
      const result = await pool.query(SQL.selectMemberByActor, [
        projectIdParam(projectId),
        actorId,
      ]);
      const row = result.rows[0];
      return row ? mapMemberRow(row) : undefined;
    },

    async listMembers(projectId) {
      const result = await pool.query(SQL.selectMembers, [
        projectIdParam(projectId),
      ]);
      return result.rows.map((row) => mapMemberRow(row));
    },

    async upsertMember(input) {
      const project = await this.getProject(input.member.projectId);
      if (!project) return projectNotFound();

      if (
        input.member.role === "owner" &&
        input.member.accountId !== project.ownerAccountId
      ) {
        return {
          ok: false,
          error: {
            code: "OWNER_INVARIANT",
            retryable: false,
            message: "Owner role requires explicit ownership transfer",
          },
        };
      }

      const members = await this.listMembers(input.member.projectId);
      const current = members.find(
        (member) => member.accountId === input.member.accountId
      );
      if (
        current?.role === "owner" &&
        input.member.role !== "owner" &&
        members.filter((member) => member.role === "owner").length === 1
      ) {
        return {
          ok: false,
          error: {
            code: "OWNER_INVARIANT",
            retryable: false,
            message: "The final owner cannot be demoted",
          },
        };
      }

      return withPostgresTransaction(pool, async (client) => {
        await client.query(SQL.upsertMember, [...memberToInsertParams(input.member)]);
        await insertAuditEvent(client, input.auditEvent);
        return { ok: true, value: input.member };
      });
    },

    async removeMember(input) {
      const members = await this.listMembers(input.projectId);
      const current = members.find(
        (member) => member.accountId === input.accountId
      );
      if (!current) return { ok: true, value: undefined };

      if (current.role === "owner") {
        const owners = members.filter((member) => member.role === "owner");
        if (owners.length === 1) {
          return {
            ok: false,
            error: {
              code: "OWNER_INVARIANT",
              retryable: false,
              message: "The final owner cannot be removed",
            },
          };
        }
      }

      return withPostgresTransaction(pool, async (client) => {
        await client.query(SQL.deleteMember, [
          projectIdParam(input.projectId),
          String(input.accountId),
        ]);
        await insertAuditEvent(client, input.auditEvent);
        return { ok: true, value: undefined };
      });
    },

    async createInvite(input) {
      const project = await this.getProject(input.invite.projectId);
      if (!project) return projectNotFound();

      const pending = await pool.query(SQL.countPendingInvites, [
        projectIdParam(input.invite.projectId),
        input.nowUnixMs,
      ]);
      const pendingCount = Number(pending.rows[0]?.count ?? 0);
      if (pendingCount >= input.maxPendingInvites) {
        return {
          ok: false,
          error: {
            code: "CAPACITY_EXCEEDED",
            retryable: false,
            message: "Project pending invite capacity has been reached",
          },
        };
      }

      try {
        return await withPostgresTransaction(pool, async (client) => {
          await client.query(SQL.insertInvite, [...inviteToInsertParams(input.invite)]);
          await insertAuditEvent(client, input.auditEvent);
          return { ok: true, value: input.invite };
        });
      } catch (error) {
        if (isPostgresUniqueViolation(error)) {
          return sequenceConflict("Invite id or token digest already exists");
        }
        throw error;
      }
    },

    async getInvite(inviteId) {
      const result = await pool.query(SQL.selectInvite, [String(inviteId)]);
      const row = result.rows[0];
      return row ? mapInviteRow(row) : undefined;
    },

    async findInviteByDigest(tokenDigest) {
      const result = await pool.query(SQL.selectInviteByDigest, [tokenDigest]);
      const row = result.rows[0];
      return row ? mapInviteRow(row) : undefined;
    },

    async listInvites(projectId) {
      const result = await pool.query(SQL.selectInvites, [
        projectIdParam(projectId),
      ]);
      return result.rows.map((row) => mapInviteRow(row));
    },

    async updateInvite(input) {
      const existing = await this.getInvite(input.invite.id);
      if (!existing) {
        return {
          ok: false,
          error: {
            code: "INVITE_INVALID",
            retryable: false,
            message: "Invite was not found",
          },
        };
      }

      return withPostgresTransaction(pool, async (client) => {
        await client.query(SQL.updateInvite, [...inviteToInsertParams(input.invite)]);
        await insertAuditEvent(client, input.auditEvent);
        return { ok: true, value: input.invite };
      });
    },

    async acceptInviteAtomic(input) {
      if (
        input.invite.status !== "accepted" ||
        input.invite.projectId !== input.member.projectId
      ) {
        return {
          ok: false,
          error: {
            code: "INVITE_INVALID",
            retryable: false,
            message: "Accepted invite and member do not match",
          },
        };
      }

      const members = await this.listMembers(input.member.projectId);
      const exists = members.some(
        (member) => member.accountId === input.member.accountId
      );
      if (!exists && members.length >= input.maxMembers) {
        return {
          ok: false,
          error: {
            code: "CAPACITY_EXCEEDED",
            retryable: false,
            message: "Project member capacity has been reached",
          },
        };
      }

      return withPostgresTransaction(pool, async (client) => {
        const updatedInvite = await client.query(SQL.acceptInviteCas, [
          ...inviteToInsertParams(input.invite),
        ]);
        const inviteFailure = await assertCasRowCount(
          updatedInvite,
          "Invite is no longer pending"
        );
        if (inviteFailure) {
          return {
            ok: false,
            error: {
              code: "INVITE_INVALID",
              retryable: false,
              message: "Invite is no longer pending",
            },
          };
        }

        await client.query(SQL.upsertMember, [...memberToInsertParams(input.member)]);
        await insertAuditEvent(client, input.auditEvent);
        return { ok: true, value: input.member };
      });
    },

    async findOperationById(projectId, operationId) {
      const result = await pool.query(SQL.selectOperationById, [
        projectIdParam(projectId),
        operationId,
      ]);
      const row = result.rows[0];
      return row ? mapOperationRow(row) : undefined;
    },

    async findOperationByActorSequence(projectId, actorId, clientSequence) {
      const result = await pool.query(SQL.selectOperationByActorSequence, [
        projectIdParam(projectId),
        actorId,
        clientSequence,
      ]);
      const row = result.rows[0];
      return row ? mapOperationRow(row) : undefined;
    },

    async listOperationsAfter(projectId, serverSequence, limit) {
      if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new TypeError("Operation replay limit must be positive");
      }
      const result = await pool.query(SQL.selectOperationsAfter, [
        projectIdParam(projectId),
        serverSequence,
        limit,
      ]);
      return result.rows.map((row) => mapOperationRow(row));
    },

    async listConcurrentConflictCandidates(
      projectId,
      operation,
      afterServerSequence,
      limit
    ) {
      if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new TypeError("Conflict candidate limit must be positive");
      }
      const result = await pool.query(SQL.selectOperationsAfterSequence, [
        projectIdParam(projectId),
        afterServerSequence,
        limit,
      ]);
      return result.rows
        .map((row) => mapOperationRow(row))
        .filter(
          (record) =>
            compareVectorClocks(
              record.operation.vectorClock,
              operation.vectorClock
            ) === "concurrent"
        );
    },

    async commitOperation(input) {
      const integrity = await resolveIntegrity();
      let existingById: DurableCollaborationOperation | undefined;
      try {
        existingById = await this.findOperationById(
          input.operation.projectId,
          String(input.operation.operation.id)
        );
      } catch {
        existingById = undefined;
      }
      if (
        existingById &&
        sameDurableOperation(existingById, input.operation)
      ) {
        const receipt = await this.getIntegrityReceipt(
          input.operation.projectId,
          existingById.serverSequence
        );
        if (!receipt) return missingIntegrityReceipt();
        return {
          ok: true,
          value: {
            operation: existingById,
            integrityReceipt: receipt,
          },
        };
      }

      const current = await this.getProject(input.operation.projectId);
      if (!current) return projectNotFound();

      if (
        current.version !== input.expectedProjectVersion ||
        current.lastServerSequence !== input.expectedLastServerSequence ||
        input.operation.serverSequence !== current.lastServerSequence + 1 ||
        input.nextProject.lastServerSequence !== input.operation.serverSequence ||
        input.nextProject.version !== current.version + 1
      ) {
        return sequenceConflict("Atomic operation commit compare-and-swap failed");
      }

      try {
        return await withPostgresTransaction(pool, async (client) => {
          const updated = await client.query(SQL.updateProjectForOperationCas, [
            String(input.nextProject.id),
            input.expectedProjectVersion,
            input.expectedLastServerSequence,
            ...projectUpdateParams(input.nextProject).slice(1, -1),
          ]);
          const casFailure = await assertCasRowCount(
            updated,
            "Atomic operation commit compare-and-swap failed"
          );
          if (casFailure) return casFailure;

          await client.query(SQL.insertOperation, [
            ...operationToInsertParams(input.operation),
          ]);

          const latestReceiptResult = await client.query(
            SQL.selectLatestIntegrityReceiptForUpdate,
            [projectIdParam(input.operation.projectId)]
          );
          const latestReceiptRow = latestReceiptResult.rows[0];
          const previousReceiptDigest = latestReceiptRow
            ? mapIntegrityReceiptRow(latestReceiptRow).payloadDigest
            : OPERATION_INTEGRITY_GENESIS_DIGEST;
          await syncIntegrityPublicKeys(client, integrity);
          const integrityReceipt = await integrity.signCommitReceipt({
            operation: input.operation,
            previousReceiptDigest,
          });
          await insertIntegrityReceipt(client, integrityReceipt);
          void POSTGRES_OPERATION_INTEGRITY_RECEIPT_EXTENSION_POINT;
          await insertAuditEvent(client, input.auditEvent);
          return {
            ok: true,
            value: {
              operation: input.operation,
              integrityReceipt,
            },
          };
        });
      } catch (error) {
        if (isPostgresUniqueViolation(error)) {
          let existing: DurableCollaborationOperation | undefined;
          try {
            existing = await this.findOperationById(
              input.operation.projectId,
              String(input.operation.operation.id)
            );
          } catch {
            existing = undefined;
          }
          if (
            existing &&
            sameDurableOperation(existing, input.operation)
          ) {
            const receipt = await this.getIntegrityReceipt(
              input.operation.projectId,
              existing.serverSequence
            );
            if (receipt) {
              return {
                ok: true,
                value: {
                  operation: existing,
                  integrityReceipt: receipt,
                },
              };
            }
            return missingIntegrityReceipt();
          }
          return operationFork(String(input.operation.operation.id));
        }
        throw error;
      }
    },

    async getIntegrityReceipt(projectId, serverSequence) {
      const result = await pool.query(SQL.selectIntegrityReceipt, [
        projectIdParam(projectId),
        serverSequence,
      ]);
      const row = result.rows[0];
      return row ? mapIntegrityReceiptRow(row) : undefined;
    },

    async getLatestIntegrityReceipt(projectId) {
      const result = await pool.query(SQL.selectLatestIntegrityReceipt, [
        projectIdParam(projectId),
      ]);
      const row = result.rows[0];
      return row ? mapIntegrityReceiptRow(row) : undefined;
    },

    async listIntegrityReceipts(projectId) {
      const result = await pool.query(SQL.listIntegrityReceipts, [
        projectIdParam(projectId),
      ]);
      return result.rows.map((row) => mapIntegrityReceiptRow(row));
    },

    async latestCheckpoint(projectId) {
      const result = await pool.query(SQL.selectLatestCheckpoint, [
        projectIdParam(projectId),
      ]);
      const row = result.rows[0];
      return row ? mapCheckpointRow(row) : undefined;
    },

    async commitCheckpoint(input) {
      const current = await this.getProject(input.checkpoint.projectId);
      if (!current) return projectNotFound();

      if (
        current.version !== input.expectedProjectVersion ||
        input.nextProject.version !== current.version + 1 ||
        input.checkpoint.serverSequence > current.lastServerSequence ||
        input.nextProject.checkpointServerSequence !==
          input.checkpoint.serverSequence
      ) {
        return sequenceConflict(
          "Atomic checkpoint commit compare-and-swap failed"
        );
      }

      try {
        return await withPostgresTransaction(pool, async (client) => {
          const updated = await client.query(SQL.updateProjectForCheckpointCas, [
            String(input.nextProject.id),
            input.expectedProjectVersion,
            ...projectUpdateParams(input.nextProject).slice(1, -1),
          ]);
          const casFailure = await assertCasRowCount(
            updated,
            "Atomic checkpoint commit compare-and-swap failed"
          );
          if (casFailure) return casFailure;

          await client.query(SQL.insertCheckpoint, [
            ...checkpointToInsertParams(input.checkpoint),
          ]);
          await insertAuditEvent(client, input.auditEvent);
          return { ok: true, value: input.checkpoint };
        });
      } catch (error) {
        if (isPostgresUniqueViolation(error)) {
          return {
            ok: false,
            error: {
              code: "CHECKPOINT_INVALID",
              retryable: false,
              message: "Checkpoint id already exists",
            },
          };
        }
        throw error;
      }
    },

    async compactOperationsThrough(projectId, serverSequence) {
      const before = await pool.query(
        "SELECT COUNT(*)::text AS count FROM collaboration_operations WHERE project_id = $1",
        [projectIdParam(projectId)]
      );
      const beforeCount = Number(before.rows[0]?.count ?? 0);
      const deleted = await pool.query(SQL.deleteOperationsThrough, [
        projectIdParam(projectId),
        serverSequence,
      ]);
      const after = await pool.query(
        "SELECT COUNT(*)::text AS count FROM collaboration_operations WHERE project_id = $1",
        [projectIdParam(projectId)]
      );
      const afterCount = Number(after.rows[0]?.count ?? 0);
      void deleted;
      return beforeCount - afterCount;
    },

    async appendAuditEvent(event) {
      await pool.query(SQL.insertAudit, [...auditToInsertParams(event)]);
    },

    async listAuditEvents(projectId) {
      const result = await pool.query(SQL.selectAuditEvents, [
        projectIdParam(projectId),
      ]);
      return result.rows.map((row) => mapAuditRow(row));
    },

    async findMergeSessionByIncomingOperationId(projectId, incomingOperationId) {
      const session = [...mergeSessions.values()].find(
        (candidate) =>
          candidate.projectId === projectId &&
          candidate.incomingOperationId === incomingOperationId
      );
      return session ? freeze(session) : undefined;
    },

    async getMergeSession(projectId, sessionId) {
      const session = mergeSessions.get(mergeSessionKey(projectId, sessionId));
      return session ? freeze(session) : undefined;
    },

    async listMergeConflicts(projectId, sessionId) {
      return (mergeConflicts.get(mergeSessionKey(projectId, sessionId)) ?? []).map(
        freeze
      );
    },

    async listOpenMergeSessions(projectId) {
      return [...mergeSessions.values()]
        .filter(
          (session) =>
            session.projectId === projectId && session.status === "open"
        )
        .map(freeze);
    },

    async openMergeSession(input) {
      const key = mergeSessionKey(input.session.projectId, input.session.id);
      const duplicate = [...mergeSessions.values()].find(
        (candidate) =>
          candidate.projectId === input.session.projectId &&
          candidate.incomingOperationId === input.session.incomingOperationId
      );
      if (duplicate) return { ok: true, value: freeze(duplicate) };
      if (mergeSessions.has(key)) {
        return sequenceConflict("Merge session id already exists");
      }
      const session = freeze(input.session);
      mergeSessions.set(key, session);
      mergeConflicts.set(key, input.conflicts.map((conflict) => freeze(conflict)));
      await this.appendAuditEvent(input.auditEvent);
      return { ok: true, value: session };
    },

    async commitMergeTransaction(commitInput) {
      const current = await this.getProject(commitInput.session.projectId);
      if (!current) return projectNotFound();
      const sessionKey = mergeSessionKey(
        commitInput.session.projectId,
        commitInput.session.id
      );
      const currentSession = mergeSessions.get(sessionKey);
      if (!currentSession) {
        return {
          ok: false,
          error: {
            code: "MERGE_SESSION_NOT_FOUND",
            retryable: false,
            message: "Merge session was not found",
          },
        };
      }
      if (
        current.version !== commitInput.expectedProjectVersion ||
        current.lastServerSequence !== commitInput.expectedLastServerSequence ||
        currentSession.version !== commitInput.expectedMergeSessionVersion
      ) {
        return sequenceConflict("Atomic merge commit compare-and-swap failed");
      }

      let operationResult: CommitDurableOperationResult | undefined;
      if (commitInput.operation) {
        const committed = await this.commitOperation({
          expectedProjectVersion: commitInput.expectedProjectVersion,
          expectedLastServerSequence: commitInput.expectedLastServerSequence,
          operation: commitInput.operation,
          nextProject: commitInput.nextProject,
          auditEvent: commitInput.auditEvents[0]!,
        });
        if (!committed.ok) return committed;
        operationResult = committed.value;
      } else {
        const updated = await this.updateProject({
          expectedVersion: commitInput.expectedProjectVersion,
          project: commitInput.nextProject,
          auditEvent: commitInput.auditEvents[0]!,
        });
        if (!updated.ok) return updated;
      }

      mergeSessions.set(sessionKey, freeze(commitInput.session));
      mergeConflicts.set(
        sessionKey,
        commitInput.conflicts.map((conflict) => freeze(conflict))
      );
      if (commitInput.resolution) {
        const resolutions = mergeResolutions.get(sessionKey) ?? [];
        mergeResolutions.set(sessionKey, [...resolutions, freeze(commitInput.resolution)]);
      }
      if (commitInput.lineage) {
        operationLineage.set(
          `${String(commitInput.lineage.projectId)}\u0000${commitInput.lineage.operationId}`,
          freeze(commitInput.lineage)
        );
      }
      for (
        let index = commitInput.operation ? 1 : 0;
        index < commitInput.auditEvents.length;
        index += 1
      ) {
        await this.appendAuditEvent(commitInput.auditEvents[index]!);
      }
      return {
        ok: true,
        value: {
          session: freeze(commitInput.session),
          ...(operationResult ? { operation: operationResult } : {}),
        },
      };
    },
  };
}

export type {
  CollaborationDurableRepository,
  CommitDurableCheckpointInput,
  CommitDurableOperationInput,
  CollaborationOperation,
  CollaborationCheckpoint,
  CollaborationProjectId,
  CollaborationAccountId,
  CollaborationInviteId,
  CollaborationAuditEventId,
};
