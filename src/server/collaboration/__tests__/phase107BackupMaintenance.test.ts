/**
 * Phase 10.7 — Backup, restore, retention, and maintenance gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase107BackupMaintenance.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asCollaborationCheckpointId,
  buildCollaborationBootstrapSnapshot,
  createCollaborationCommentState,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  PROJECT_ID,
  commandBridgeFixture,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  COLLABORATION_BACKUP_REDACTED_INVITE_TOKEN,
  COLLABORATION_POSTGRES_MAINTENANCE_UP_MIGRATION,
  COLLABORATION_POSTGRES_SCHEMA_VERSION,
  applyCollaborationPostgresMigrations,
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationInviteId,
  assertCollaborationRecoveryDrillReportSanitized,
  collectCollaborationBackupSnapshot,
  createAuthoritativeCollaborationSequencer,
  createCollaborationBackupBundle,
  createCollaborationRecoveryDrillReport,
  createDurableCollaborationCheckpoint,
  createDurableCollaborationProject,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationDurableRepository,
  createInMemoryCollaborationMaintenanceLeaseStore,
  createPostgresCollaborationMaintenanceLeaseStore,
  createTestOperationIntegrityService,
  runCollaborationProjectCompactionMaintenance,
  sanitizeCollaborationBackupSnapshot,
  scanCollaborationBackupForbiddenContent,
  validateCollaborationBackupBundle,
  validateCollaborationRestoreCollisionPolicy,
  type CollaborationBackupBundle,
  type PostgresPoolClient,
  type PostgresQueryResult,
} from "@/server/collaboration";

const NOW = 1_840_000_000_000;
const ACCOUNT = asCollaborationAccountId("phase107-account");

function audit(index: number) {
  return asCollaborationAuditEventId(`phase107-audit-${index}`);
}

class FakePostgresPool {
  readonly queries: Array<{ sql: string; values?: readonly unknown[] }> = [];

  constructor(
    private readonly handler: (
      sql: string,
      values?: readonly unknown[]
    ) => PostgresQueryResult
  ) {}

  async connect(): Promise<PostgresPoolClient> {
    return {
      query: async (sql, values) => this.query(sql, values),
      release: () => undefined,
    };
  }

  async query<TRow extends Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<PostgresQueryResult<TRow>> {
    this.queries.push({ sql, values });
    return this.handler(sql, values) as PostgresQueryResult<TRow>;
  }
}

async function projectFixture() {
  const integrity = await createTestOperationIntegrityService("phase107-key", NOW);
  const repositoryHarness = createInMemoryCollaborationDurableRepository({
    integrity,
  });
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const owner = {
    accountId: ACCOUNT,
    actorId: ACTOR_A,
    authSessionId: "phase107-auth" as never,
    displayName: "Phase 107",
    authenticatedAtUnixMs: NOW - 1_000,
    expiresAtUnixMs: NOW + 60_000,
  };
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 107 Backup",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: NOW,
    auditEventId: audit(1),
  });
  if (!created.ok) throw new Error(created.error.message);
  const projection = createHeadlessCommandBusCollaborationProjection({
    projects: [{ projectId: PROJECT_ID, state: command.state }],
    registry: command.registry,
    contextFor: ({ state }) => ({
      ...command.context,
      currentRevision: state.editRevision,
    }),
  });
  const sequencer = createAuthoritativeCollaborationSequencer({
    repository: repositoryHarness.repository,
    projection,
  });
  await sequencer.sequence({
    principal: owner,
    operation: operation(),
    nowUnixMs: NOW + 1,
    auditEventId: audit(2),
  });
  return { repositoryHarness, projection, owner, integrity, sequencer };
}

async function backupBundleFixture() {
  const fixture = await projectFixture();
  const snapshot = await collectCollaborationBackupSnapshot({
    repository: fixture.repositoryHarness.repository,
    projectIds: [PROJECT_ID],
  });
  const bundle = createCollaborationBackupBundle({
    createdAtUnixMs: NOW + 10,
    payload: snapshot,
  });
  return { ...fixture, bundle };
}

describe("Phase 10.7 backup and maintenance", () => {
  it("1. Builds a manifest with schema version, watermarks, receipt head, timestamp, and checksum", async () => {
    const { bundle } = await backupBundleFixture();
    expect(bundle.manifest.formatVersion).toBe(1);
    expect(bundle.manifest.schemaVersion).toBe(COLLABORATION_POSTGRES_SCHEMA_VERSION);
    expect(bundle.manifest.projectCount).toBe(1);
    expect(bundle.manifest.createdAtUnixMs).toBe(NOW + 10);
    expect(bundle.manifest.payloadChecksum).toMatch(/^colb_[a-f0-9]+$/);
    const project = bundle.manifest.projects[0]!;
    expect(project.checkpointServerSequence).toBe(0);
    expect(project.lastServerSequence).toBe(1);
    expect(project.receiptChainHeadDigest).toBeTruthy();
    expect(project.operationCount).toBe(1);
  });

  it("2. Redacts invite token digests and rejects forbidden backup content", async () => {
    const { repositoryHarness } = await projectFixture();
    await repositoryHarness.repository.createInvite({
      invite: {
        id: asCollaborationInviteId("phase107-invite"),
        projectId: PROJECT_ID,
        invitedByAccountId: ACCOUNT,
        role: "editor",
        tokenDigest: "super-secret-token-digest-value",
        status: "pending",
        createdAtUnixMs: NOW,
        expiresAtUnixMs: NOW + 60_000,
      },
      auditEvent: {
        id: audit(20),
        projectId: PROJECT_ID,
        actorAccountId: ACCOUNT,
        action: "invite.created",
        occurredAtUnixMs: NOW,
        targetId: "phase107-invite",
        metadata: {},
      },
      maxPendingInvites: 10,
      nowUnixMs: NOW,
    });
    const snapshot = await collectCollaborationBackupSnapshot({
      repository: repositoryHarness.repository,
      projectIds: [PROJECT_ID],
    });
    const sanitized = sanitizeCollaborationBackupSnapshot(snapshot);
    expect(sanitized.invites[0]?.tokenDigest).toBe(
      COLLABORATION_BACKUP_REDACTED_INVITE_TOKEN
    );
    expect(
      scanCollaborationBackupForbiddenContent({
        payload: {
          database_url: "postgresql://user:pass@host/db",
        },
      })
    ).not.toHaveLength(0);
    expect(
      scanCollaborationBackupForbiddenContent(
        createCollaborationBackupBundle({
          createdAtUnixMs: NOW,
          payload: sanitized,
        })
      )
    ).toHaveLength(0);
  });

  it("3. Rejects restore when checksum or schema version do not match", async () => {
    const { bundle, integrity } = await backupBundleFixture();
    const tampered: CollaborationBackupBundle = {
      manifest: {
        ...bundle.manifest,
        payloadChecksum: "deadbeef",
      },
      payload: bundle.payload,
    };
    const checksumResult = await validateCollaborationBackupBundle({
      bundle: tampered,
      integrity,
    });
    expect(checksumResult.ok).toBe(false);
    if (!checksumResult.ok) {
      expect(checksumResult.error.code).toBe("BACKUP_CHECKSUM_MISMATCH");
    }
    const schemaResult = await validateCollaborationBackupBundle({
      bundle,
      integrity,
      expectedSchemaVersion: 99,
    });
    expect(schemaResult.ok).toBe(false);
    if (!schemaResult.ok) {
      expect(schemaResult.error.code).toBe("BACKUP_SCHEMA_MISMATCH");
    }
  });

  it("4. Validates sequence continuity, checkpoint consistency, and receipt chain", async () => {
    const { bundle, integrity } = await backupBundleFixture();
    const validated = await validateCollaborationBackupBundle({
      bundle,
      integrity,
    });
    expect(validated.ok).toBe(true);

    const gapBundle: CollaborationBackupBundle = {
      manifest: bundle.manifest,
      payload: {
        ...bundle.payload,
        operations: bundle.payload.operations.filter(
          (operation) => operation.serverSequence !== 1
        ),
      },
    };
    const gapResult = await validateCollaborationBackupBundle({
      bundle: gapBundle,
      integrity,
    });
    expect(gapResult.ok).toBe(false);
    if (!gapResult.ok) {
      expect(gapResult.error.code).toBe("BACKUP_CHECKSUM_MISMATCH");
    }
  });

  it("5. Enforces restore project collision policy", async () => {
    const { bundle, repositoryHarness } = await backupBundleFixture();
    const abort = await validateCollaborationRestoreCollisionPolicy({
      repository: repositoryHarness.repository,
      bundle,
      policy: "abort",
    });
    expect(abort.ok).toBe(false);
    if (!abort.ok) {
      expect(abort.error.code).toBe("BACKUP_COLLISION");
    }
    const skip = await validateCollaborationRestoreCollisionPolicy({
      repository: repositoryHarness.repository,
      bundle,
      policy: "skip-existing",
    });
    expect(skip.ok).toBe(true);
    if (skip.ok) expect(skip.value).toHaveLength(0);
  });

  it("6. Prevents two nodes from holding the same compaction lease", async () => {
    const leaseStore = createInMemoryCollaborationMaintenanceLeaseStore();
    const first = await leaseStore.acquire({
      projectId: PROJECT_ID,
      holderNodeId: "node-a",
      purpose: "compaction",
      nowUnixMs: NOW,
      ttlMs: 5_000,
    });
    const second = await leaseStore.acquire({
      projectId: PROJECT_ID,
      holderNodeId: "node-b",
      purpose: "compaction",
      nowUnixMs: NOW + 1,
      ttlMs: 5_000,
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe("LEASE_HELD");
  });

  it("7. Commits checkpoint before compaction and never compacts below the watermark", async () => {
    const { repositoryHarness, projection, owner } = await projectFixture();
    let checkpointCommitted = false;
    const leaseStore = createInMemoryCollaborationMaintenanceLeaseStore();
    const result = await runCollaborationProjectCompactionMaintenance({
      repository: repositoryHarness.repository,
      leaseStore,
      nodeId: "node-a",
      projectId: PROJECT_ID,
      nowUnixMs: NOW + 5,
      createCheckpoint: async () => {
        checkpointCommitted = true;
        return createDurableCollaborationCheckpoint({
          repository: repositoryHarness.repository,
          projection,
          principal: owner,
          projectId: PROJECT_ID,
          checkpointId: asCollaborationCheckpointId("phase107-checkpoint"),
          comments: createCollaborationCommentState(),
          nowUnixMs: NOW + 6,
          auditEventId: audit(30),
          compact: false,
        });
      },
    });
    expect(checkpointCommitted).toBe(true);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.compactedOperations).toBe(1);
    expect(repositoryHarness.snapshot().operations).toHaveLength(0);
    expect(repositoryHarness.snapshot().checkpoints).toHaveLength(1);
  });

  it("8. Allows retry after lease expiry or interrupted maintenance", async () => {
    const leaseStore = createInMemoryCollaborationMaintenanceLeaseStore();
    const first = await leaseStore.acquire({
      projectId: PROJECT_ID,
      holderNodeId: "node-a",
      purpose: "compaction",
      nowUnixMs: NOW,
      ttlMs: 100,
    });
    expect(first.ok).toBe(true);
    const blocked = await leaseStore.acquire({
      projectId: PROJECT_ID,
      holderNodeId: "node-b",
      purpose: "compaction",
      nowUnixMs: NOW + 10,
      ttlMs: 100,
    });
    expect(blocked.ok).toBe(false);
    const recovered = await leaseStore.acquire({
      projectId: PROJECT_ID,
      holderNodeId: "node-b",
      purpose: "compaction",
      nowUnixMs: NOW + 200,
      ttlMs: 100,
    });
    expect(recovered.ok).toBe(true);

    const { repositoryHarness } = await projectFixture();
    const interrupted = await runCollaborationProjectCompactionMaintenance({
      repository: repositoryHarness.repository,
      leaseStore,
      nodeId: "node-a",
      projectId: PROJECT_ID,
      nowUnixMs: NOW + 300,
      createCheckpoint: async () => ({
        ok: false,
        error: {
          code: "CHECKPOINT_INVALID",
          retryable: true,
          message: "Simulated interrupted maintenance",
        },
      }),
    });
    expect(interrupted.ok).toBe(false);
    const retry = await leaseStore.acquire({
      projectId: PROJECT_ID,
      holderNodeId: "node-b",
      purpose: "compaction",
      nowUnixMs: NOW + 301,
      ttlMs: 100,
    });
    expect(retry.ok).toBe(true);
  });

  it("9. Produces recovery-drill reports with operational metadata only", async () => {
    const { bundle, integrity } = await backupBundleFixture();
    const report = await createCollaborationRecoveryDrillReport({
      drillId: "phase107-drill-1",
      completedAtUnixMs: NOW + 20,
      bundle,
      integrity,
    });
    expect(report.overallStatus).toBe("passed");
    expect(report.projectCount).toBe(1);
    expect(report.projects[0]?.receiptChainStatus).toBe("passed");
    expect(assertCollaborationRecoveryDrillReportSanitized(report)).toEqual([]);
    expect(JSON.stringify(report)).not.toMatch(/token_digest|private_key|postgresql:\/\//i);
  });

  it("10. Does not shell out to pg_dump from domain core", () => {
    const backupSource = readFileSync(
      resolve(process.cwd(), "src/server/collaboration/backupRestore.ts"),
      "utf8"
    );
    const maintenanceSource = readFileSync(
      resolve(process.cwd(), "src/server/collaboration/maintenance.ts"),
      "utf8"
    );
    expect(backupSource).not.toMatch(
      /from ['"]node:child_process['"]|require\(['"]child_process['"]\)|\bexecSync\(|\bspawn\(/
    );
    expect(maintenanceSource).not.toMatch(
      /from ['"]node:child_process['"]|require\(['"]child_process['"]\)|\bexecSync\(|\bspawn\(/
    );
  });

  it("11. Applies PostgreSQL maintenance lease migration", async () => {
    const pool = new FakePostgresPool(() => ({ rows: [], rowCount: null }));
    const result = await applyCollaborationPostgresMigrations(
      pool as import("@/server/collaboration").PostgresPool
    );
    expect(result.schemaVersion).toBe(3);
    expect(
      pool.queries.some((entry) =>
        entry.sql.includes("CREATE TABLE collaboration_maintenance_leases")
      )
    ).toBe(true);
    expect(COLLABORATION_POSTGRES_MAINTENANCE_UP_MIGRATION).toContain(
      "purpose = 'compaction'"
    );
  });

  it("12. Uses parameterized PostgreSQL lease acquire semantics", async () => {
    const pool = new FakePostgresPool((sql, values) => {
      if (sql.includes("INSERT INTO collaboration_maintenance_leases")) {
        expect(values?.[1]).toBe("node-a");
        return {
          rows: [
            {
              project_id: String(PROJECT_ID),
              holder_node_id: "node-a",
              purpose: "compaction",
              acquired_at_ms: NOW,
              expires_at_ms: NOW + 1_000,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const leaseStore = createPostgresCollaborationMaintenanceLeaseStore(
      pool as import("@/server/collaboration").PostgresPool
    );
    const acquired = await leaseStore.acquire({
      projectId: PROJECT_ID,
      holderNodeId: "node-a",
      purpose: "compaction",
      nowUnixMs: NOW,
      ttlMs: 1_000,
    });
    expect(acquired.ok).toBe(true);
  });
});
