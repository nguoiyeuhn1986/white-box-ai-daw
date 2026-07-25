/**
 * Phase 10.4 — Durable operation integrity receipts and key rotation gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase104OperationIntegrity.test.ts
 */

import { describe, expect, it } from "vitest";
import {
  buildCollaborationBootstrapSnapshot,
  asCollaborationProjectId,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  PROJECT_ID,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import { commandBridgeFixture } from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  OPERATION_INTEGRITY_GENESIS_DIGEST,
  OPERATION_INTEGRITY_PURPOSE,
  OPERATION_INTEGRITY_SERVER_SIGNATURE_DISCLAIMER,
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  buildOperationIntegritySignedPayload,
  createAuthoritativeCollaborationSequencer,
  createDurableCollaborationProject,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationDurableRepository,
  createOperationIntegrityService,
  createTestOperationIntegrityService,
  durableOperationFrom,
  exportOperationIntegrityPublicKeyJwk,
  generateOperationIntegrityKeyPair,
  type DurableOperationIntegrityReceipt,
} from "@/server/collaboration";

const NOW = 1_820_000_100_000;
const OTHER_PROJECT = asCollaborationProjectId("phase104-other-project");
const ACCOUNT = asCollaborationAccountId("phase104-owner");

function audit(index: number) {
  return asCollaborationAuditEventId(`phase104-audit-${index}`);
}

function durableOperation(
  serverSequence: number,
  disposition: "applied" | "noop" | "superseded" = "applied"
) {
  return durableOperationFrom(
    PROJECT_ID,
    serverSequence,
    operation({ sequence: serverSequence }),
    {
      disposition,
      resultingRevision: serverSequence,
      resultingFingerprint: `fp-${serverSequence}`,
      committedAtUnixMs: NOW + serverSequence,
    }
  );
}

async function integrityRepositoryFixture() {
  const integrity = await createTestOperationIntegrityService(
    "phase104-key",
    NOW
  );
  const repositoryHarness = createInMemoryCollaborationDurableRepository({
    integrity,
  });
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: {
      accountId: ACCOUNT,
      actorId: ACTOR_A,
      authSessionId: "phase104-auth" as never,
      displayName: "Phase 104",
      authenticatedAtUnixMs: NOW - 1_000,
      expiresAtUnixMs: NOW + 60_000,
    },
    projectId: PROJECT_ID,
    name: "Phase 104 Integrity",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: NOW,
    auditEventId: audit(1),
  });
  if (!created.ok) throw new Error(created.error.message);
  return { integrity, repositoryHarness, project: created.value };
}

async function commitOperation(
  repository: ReturnType<typeof createInMemoryCollaborationDurableRepository>["repository"],
  serverSequence: number,
  disposition: "applied" | "noop" | "superseded" = "applied"
) {
  const project = await repository.getProject(PROJECT_ID);
  if (!project) throw new Error("Project is required for commitOperation");
  const durable = durableOperation(serverSequence, disposition);
  return repository.commitOperation({
    expectedProjectVersion: project.version,
    expectedLastServerSequence: project.lastServerSequence,
    operation: durable,
    nextProject: {
      ...project,
      headRevision: serverSequence,
      headFingerprint: `fp-${serverSequence}`,
      lastServerSequence: serverSequence,
      updatedAtUnixMs: NOW + serverSequence,
      version: project.version + 1,
    },
    auditEvent: {
      id: audit(serverSequence + 10),
      projectId: PROJECT_ID,
      actorAccountId: ACCOUNT,
      action: "operation.committed",
      occurredAtUnixMs: NOW + serverSequence,
      metadata: { disposition },
    },
  });
}

describe("Phase 10.4 operation integrity receipts", () => {
  it("1. Documents receipts as server-integrity signatures, not end-user signatures", () => {
    expect(OPERATION_INTEGRITY_SERVER_SIGNATURE_DISCLAIMER).toContain(
      "server-integrity"
    );
    expect(OPERATION_INTEGRITY_SERVER_SIGNATURE_DISCLAIMER).toContain(
      "not end-user"
    );
  });

  it("2. Signs canonical payload fields with Ed25519", async () => {
    const integrity = await createTestOperationIntegrityService();
    const durable = durableOperation(1);
    const receipt = await integrity.signCommitReceipt({
      operation: durable,
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    const payload = buildOperationIntegritySignedPayload({
      operation: durable,
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    expect(payload).toMatchObject({
      purpose: OPERATION_INTEGRITY_PURPOSE,
      projectId: String(PROJECT_ID),
      serverSequence: 1,
      operationId: String(durable.operation.id),
      operationFingerprint: durable.operation.contentFingerprint,
      resultingRevision: 1,
      resultingFingerprint: "fp-1",
      committedAtUnixMs: NOW + 1,
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    expect(receipt.purpose).toBe(OPERATION_INTEGRITY_PURPOSE);
    expect(await integrity.verifyReceipt(receipt)).toEqual({ ok: true });
  });

  it.each(["applied", "noop", "superseded"] as const)(
    "3. Creates integrity receipts for %s durable operations",
    async (disposition) => {
      const { repositoryHarness } = await integrityRepositoryFixture();
      const result = await commitOperation(
        repositoryHarness.repository,
        1,
        disposition
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.integrityReceipt.disposition).toBe(disposition);
      expect(result.value.integrityReceipt.purpose).toBe(
        OPERATION_INTEGRITY_PURPOSE
      );
    }
  );

  it("4. Chains receipts per project through previous receipt digests", async () => {
    const { integrity, repositoryHarness } = await integrityRepositoryFixture();
    const firstCommit = await commitOperation(repositoryHarness.repository, 1);
    const secondCommit = await commitOperation(repositoryHarness.repository, 2);
    expect(firstCommit.ok && secondCommit.ok).toBe(true);
    if (!firstCommit.ok || !secondCommit.ok) return;
    expect(secondCommit.value.integrityReceipt.previousReceiptDigest).toBe(
      firstCommit.value.integrityReceipt.payloadDigest
    );
    const chain = await repositoryHarness.repository.listIntegrityReceipts(
      PROJECT_ID
    );
    expect(
      await integrity.verifyChain({ projectId: PROJECT_ID, receipts: chain })
    ).toEqual({ ok: true });
  });

  it("5. Exact retry does not create a new receipt", async () => {
    const { repositoryHarness } = await integrityRepositoryFixture();
    const durable = durableOperation(1);
    const commitInput = {
      expectedProjectVersion: 1,
      expectedLastServerSequence: 0,
      operation: durable,
      nextProject: {
        id: PROJECT_ID,
        name: "Phase 104 Integrity",
        ownerAccountId: ACCOUNT,
        status: "active" as const,
        headRevision: 1,
        headFingerprint: "fp-1",
        lastServerSequence: 1,
        checkpointServerSequence: 0,
        createdAtUnixMs: NOW,
        updatedAtUnixMs: NOW + 1,
        version: 2,
      },
      auditEvent: {
        id: audit(20),
        projectId: PROJECT_ID,
        actorAccountId: ACCOUNT,
        action: "operation.committed" as const,
        occurredAtUnixMs: NOW + 1,
        metadata: {},
      },
    };
    const first = await repositoryHarness.repository.commitOperation(commitInput);
    const retry = await repositoryHarness.repository.commitOperation(commitInput);
    expect(first.ok && retry.ok).toBe(true);
    if (!first.ok || !retry.ok) return;
    expect(retry.value.integrityReceipt).toEqual(first.value.integrityReceipt);
    expect(repositoryHarness.snapshot().integrityReceipts).toHaveLength(1);
  });

  it("6. Detects tampered receipt signatures", async () => {
    const integrity = await createTestOperationIntegrityService();
    const receipt = await integrity.signCommitReceipt({
      operation: durableOperation(1),
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    const tamperedBytes = Buffer.from(receipt.signature, "base64url");
    tamperedBytes[0] ^= 0x01;
    const tampered: DurableOperationIntegrityReceipt = {
      ...receipt,
      signature: tamperedBytes.toString("base64url"),
    };
    const verified = await integrity.verifyReceipt(tampered);
    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("INTEGRITY_SIGNATURE_INVALID");
  });

  it("7. Detects reordered receipt chains", async () => {
    const integrity = await createTestOperationIntegrityService();
    const first = await integrity.signCommitReceipt({
      operation: durableOperation(1),
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    const second = await integrity.signCommitReceipt({
      operation: durableOperation(2),
      previousReceiptDigest: first.payloadDigest,
    });
    const verified = await integrity.verifyChain({
      projectId: PROJECT_ID,
      receipts: [second, first],
    });
    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("INTEGRITY_SEQUENCE_REORDERED");
  });

  it("8. Detects missing receipts in a chain", async () => {
    const integrity = await createTestOperationIntegrityService();
    const first = await integrity.signCommitReceipt({
      operation: durableOperation(1),
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    const third = await integrity.signCommitReceipt({
      operation: durableOperation(3),
      previousReceiptDigest: first.payloadDigest,
    });
    const verified = await integrity.verifyChain({
      projectId: PROJECT_ID,
      receipts: [first, third],
    });
    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("INTEGRITY_RECEIPT_MISSING");
  });

  it("9. Detects cross-project receipt substitution", async () => {
    const integrity = await createTestOperationIntegrityService();
    const receipt = await integrity.signCommitReceipt({
      operation: durableOperation(1),
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    const verified = await integrity.verifyChain({
      projectId: OTHER_PROJECT,
      receipts: [receipt],
    });
    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("INTEGRITY_CROSS_PROJECT");
  });

  it("10. Detects broken predecessor digests", async () => {
    const integrity = await createTestOperationIntegrityService();
    const receipt = await integrity.signCommitReceipt({
      operation: durableOperation(1),
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    const broken: DurableOperationIntegrityReceipt = {
      ...receipt,
      previousReceiptDigest: "broken-predecessor",
    };
    const verified = await integrity.verifyChain({
      projectId: PROJECT_ID,
      receipts: [broken],
    });
    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("INTEGRITY_BROKEN_PREDECESSOR");
  });

  it("11. Detects unknown signing keys", async () => {
    const integrity = await createTestOperationIntegrityService();
    const receipt = await integrity.signCommitReceipt({
      operation: durableOperation(1),
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    const unknownKeyReceipt: DurableOperationIntegrityReceipt = {
      ...receipt,
      signingKeyId: "missing-key",
    };
    const verified = await integrity.verifyReceipt(unknownKeyReceipt);
    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("INTEGRITY_UNKNOWN_KEY");
  });

  it("12. Detects revoked signing keys", async () => {
    const integrity = await createTestOperationIntegrityService(
      "revocable-key",
      NOW
    );
    const receipt = await integrity.signCommitReceipt({
      operation: durableOperation(1),
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    await integrity.keyRing.revokeKey({ kid: "revocable-key", nowUnixMs: NOW });
    const verified = await integrity.verifyReceipt(receipt);
    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("INTEGRITY_REVOKED_KEY");
  });

  it("13. Verifies historical receipts after key rotation", async () => {
    const firstPair = await generateOperationIntegrityKeyPair();
    const integrity = await createOperationIntegrityService({
      keys: [
        {
          kid: "integrity-key-1",
          state: "active",
          privateKey: firstPair.privateKey,
          publicKey: firstPair.publicKey,
          createdAtUnixMs: NOW,
        },
      ],
    });
    const historical = await integrity.signCommitReceipt({
      operation: durableOperation(1),
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    const secondPair = await generateOperationIntegrityKeyPair();
    await integrity.keyRing.rotateKey({
      kid: "integrity-key-2",
      privateKey: secondPair.privateKey,
      publicKey: secondPair.publicKey,
      nowUnixMs: NOW + 1,
    });
    const rotated = await integrity.signCommitReceipt({
      operation: durableOperation(2),
      previousReceiptDigest: historical.payloadDigest,
    });
    expect(rotated.signingKeyId).toBe("integrity-key-2");
    expect(await integrity.verifyReceipt(historical)).toEqual({ ok: true });
    expect(
      await integrity.verifyChain({
        projectId: PROJECT_ID,
        receipts: [historical, rotated],
      })
    ).toEqual({ ok: true });
  });

  it("14. Never persists or exposes private signing keys", async () => {
    const integrity = await createTestOperationIntegrityService();
    const records = await integrity.listPublicKeyRecords();
    const serialized = JSON.stringify(records);
    expect(serialized).not.toMatch(/"d":/);
    for (const record of records) {
      expect(record.publicKeyJwk.d).toBeUndefined();
      await exportOperationIntegrityPublicKeyJwk(
        integrity.keyRing.getPublicKey(record.signingKeyId)!
      );
    }
    const snapshot = createInMemoryCollaborationDurableRepository({
      integrity,
    }).snapshot();
    expect(JSON.stringify(snapshot)).not.toMatch(/"d":/);
  });

  it("15. Sequencer exact retry preserves durable receipt count", async () => {
    const integrity = await createTestOperationIntegrityService(
      "phase104-sequencer-key",
      NOW
    );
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
      authSessionId: "phase104-seq-auth" as never,
      displayName: "Phase 104",
      authenticatedAtUnixMs: NOW - 1_000,
      expiresAtUnixMs: NOW + 60_000,
    };
    const created = await createDurableCollaborationProject({
      repository: repositoryHarness.repository,
      principal: owner,
      projectId: PROJECT_ID,
      name: "Phase 104 Sequencer",
      initialFingerprint: initial.sourceFingerprint,
      nowUnixMs: NOW,
      auditEventId: audit(30),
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
    const op = operation();
    const first = await sequencer.sequence({
      principal: owner,
      operation: op,
      nowUnixMs: NOW,
      auditEventId: audit(31),
    });
    const retry = await sequencer.sequence({
      principal: owner,
      operation: op,
      nowUnixMs: NOW + 1,
      auditEventId: audit(32),
    });
    if (!first.ok) throw new Error(first.error.message);
    if (!retry.ok) throw new Error(retry.error.message);
    expect(retry.value.duplicate).toBe(true);
    const receipts = await repositoryHarness.repository.listIntegrityReceipts(
      PROJECT_ID
    );
    expect(receipts).toHaveLength(1);
  });
});
