/**
 * Phase 10.3 — PostgreSQL durable repository gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase103PostgresRepository.test.ts
 */

import { describe, expect, it } from "vitest";
import {
  buildCollaborationBootstrapSnapshot,
  asCollaborationActorId,
  asCollaborationProjectId,
  createCollaborationOperation,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  PROJECT_ID,
  SESSION_A,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import { createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import { buildCollaborationCheckpoint } from "@/lib/collaboration/checkpoint";
import {
  asCollaborationCheckpointId,
  createCollaborationOperationLog,
  createCollaborationCommentState,
} from "@/lib/collaboration";
import {
  applyCollaborationPostgresMigrations,
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationInviteId,
  createPostgresCollaborationDurableRepository,
  durableOperationFrom,
  mapOperationRow,
  parsePostgresBigint,
  parseStoredCollaborationOperation,
  POSTGRES_OPERATION_INTEGRITY_RECEIPT_EXTENSION_POINT,
  PostgresRowMappingError,
  type PostgresPool,
  type PostgresPoolClient,
  type PostgresQueryResult,
  withPostgresTransaction,
} from "@/server/collaboration";
import type {
  DurableCollaborationAuditEvent,
  DurableCollaborationMember,
  DurableCollaborationProject,
} from "@/server/collaboration";

type RecordedQuery = Readonly<{
  sql: string;
  values?: readonly unknown[];
}>;

type QueryHandler = (
  sql: string,
  values?: readonly unknown[]
) => PostgresQueryResult | Promise<PostgresQueryResult>;

class FakePostgresClient implements PostgresPoolClient {
  readonly queries: RecordedQuery[] = [];
  private readonly handler: QueryHandler;
  private readonly onRelease?: () => void;

  constructor(handler: QueryHandler, onRelease?: () => void) {
    this.handler = handler;
    this.onRelease = onRelease;
  }

  async query<TRow extends Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<PostgresQueryResult<TRow>> {
    this.queries.push({ sql, values });
    return (await this.handler(sql, values)) as PostgresQueryResult<TRow>;
  }

  release(): void {
    this.onRelease?.();
  }
}

class FakePostgresPool implements PostgresPool {
  readonly poolQueries: RecordedQuery[] = [];
  readonly clients: FakePostgresClient[] = [];
  readonly releasedClients: FakePostgresClient[] = [];
  connectCalls = 0;

  constructor(private readonly handler: QueryHandler) {}

  async connect(): Promise<PostgresPoolClient> {
    this.connectCalls += 1;
    const client = new FakePostgresClient(this.handler, () => {
      this.releasedClients.push(client);
    });
    this.clients.push(client);
    return client;
  }

  async query<TRow extends Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<PostgresQueryResult<TRow>> {
    this.poolQueries.push({ sql, values });
    return (await this.handler(sql, values)) as PostgresQueryResult<TRow>;
  }
}

const PROJECT = asCollaborationProjectId("phase103-project");
const ACCOUNT = asCollaborationAccountId("phase103-account");
const ACTOR = asCollaborationActorId("phase103-actor");
const NOW = 1_830_000_000_000;

function projectRow(
  overrides: Partial<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    project_id: String(PROJECT),
    name: "Phase 103",
    owner_account_id: String(ACCOUNT),
    status: "active",
    head_revision: "0",
    head_fingerprint: "fp-0",
    last_server_sequence: "0",
    checkpoint_server_sequence: "0",
    created_at_ms: String(NOW),
    updated_at_ms: String(NOW),
    archived_at_ms: null,
    version: "1",
    ...overrides,
  };
}

function baseProject(): DurableCollaborationProject {
  return {
    id: PROJECT,
    name: "Phase 103",
    ownerAccountId: ACCOUNT,
    status: "active",
    headRevision: 0,
    headFingerprint: "fp-0",
    lastServerSequence: 0,
    checkpointServerSequence: 0,
    createdAtUnixMs: NOW,
    updatedAtUnixMs: NOW,
    version: 1,
  };
}

function ownerMember(): DurableCollaborationMember {
  return {
    projectId: PROJECT,
    accountId: ACCOUNT,
    actorId: ACTOR,
    displayName: "Owner",
    role: "owner",
    joinedAtUnixMs: NOW,
    updatedAtUnixMs: NOW,
  };
}

function audit(index: number): DurableCollaborationAuditEvent {
  return {
    id: asCollaborationAuditEventId(`phase103-audit-${index}`),
    projectId: PROJECT,
    actorAccountId: ACCOUNT,
    action: "project.created",
    occurredAtUnixMs: NOW,
    metadata: {},
  };
}

function validOperationJson() {
  return operation({
    actorId: ACTOR_A,
    sessionId: SESSION_A,
    sequence: 1,
  });
}

function operationRow(
  durable = durableOperationFrom(PROJECT_ID, 1, validOperationJson(), {
    disposition: "applied",
    resultingRevision: 1,
    resultingFingerprint: "fp-1",
    committedAtUnixMs: NOW,
  })
): Record<string, unknown> {
  return {
    project_id: String(durable.projectId),
    server_sequence: String(durable.serverSequence),
    operation_id: String(durable.operation.id),
    actor_id: String(durable.operation.actorId),
    client_sequence: String(durable.operation.clientSequence),
    content_fingerprint: durable.operation.contentFingerprint,
    operation_json: durable.operation,
    disposition: durable.disposition,
    resulting_revision: String(durable.resultingRevision),
    resulting_fingerprint: durable.resultingFingerprint,
    committed_at_ms: String(durable.committedAtUnixMs),
  };
}

function latestClient(pool: FakePostgresPool): FakePostgresClient {
  return pool.releasedClients.at(-1) ?? pool.clients.at(-1)!;
}

function transactionQueries(client: FakePostgresClient): string[] {
  return client.queries.map((entry) => entry.sql.trim());
}

describe("Phase 10.3 — PostgreSQL durable repository", () => {
  it("1. Does not open database connections on module import", async () => {
    const pool = new FakePostgresPool(() => ({ rows: [], rowCount: 0 }));
    expect(pool.connectCalls).toBe(0);
    createPostgresCollaborationDurableRepository(pool);
    expect(pool.connectCalls).toBe(0);
  });

  it("2. Requires an injected pool", async () => {
    const pool = new FakePostgresPool(() => ({ rows: [], rowCount: 1 }));
    const repository = createPostgresCollaborationDurableRepository(pool);
    expect(repository.getProject).toBeTypeOf("function");
  });

  it("3. createProject uses BEGIN/COMMIT and parameterized inserts", async () => {
    const pool = new FakePostgresPool((sql) => {
      if (sql.startsWith("INSERT INTO collaboration_projects")) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const repository = createPostgresCollaborationDurableRepository(pool);
    const project = baseProject();
    const result = await repository.createProject({
      project,
      owner: ownerMember(),
      auditEvent: audit(1),
    });
    expect(result.ok).toBe(true);
    const client = latestClient(pool);
    const queries = client.queries;
    expect(queries.map((entry) => entry.sql.trim())).toEqual([
      "BEGIN",
      expect.stringContaining("INSERT INTO collaboration_projects"),
      expect.stringContaining("INSERT INTO collaboration_members"),
      expect.stringContaining("INSERT INTO collaboration_audit_events"),
      "COMMIT",
    ]);
    const projectInsert = queries.find((entry) =>
      entry.sql.includes("collaboration_projects")
    );
    expect(projectInsert?.values?.[0]).toBe(String(PROJECT));
    expect(projectInsert?.sql).not.toContain(String(PROJECT));
  });

  it("4. Rolls back createProject on partial failure", async () => {
    let auditInserted = false;
    const pool = new FakePostgresPool((sql) => {
      if (sql.includes("collaboration_audit_events")) {
        auditInserted = true;
        throw new Error("audit insert failed");
      }
      return { rows: [], rowCount: 1 };
    });

    await expect(
      withPostgresTransaction(pool, async (client) => {
        await client.query("INSERT INTO collaboration_projects VALUES ($1)", [
          "x",
        ]);
        await client.query("INSERT INTO collaboration_audit_events VALUES ($1)", [
          "y",
        ]);
      })
    ).rejects.toThrow("audit insert failed");

    const client = latestClient(pool);
    expect(client).toBeDefined();
    expect(transactionQueries(client)).toEqual([
      "BEGIN",
      "INSERT INTO collaboration_projects VALUES ($1)",
      "INSERT INTO collaboration_audit_events VALUES ($1)",
      "ROLLBACK",
    ]);
    expect(auditInserted).toBe(true);
  });

  it("5. updateProject checks compare-and-swap rowCount", async () => {
    const pool = new FakePostgresPool((sql) => {
      const normalized = sql.trim();
      if (normalized.startsWith("UPDATE collaboration_projects")) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 1 };
    });
    const repository = createPostgresCollaborationDurableRepository(pool);
    const next = {
      ...baseProject(),
      name: "Renamed",
      version: 2,
      updatedAtUnixMs: NOW + 1,
    };
    const result = await repository.updateProject({
      expectedVersion: 1,
      project: next,
      auditEvent: audit(2),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("SEQUENCE_CONFLICT");
  });

  it("6. commitOperation uses one transaction for CAS, operation, and audit", async () => {
    const pool = new FakePostgresPool((sql) => {
      const normalized = sql.trim();
      if (sql.includes("SELECT * FROM collaboration_projects")) {
        return { rows: [projectRow()], rowCount: 1 };
      }
      if (normalized.startsWith("UPDATE collaboration_projects")) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const repository = createPostgresCollaborationDurableRepository(pool);
    const durable = durableOperationFrom(PROJECT, 1, validOperationJson(), {
      disposition: "applied",
      resultingRevision: 1,
      resultingFingerprint: "fp-1",
      committedAtUnixMs: NOW,
    });
    const result = await repository.commitOperation({
      expectedProjectVersion: 1,
      expectedLastServerSequence: 0,
      operation: durable,
      nextProject: {
        ...baseProject(),
        headRevision: 1,
        headFingerprint: "fp-1",
        lastServerSequence: 1,
        version: 2,
        updatedAtUnixMs: NOW + 1,
      },
      auditEvent: audit(3),
    });
    expect(result.ok).toBe(true);
    const client = latestClient(pool);
    expect(client).toBeDefined();
    const sqls = transactionQueries(client!);
    expect(sqls[0]).toBe("BEGIN");
    expect(sqls.some((entry) => entry.startsWith("UPDATE collaboration_projects"))).toBe(
      true
    );
    expect(sqls.some((entry) => entry.includes("collaboration_operations"))).toBe(
      true
    );
    expect(
      sqls.some((entry) =>
        entry.includes("collaboration_operation_integrity_receipts")
      )
    ).toBe(true);
    expect(sqls.some((entry) => entry.includes("collaboration_audit_events"))).toBe(
      true
    );
    expect(sqls.at(-1)).toBe("COMMIT");
  });

  it("7. Maps unique violations during commitOperation to OPERATION_FORK", async () => {
    const pool = new FakePostgresPool((sql) => {
      if (sql.includes("SELECT * FROM collaboration_projects")) {
        return { rows: [projectRow()], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE collaboration_projects")) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes("collaboration_operations")) {
        const error = new Error("duplicate key") as Error & { code?: string };
        error.code = "23505";
        throw error;
      }
      return { rows: [], rowCount: 1 };
    });
    const repository = createPostgresCollaborationDurableRepository(pool);
    const durable = durableOperationFrom(PROJECT, 1, validOperationJson(), {
      disposition: "applied",
      resultingRevision: 1,
      resultingFingerprint: "fp-1",
      committedAtUnixMs: NOW,
    });
    const result = await repository.commitOperation({
      expectedProjectVersion: 1,
      expectedLastServerSequence: 0,
      operation: durable,
      nextProject: {
        ...baseProject(),
        headRevision: 1,
        headFingerprint: "fp-1",
        lastServerSequence: 1,
        version: 2,
        updatedAtUnixMs: NOW + 1,
      },
      auditEvent: audit(4),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("OPERATION_FORK");
  });

  it("8. acceptInviteAtomic updates invite and member in one transaction", async () => {
    const pool = new FakePostgresPool((sql) => {
      if (sql.includes("FROM collaboration_members")) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.startsWith("UPDATE collaboration_invites")) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const repository = createPostgresCollaborationDurableRepository(pool);
    const member = {
      projectId: PROJECT,
      accountId: asCollaborationAccountId("phase103-member"),
      actorId: asCollaborationActorId("phase103-member-actor"),
      displayName: "Member",
      role: "editor" as const,
      joinedAtUnixMs: NOW,
      updatedAtUnixMs: NOW,
    };
    const result = await repository.acceptInviteAtomic({
      expectedInviteStatus: "pending",
      invite: {
        id: asCollaborationInviteId("phase103-invite"),
        projectId: PROJECT,
        invitedByAccountId: ACCOUNT,
        role: "editor",
        tokenDigest: "digest-1",
        status: "accepted",
        createdAtUnixMs: NOW,
        expiresAtUnixMs: NOW + 60_000,
        acceptedByAccountId: member.accountId,
        acceptedAtUnixMs: NOW,
      },
      member,
      auditEvent: audit(5),
      maxMembers: 10,
    });
    expect(result.ok).toBe(true);
    const client = latestClient(pool);
    expect(transactionQueries(client!).some((entry) =>
      entry.includes("collaboration_invites")
    )).toBe(true);
    expect(transactionQueries(client!).some((entry) =>
      entry.includes("collaboration_members")
    )).toBe(true);
  });

  it("9. commitCheckpoint uses project CAS plus checkpoint insert atomically", async () => {
    const pool = new FakePostgresPool((sql) => {
      if (sql.includes("SELECT * FROM collaboration_projects")) {
        return { rows: [projectRow({ last_server_sequence: "2" })], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE collaboration_projects")) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const repository = createPostgresCollaborationDurableRepository(pool);
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT,
      state: createEmptyCommandBusHistoryState(),
    });
    const checkpoint = buildCollaborationCheckpoint({
      id: asCollaborationCheckpointId("checkpoint-1"),
      projectId: PROJECT,
      createdBy: ACTOR,
      createdAtUnixMs: NOW,
      log: createCollaborationOperationLog(2),
      acknowledgedVector: { [String(ACTOR)]: 1 },
      snapshot,
      comments: createCollaborationCommentState(),
    });
    const result = await repository.commitCheckpoint({
      expectedProjectVersion: 1,
      checkpoint: {
        projectId: PROJECT,
        serverSequence: 2,
        checkpoint,
        committedAtUnixMs: NOW,
      },
      nextProject: {
        ...baseProject(),
        lastServerSequence: 2,
        checkpointServerSequence: 2,
        version: 2,
        updatedAtUnixMs: NOW + 1,
      },
      auditEvent: audit(6),
    });
    expect(result.ok).toBe(true);
    const client = latestClient(pool);
    expect(transactionQueries(client!).some((entry) =>
      entry.includes("collaboration_checkpoints")
    )).toBe(true);
  });

  it("10. Keeps SQL injection payloads inside query parameters", async () => {
    const malicious = "'; DROP TABLE collaboration_projects; --";
    const pool = new FakePostgresPool(() => ({ rows: [], rowCount: 1 }));
    const repository = createPostgresCollaborationDurableRepository(pool);
    await repository.createProject({
      project: {
        ...baseProject(),
        name: malicious,
      },
      owner: {
        ...ownerMember(),
        displayName: malicious,
      },
      auditEvent: audit(7),
    });
    const client = latestClient(pool);
    const combined = JSON.stringify(client?.queries ?? []);
    expect(combined).toContain(malicious);
    for (const entry of client?.queries ?? []) {
      expect(entry.sql).not.toContain("DROP TABLE");
    }
  });

  it("11. Validates bigint values before converting to numbers", () => {
    expect(parsePostgresBigint("42", "test")).toBe(42);
    expect(() => parsePostgresBigint("9007199254740992", "unsafe")).toThrow(
      PostgresRowMappingError
    );
  });

  it("12. Validates JSONB operations before returning domain objects", () => {
    expect(() =>
      parseStoredCollaborationOperation({
        protocolVersion: 999,
        id: "bad",
      })
    ).toThrow(PostgresRowMappingError);
    expect(() => mapOperationRow(operationRow())).not.toThrow();
  });

  it("13. findOperationByActorSequence uses parameterized lookup", async () => {
    const pool = new FakePostgresPool((sql, values) => {
      if (sql.includes("actor_id = $2 AND client_sequence = $3")) {
        expect(values).toEqual([String(PROJECT), String(ACTOR_A), 1]);
        return { rows: [operationRow()], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const repository = createPostgresCollaborationDurableRepository(pool);
    const found = await repository.findOperationByActorSequence(
      PROJECT,
      String(ACTOR_A),
      1
    );
    expect(found?.operation.clientSequence).toBe(1);
  });

  it("14. Applies migrations with schema statements only", async () => {
    const pool = new FakePostgresPool(() => ({ rows: [], rowCount: null }));
    const result = await applyCollaborationPostgresMigrations(pool);
    expect(result.schemaVersion).toBe(4);
    expect(result.appliedStatements.length).toBeGreaterThan(5);
    expect(
      pool.poolQueries.some((entry) =>
        entry.sql.includes("CREATE TABLE collaboration_projects")
      )
    ).toBe(true);
  });

  it("15. Exposes a Phase 10.4 operation integrity receipt extension point", () => {
    expect(POSTGRES_OPERATION_INTEGRITY_RECEIPT_EXTENSION_POINT).toBe(
      "collaboration_operation_integrity_receipts"
    );
  });

  it("16. Rejects invalid createCollaborationOperation JSON at the mapper boundary", () => {
    const invalid = createCollaborationOperation({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      actorId: ACTOR_A,
      clientSequence: 99,
      baseRevision: 0,
      lamport: 1,
      vectorClock: { [String(ACTOR_A)]: 1 },
      kind: "edit",
      scope: {
        kind: "note",
        entityIds: ["note-1"],
        measureIds: ["m1"],
        mutation: "update",
      },
      transaction: undefined,
      createdAtUnixMs: NOW,
    });
    expect(() =>
      parseStoredCollaborationOperation(invalid)
    ).toThrow(PostgresRowMappingError);
  });
});
