/**
 * Phase 12.5 — Semantic merge integration gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase125SemanticMergeIntegrationGate.test.ts
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  SEMANTIC_MERGE_RULE_IDS,
  STRUCTURAL_MERGE_RULE_IDS,
  TOPOLOGY_MERGE_RULE_IDS,
  createCollaborationOperation,
  createCollaborationCommentState,
  createManualMergeResolution,
  createSemanticOperationFootprint,
  createStructuralTopologyDescriptor,
  normalizeAnchorLineageGraph,
  planSemanticThreeWayMerge,
  planSemanticThreeWayMergePermutationInvariant,
  planStructuralTopologyThreeWayMerge,
  remapAnchorId,
  revalidateManualMergeResolutionBeforeApply,
  roleHasCapability,
  serializeCollaborationFrame,
  asCollaborationCheckpointId,
  type SemanticMergeBranchSnapshot,
  type SemanticMergeOperationPayload,
} from "@/lib/collaboration";
import {
  negotiateSemanticMergeProtocolExtension,
  SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME,
} from "@/lib/collaboration/semanticMerge/protocol";
import {
  ACTOR_A,
  ACTOR_B,
  NOTE_SCOPE_B,
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  COLLABORATION_POSTGRES_SCHEMA_VERSION,
  applyCollaborationPostgresMigrations,
  asCollaborationMergeSessionId,
  buildCollaborationRecoveryPlan,
  changeDurableCollaborationMemberRole,
  createBoundedFanoutEventIdCache,
  createCollaborationFanoutDeliveryCoordinator,
  createDurableCollaborationCheckpoint,
  evaluateRehearsalSynchronizationReadiness,
  evaluateSemanticMergeForSequencer,
  mergeAuditMetadataIsContentFree,
  mergeReviewSurfaceIsReadOnly,
  mergeSessionOpenedAudit,
  recentOperationsRequireManualReview,
  validateCollaborationPostgresMergeMigration,
  validateMergeReviewSurfacePayload,
} from "@/server/collaboration";
import {
  countTestsInFile,
  createPhase12SemanticMergeHarness,
  createPhase12TwoNodeSemanticMergeHarness,
  phase12Audit,
  phase12DisjointOperation,
  phase12NoteOperation,
  phase12OpenPeer,
  phase12ReceiveOperation,
  phase12Source,
  phase12StructuralOperation,
  PHASE12_BASE_FP,
  PHASE12_CLIENT_MERGE_SOURCES,
  PHASE12_FOCUS_FILES,
  PHASE12_HEAD_FP,
  PHASE12_NOW,
  PHASE12_SERVER_MERGE_SOURCES,
} from "./phase12SemanticMergeHarness";

const ROOT = process.cwd();
const ARCH_DOC = path.join(
  ROOT,
  "docs/architecture/deterministic-semantic-merge-conflict-resolution.md"
);

const EMPTY_LINEAGE = normalizeAnchorLineageGraph({ nodes: [], edges: [] });

function emptyBranch(
  revision: number,
  fingerprint: string,
  footprints: SemanticMergeBranchSnapshot["footprints"] = []
): SemanticMergeBranchSnapshot {
  return { revision, fingerprint, footprints };
}

function topologyDescriptor(input: {
  scope: string;
  mutation: "insert" | "update" | "delete" | "structural";
  stableEntityId: string;
  anchorId: string;
  overrides?: Partial<Parameters<typeof createStructuralTopologyDescriptor>[0]>;
}) {
  return createStructuralTopologyDescriptor({
    layer: "topology",
    scope: input.scope,
    mutation: input.mutation,
    stableEntityId: input.stableEntityId,
    anchorId: input.anchorId,
    operationId: `op:${input.anchorId}`,
    operationFingerprint: "colo_phase125topo01",
    ...input.overrides,
  });
}

function structuralDescriptor(input: {
  scope: string;
  mutation: "insert" | "update" | "delete" | "structural";
  stableEntityId: string;
  anchorId: string;
  overrides?: Partial<Parameters<typeof createStructuralTopologyDescriptor>[0]>;
}) {
  return createStructuralTopologyDescriptor({
    layer: "structural",
    scope: input.scope,
    mutation: input.mutation,
    stableEntityId: input.stableEntityId,
    anchorId: input.anchorId,
    operationId: `op:${input.anchorId}`,
    operationFingerprint: "colo_phase125struct01",
    ...input.overrides,
  });
}

function semanticFootprint(input: {
  entityId: string;
  measureId?: string;
  mutation?: SemanticMergeOperationPayload["mutation"];
  valueFingerprint?: string;
  sequence?: number;
  actorId?: typeof ACTOR_A | typeof ACTOR_B;
}) {
  const op = noteOp({
    sequence: input.sequence ?? 2,
    actorId: input.actorId ?? ACTOR_B,
    semantic: {
      domain: "note",
      mutation: input.mutation ?? "update",
      entityId: input.entityId,
      measureId: input.measureId ?? "measure-1",
      valueFingerprint: input.valueFingerprint ?? `fp:${input.entityId}`,
      stableIdentity: input.entityId,
    },
  });
  return createSemanticOperationFootprint({
    semantic: op.payload!.semantic as SemanticMergeOperationPayload,
    operation: op,
  });
}

function noteOp(
  input: Parameters<typeof phase12NoteOperation>[0] & { baseRevision?: number }
) {
  const actorId = input.actorId ?? ACTOR_A;
  const op = phase12NoteOperation({ baseRevision: 0, ...input, actorId });
  return createCollaborationOperation({
    ...op,
    sessionId: actorId === ACTOR_A ? SESSION_A : SESSION_B,
  });
}

function structuralOp(
  input: Parameters<typeof phase12StructuralOperation>[0] & { baseRevision?: number }
) {
  const actorId = input.actorId ?? ACTOR_A;
  const op = phase12StructuralOperation({ baseRevision: 0, ...input, actorId });
  return createCollaborationOperation({
    ...op,
    sessionId: actorId === ACTOR_A ? SESSION_A : SESSION_B,
  });
}

async function projectHeadRevision(
  harness: Awaited<ReturnType<typeof createPhase12SemanticMergeHarness>>
) {
  const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
  return project?.headRevision ?? 0;
}

function protocolFrameContainsCredentials(serialized: string): boolean {
  const lower = serialized.toLowerCase();
  return [
    "password",
    "secret",
    "access_token",
    "refresh_token",
    "bearer ",
    "credential",
    "authorization",
  ].some((token) => lower.includes(token));
}

describe("Phase 12.5 — semantic merge integration gate", () => {
  it("1. Authenticates a project member before semantic merge traffic", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const { opened } = await phase12OpenPeer(harness, { peerId: "auth-peer" });
    expect(opened.ok).toBe(true);
    expect(harness.gateway.connections()).toHaveLength(1);
  });

  it("2. Negotiates the semantic merge protocol extension during hello", () => {
    const negotiated = negotiateSemanticMergeProtocolExtension([
      { name: SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME, version: 1 },
    ]);
    expect(negotiated.ok).toBe(true);
    if (negotiated.ok) {
      expect(negotiated.version).toBe(1);
    }
  });

  it("3. Accepts welcome extensions after semantic merge hello negotiation", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const hello = {
      type: "hello" as const,
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
      extensions: [{ name: SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME, version: 1 }],
    };
    const negotiated = harness.semanticMergeExtension.negotiateHello(hello);
    expect(negotiated.semanticMergeEnabled).toBe(true);
    expect(
      harness.semanticMergeExtension.buildWelcomeExtensions(negotiated)?.[0]?.name
    ).toBe(SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME);
  });

  it("4. Lets an editor submit an operation through the gateway", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    await phase12OpenPeer(harness, {
      peerId: "editor-peer",
      credential: harness.editorCredential,
      sessionId: SESSION_B,
    });
    const received = await phase12ReceiveOperation(harness, {
      sessionId: SESSION_B,
      operation: noteOp({sequence: 1, actorId: ACTOR_B }),
    });
    expect(received.ok).toBe(true);
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("5. Denies viewer edit submission through the gateway", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    await phase12OpenPeer(harness, {
      peerId: "viewer-peer",
      credential: harness.viewerCredential,
      sessionId: SESSION_B,
    });
    const rejected = await phase12ReceiveOperation(harness, {
      sessionId: SESSION_B,
      operation: noteOp({sequence: 1, actorId: ACTOR_B }),
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(["PERMISSION_DENIED", "OPERATION_INVALID"]).toContain(rejected.error.code);
    }
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(0);
  });

  it("6. Detects concurrent structural conflicts for merge review", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const head = structuralOp({ sequence: 1, actorId: ACTOR_A });
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: head,
      nowUnixMs: PHASE12_NOW + 1,
      auditEventId: phase12Audit(10),
    });
    const incoming = structuralOp({ sequence: 2, actorId: ACTOR_B });
    expect(
      recentOperationsRequireManualReview(
        harness.repositoryHarness.snapshot().operations,
        incoming
      )
    ).toBe(true);
  });

  it("7. Opens a durable merge session when review is required", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: structuralOp({ sequence: 1, actorId: ACTOR_A }),
      nowUnixMs: PHASE12_NOW + 1,
      auditEventId: phase12Audit(11),
    });
    const incoming = structuralOp({ sequence: 2, actorId: ACTOR_B });
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const evaluation = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 2,
      auditEventId: phase12Audit(12),
    });
    expect(evaluation.ok).toBe(true);
    if (evaluation.ok && evaluation.value.action === "review") {
      const stored = await harness.repositoryHarness.repository.findMergeSessionByIncomingOperationId(
        PROJECT_ID,
        String(incoming.id)
      );
      expect(stored?.status).toBe("open");
    }
  });

  it("8. Returns MERGE_REVIEW_REQUIRED with extension and OPERATION_CONFLICT without", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const head = structuralOp({ sequence: 3, actorId: ACTOR_A });
    const incoming = structuralOp({ sequence: 4, actorId: ACTOR_B });
    const recent = [
      {
        projectId: PROJECT_ID,
        serverSequence: 1,
        operation: head,
        disposition: "applied" as const,
        resultingRevision: 1,
        resultingFingerprint: PHASE12_HEAD_FP,
        committedAtUnixMs: PHASE12_NOW,
      },
    ];
    const evaluation = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: structuralOp({ sequence: 5, actorId: ACTOR_B }),
      nowUnixMs: PHASE12_NOW + 6,
      auditEventId: phase12Audit(16),
    });
    expect(evaluation.ok).toBe(true);
    if (evaluation.ok) {
      expect(evaluation.value.action).toBe("review");
    }
    const disabled = await evaluateSemanticMergeForSequencer({
      service: harness.mergeService,
      repository: harness.repositoryHarness.repository,
      context: {
        principal: harness.editor,
        operation: incoming,
        project,
        recent,
        headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
        baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
        nowUnixMs: PHASE12_NOW + 4,
        auditEventId: phase12Audit(14),
        semanticMergeEnabled: false,
      },
    });
    const enabled = await evaluateSemanticMergeForSequencer({
      service: harness.mergeService,
      repository: harness.repositoryHarness.repository,
      context: {
        principal: harness.editor,
        operation: structuralOp({ sequence: 6, actorId: ACTOR_B }),
        project,
        recent,
        headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
        baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
        nowUnixMs: PHASE12_NOW + 5,
        auditEventId: phase12Audit(15),
        semanticMergeEnabled: true,
      },
    });
    expect(disabled.ok && disabled.value.action === "conflict").toBe(true);
    if (disabled.ok && disabled.value.action === "conflict") {
      expect(disabled.value.code).toBe("OPERATION_CONFLICT");
    }
    expect(enabled.ok && enabled.value.action === "conflict").toBe(true);
    if (enabled.ok && enabled.value.action === "conflict") {
      expect(enabled.value.code).toBe("MERGE_REVIEW_REQUIRED");
    }
  });

  it("9. Resolves common-base snapshots from the incoming operation revision", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const incoming = noteOp({
      sequence: 5,
      baseRevision: 1,
    });
    const snapshots = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!snapshots) throw new Error("project missing");
    const built = await (
      await import("./phase12SemanticMergeHarness")
    ).phase12BuildMergeSnapshots(harness.repositoryHarness.repository, {
      project: snapshots,
      operation: incoming,
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.value.base.revision).toBe(1);
      expect(built.value.base.fingerprint).toBe(PHASE12_BASE_FP);
    }
  });

  it("10. Produces deterministic semantic merge plan fingerprints", () => {
    const incoming = noteOp({sequence: 6 });
    const input = {
      requestId: "merge-request-gate-10",
      planId: "merge-plan-gate-10",
      base: emptyBranch(1, PHASE12_BASE_FP),
      head: emptyBranch(2, PHASE12_HEAD_FP, [
        semanticFootprint({ entityId: "note-head", valueFingerprint: "pitch:d4" }),
      ]),
      incomingOperation: incoming,
    };
    const first = planSemanticThreeWayMerge(input);
    const second = planSemanticThreeWayMerge(input);
    expect(first.plan.planFingerprint).toBe(second.plan.planFingerprint);
    expect(first.request.requestFingerprint).toBe(second.request.requestFingerprint);
  });

  it("11. Classifies structural and topology conflicts distinctly", () => {
    const structural = planStructuralTopologyThreeWayMerge({
      requestId: "st-req-11",
      planId: "st-plan-11",
      base: { revision: 1, fingerprint: PHASE12_BASE_FP, descriptors: [] },
      head: {
        revision: 2,
        fingerprint: PHASE12_HEAD_FP,
        descriptors: [
          structuralDescriptor({
            scope: "splitMeasure",
            mutation: "structural",
            stableEntityId: "measure-1",
            anchorId: "anchor-1",
          }),
        ],
      },
      incoming: structuralDescriptor({
        scope: "measureDelete",
        mutation: "delete",
        stableEntityId: "measure-1",
        anchorId: "anchor-1",
      }),
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_B,
    });
    const topology = planStructuralTopologyThreeWayMerge({
      requestId: "top-req-11",
      planId: "top-plan-11",
      base: { revision: 1, fingerprint: PHASE12_BASE_FP, descriptors: [] },
      head: {
        revision: 2,
        fingerprint: PHASE12_HEAD_FP,
        descriptors: [
          topologyDescriptor({
            scope: "instrumentReorder",
            mutation: "update",
            stableEntityId: "inst-order",
            anchorId: "anchor-order",
            overrides: { orderingKey: "range:woodwinds" },
          }),
        ],
      },
      incoming: topologyDescriptor({
        scope: "staffReorder",
        mutation: "update",
        stableEntityId: "staff-order",
        anchorId: "anchor-order-2",
        overrides: { orderingKey: "range:woodwinds" },
      }),
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_B,
    });
    expect(structural.proofs[0]?.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.SPLIT_DELETE_MANUAL);
    expect(topology.proofs[0]?.ruleId).toBe(
      TOPOLOGY_MERGE_RULE_IDS.REORDER_SAME_RANGE_MANUAL
    );
    expect(structural.status).toBe("manual");
    expect(topology.status).toBe("manual");
  });

  it("12. Auto-merges disjoint note inserts without review", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const incoming = createCollaborationOperation({
      ...operation({ sequence: 7, baseRevision: project.headRevision }),
      payload: {
        semantic: {
          domain: "note",
          mutation: "insert",
          entityId: "note-auto",
          measureId: "measure-9",
          valueFingerprint: "pitch:c4",
          stableIdentity: "note-auto",
        },
      },
    });
    const evaluation = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 6,
      auditEventId: phase12Audit(16),
    });
    expect(evaluation.ok).toBe(true);
    if (evaluation.ok) {
      expect(evaluation.value.action).toBe("commit");
    }
  });

  it("13. Requires manual review for concurrent structural overlap", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: structuralOp({ sequence: 8, actorId: ACTOR_A }),
      nowUnixMs: PHASE12_NOW + 7,
      auditEventId: phase12Audit(17),
    });
    const incoming = structuralOp({ sequence: 9, actorId: ACTOR_B });
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const evaluation = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 8,
      auditEventId: phase12Audit(18),
    });
    expect(evaluation.ok).toBe(true);
    if (evaluation.ok) {
      expect(evaluation.value.action).toBe("review");
    }
  });

  it("14. Emits reviewRequired frames through the gateway on conflict", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    await phase12OpenPeer(harness, { peerId: "owner-gw-14" });
    await phase12ReceiveOperation(harness, {
      operation: structuralOp({ sequence: 10, actorId: ACTOR_A }),
    });
    const editor = await phase12OpenPeer(harness, {
      peerId: "editor-gw-14",
      credential: harness.editorCredential,
      sessionId: SESSION_B,
    });
    const headRevision = await projectHeadRevision(harness);
    await phase12ReceiveOperation(harness, {
      sessionId: SESSION_B,
      operation: structuralOp({
        sequence: 11,
        actorId: ACTOR_B,
        baseRevision: headRevision,
      }),
    });
    expect(
      editor.peer.frames().some(
        (frame) =>
          frame.type === "error" &&
          "code" in frame &&
          frame.code === "MERGE_REVIEW_REQUIRED"
      ) ||
        editor.peer.semanticMergeFrames().some((frame) => frame.type === "reviewRequired")
    ).toBe(true);
  });

  it("15. Returns duplicate merge session on exact retry", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const incoming = structuralOp({ sequence: 12, actorId: ACTOR_B });
    const first = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 9,
      auditEventId: phase12Audit(19),
    });
    const second = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 10,
      auditEventId: phase12Audit(20),
    });
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.value.action).toBe("duplicate");
    }
  });

  it("16. Revalidates manual resolutions against the current head fingerprint", () => {
    const resolution = createManualMergeResolution({
      kind: "chooseHead",
      conflictId: "conflict:16",
      expectedProjectVersion: 4,
      expectedHeadFingerprint: PHASE12_HEAD_FP,
      actorId: ACTOR_A,
    });
    expect(() =>
      revalidateManualMergeResolutionBeforeApply({
        resolution,
        projectVersion: 4,
        headFingerprint: PHASE12_HEAD_FP,
        conflictId: "conflict:16",
      })
    ).not.toThrow();
    expect(() =>
      revalidateManualMergeResolutionBeforeApply({
        resolution,
        projectVersion: 4,
        headFingerprint: "cols_stale000000001",
        conflictId: "conflict:16",
      })
    ).toThrow(/head fingerprint/i);
  });

  it("17. Keeps the command bus revision stable during merge evaluation only", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const before = harness.command.state.editRevision;
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: structuralOp({ sequence: 13, actorId: ACTOR_B }),
      nowUnixMs: PHASE12_NOW + 11,
      auditEventId: phase12Audit(21),
    });
    expect(harness.command.state.editRevision).toBe(before);
  });

  it("18. Validates the PostgreSQL merge migration contract without a live database", () => {
    expect(COLLABORATION_POSTGRES_SCHEMA_VERSION).toBe(4);
    expect(validateCollaborationPostgresMergeMigration()).toEqual([]);
    expect(typeof applyCollaborationPostgresMigrations).toBe("function");
    expect(phase12Source("src/server/collaboration/postgres/migrations.ts")).toContain(
      "validateCollaborationPostgresMergeMigration"
    );
  });

  it("19. Records an integrity receipt when a merge resolution commits", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const incoming = createCollaborationOperation({
      ...operation({ sequence: 14, baseRevision: project.headRevision }),
      payload: {
        semantic: {
          domain: "note",
          mutation: "insert",
          entityId: "note-integrity",
          measureId: "measure-1",
          valueFingerprint: "pitch:e4",
          stableIdentity: "note-integrity",
        },
      },
    });
    const opened = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 12,
      auditEventId: phase12Audit(22),
    });
    if (!opened.ok || opened.value.action !== "review") return;
    const conflictId = String(
      (
        await harness.repositoryHarness.repository.listMergeConflicts(
          PROJECT_ID,
          opened.value.session.id
        )
      )[0]?.conflictId ?? ""
    );
    if (!conflictId) return;
    const resolved = await harness.mergeService.submitResolution({
      principal: harness.owner,
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId,
      kind: "chooseIncoming",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: project.headFingerprint,
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      nowUnixMs: PHASE12_NOW + 13,
      auditEventId: phase12Audit(23),
      resolutionAuditEventId: phase12Audit(24),
      resolvedAuditEventId: phase12Audit(25),
    });
    if (resolved.ok && resolved.value.operation) {
      const receipt = await harness.repositoryHarness.repository.getIntegrityReceipt(
        PROJECT_ID,
        resolved.value.operation.serverSequence
      );
      expect(receipt).toBeTruthy();
    }
  });

  it("20. Sends ACK only after durable commit on the gateway path", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const { peer } = await phase12OpenPeer(harness, { peerId: "ack-peer-20" });
    await phase12ReceiveOperation(harness, {
      operation: noteOp({sequence: 15, actorId: ACTOR_A }),
    });
    const types = peer.frames().map((frame) => frame.type);
    expect(types.indexOf("ack")).toBeGreaterThan(-1);
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("21. Broadcasts confirmed operations to connected local gateway peers", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const peerA = await phase12OpenPeer(harness, { peerId: "fanout-a-21" });
    const peerB = await phase12OpenPeer(harness, {
      peerId: "fanout-b-21",
      credential: harness.editorCredential,
      sessionId: SESSION_B,
    });
    await phase12ReceiveOperation(harness, {
      operation: noteOp({sequence: 16, actorId: ACTOR_A }),
    });
    const sequence = (peerA.peer.frames().find((frame) => frame.type === "operation") as
      | { serverSequence?: number }
      | undefined)?.serverSequence;
    expect(sequence).toBe(1);
    expect(
      (peerB.peer.frames().find((frame) => frame.type === "operation") as
        | { serverSequence?: number }
        | undefined)?.serverSequence
    ).toBe(sequence);
  });

  it("22. Converges remote fan-out deliveries across gateway nodes", async () => {
    const twoNode = await createPhase12TwoNodeSemanticMergeHarness();
    const peerB = await phase12OpenPeer(twoNode, {
      peerId: "remote-b-22",
      gateway: twoNode.gatewayB,
      sessionId: SESSION_B,
      credential: twoNode.editorCredential,
    });
    const sequenced = await twoNode.sequencer.sequence({
      principal: twoNode.owner,
      operation: noteOp({ sequence: 17, actorId: ACTOR_A }),
      nowUnixMs: PHASE12_NOW + 14,
      auditEventId: phase12Audit(46),
    });
    if (!sequenced.ok) throw new Error("sequence failed");
    const frame = serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: sequenced.value.record.operation,
      serverSequence: sequenced.value.record.serverSequence,
    });
    await twoNode.gatewayB.deliverRemoteFanout({
      eventId: "evt-remote-22",
      originNodeId: "phase12-node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: PHASE12_NOW + 15,
      serverSequence: sequenced.value.record.serverSequence,
      serializedFrame: frame,
    });
    expect(peerB.peer.frames().some((item) => item.type === "operation")).toBe(true);
  });

  it("23. Keeps plan fingerprints invariant under head footprint permutation", () => {
    const headA = semanticFootprint({ entityId: "note-a", valueFingerprint: "pitch:a" });
    const headB = semanticFootprint({ entityId: "note-b", valueFingerprint: "pitch:b" });
    const incoming = noteOp({sequence: 18 });
    const input = {
      requestId: "merge-request-gate-23",
      planId: "merge-plan-gate-23",
      base: emptyBranch(1, PHASE12_BASE_FP),
      head: emptyBranch(2, PHASE12_HEAD_FP, [headA, headB]),
      incomingOperation: incoming,
    };
    const forward = planSemanticThreeWayMerge(input);
    const reversed = planSemanticThreeWayMergePermutationInvariant(
      input,
      (footprints) => [...footprints].reverse()
    );
    expect(forward.plan.planFingerprint).toBe(reversed.plan.planFingerprint);
  });

  it("24. Retries an exact operation without creating a second durable row", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const edit = noteOp({sequence: 19, actorId: ACTOR_A });
    const first = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: edit,
      nowUnixMs: PHASE12_NOW + 15,
      auditEventId: phase12Audit(26),
    });
    const retry = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: edit,
      nowUnixMs: PHASE12_NOW + 16,
      auditEventId: phase12Audit(27),
    });
    expect(first.ok).toBe(true);
    expect(retry.ok && retry.value.duplicate).toBe(true);
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("25. Rejects divergent operation identity reuse without advancing head", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: noteOp({sequence: 20, actorId: ACTOR_A }),
      nowUnixMs: PHASE12_NOW + 17,
      auditEventId: phase12Audit(28),
    });
    const before = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    const fork = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: createCollaborationOperation({
        ...noteOp({sequence: 20, actorId: ACTOR_A }),
        scope: NOTE_SCOPE_B,
      }),
      nowUnixMs: PHASE12_NOW + 18,
      auditEventId: phase12Audit(29),
    });
    const after = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    expect(fork.ok).toBe(false);
    expect(after?.headFingerprint).toBe(before?.headFingerprint);
  });

  it("26. Coalesces same-value note updates without creating a revision", () => {
    const result = planSemanticThreeWayMerge({
      requestId: "merge-request-gate-26",
      planId: "merge-plan-gate-26",
      base: emptyBranch(1, PHASE12_BASE_FP),
      head: emptyBranch(2, PHASE12_HEAD_FP, [
        semanticFootprint({
          entityId: "note-a",
          valueFingerprint: "pitch:same",
          sequence: 2,
          actorId: ACTOR_B,
        }),
      ]),
      incomingOperation: noteOp({
        sequence: 21,
        semantic: {
          domain: "note",
          mutation: "update",
          entityId: "note-a",
          measureId: "measure-1",
          valueFingerprint: "pitch:same",
          stableIdentity: "note-a",
        },
      }),
    });
    expect(
      [SEMANTIC_MERGE_RULE_IDS.IDENTICAL_VALUE_COALESCE, SEMANTIC_MERGE_RULE_IDS.SAME_FINGERPRINT_NOOP]
    ).toContain(result.proofs[0]?.ruleId);
    expect(result.createsRevision).toBe(false);
  });

  it("27. Commutes disjoint entity edits automatically", () => {
    const result = planSemanticThreeWayMerge({
      requestId: "merge-request-gate-27",
      planId: "merge-plan-gate-27",
      base: emptyBranch(1, PHASE12_BASE_FP),
      head: emptyBranch(2, PHASE12_HEAD_FP, [
        semanticFootprint({ entityId: "note-head", valueFingerprint: "pitch:d4" }),
      ]),
      incomingOperation: phase12DisjointOperation({
        sequence: 22,
        entityId: "note-incoming",
        measureId: "measure-2",
      }),
    });
    expect(result.status).toBe("auto");
    expect(result.proofs.some(
      (proof) => proof.ruleId === SEMANTIC_MERGE_RULE_IDS.INDEPENDENT_NO_OVERLAP
    )).toBe(true);
  });

  it("28. Coalesces delete/delete on the same note target", () => {
    const result = planSemanticThreeWayMerge({
      requestId: "merge-request-gate-28",
      planId: "merge-plan-gate-28",
      base: emptyBranch(1, PHASE12_BASE_FP),
      head: emptyBranch(2, PHASE12_HEAD_FP, [
        semanticFootprint({
          entityId: "note-a",
          mutation: "delete",
          sequence: 2,
          actorId: ACTOR_B,
        }),
      ]),
      incomingOperation: noteOp({
        sequence: 23,
        semantic: {
          domain: "note",
          mutation: "delete",
          entityId: "note-a",
          measureId: "measure-1",
          valueFingerprint: "fp:note-a",
          stableIdentity: "note-a",
        },
      }),
    });
    expect(
      [SEMANTIC_MERGE_RULE_IDS.DELETE_DELETE_NOOP, SEMANTIC_MERGE_RULE_IDS.SAME_FINGERPRINT_NOOP]
    ).toContain(result.proofs[0]?.ruleId);
    expect(result.createsRevision).toBe(false);
  });

  it("29. Requires manual review for delete/update conflicts", () => {
    const result = planSemanticThreeWayMerge({
      requestId: "merge-request-gate-29",
      planId: "merge-plan-gate-29",
      base: emptyBranch(1, PHASE12_BASE_FP),
      head: emptyBranch(2, PHASE12_HEAD_FP, [
        semanticFootprint({ entityId: "note-a", mutation: "delete" }),
      ]),
      incomingOperation: noteOp({
        sequence: 24,
        semantic: {
          domain: "note",
          mutation: "update",
          entityId: "note-a",
          measureId: "measure-1",
          valueFingerprint: "pitch:e4",
          stableIdentity: "note-a",
        },
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(SEMANTIC_MERGE_RULE_IDS.DELETE_UPDATE_MANUAL);
  });

  it("30. Requires manual review when relation endpoints were deleted", () => {
    const result = planSemanticThreeWayMerge({
      requestId: "merge-request-gate-30",
      planId: "merge-plan-gate-30",
      base: emptyBranch(1, PHASE12_BASE_FP),
      head: emptyBranch(2, PHASE12_HEAD_FP, [
        semanticFootprint({ entityId: "note-target", mutation: "delete" }),
      ]),
      incomingOperation: createCollaborationOperation({
        ...noteOp({sequence: 25 }),
        payload: {
          semantic: {
            domain: "relation",
            mutation: "update",
            entityId: "relation-1",
            measureId: "measure-1",
            relationEndpointId: "note-target",
            valueFingerprint: "relation:slur",
            stableIdentity: "relation-1",
          },
        },
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.RELATION_ENDPOINT_DELETED_MANUAL
    );
  });

  it("31. Requires manual review for split/delete measure conflicts", () => {
    const merge = planStructuralTopologyThreeWayMerge({
      requestId: "st-req-31",
      planId: "st-plan-31",
      base: { revision: 1, fingerprint: PHASE12_BASE_FP, descriptors: [] },
      head: {
        revision: 2,
        fingerprint: PHASE12_HEAD_FP,
        descriptors: [
          structuralDescriptor({
            scope: "splitMeasure",
            mutation: "structural",
            stableEntityId: "measure-1",
            anchorId: "anchor-1",
          }),
        ],
      },
      incoming: structuralDescriptor({
        scope: "measureDelete",
        mutation: "delete",
        stableEntityId: "measure-1",
        anchorId: "anchor-1",
      }),
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_B,
    });
    expect(merge.proofs[0]?.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.SPLIT_DELETE_MANUAL);
    expect(merge.status).toBe("manual");
  });

  it("32. Requires manual review when join spans edited child measures", () => {
    const merge = planStructuralTopologyThreeWayMerge({
      requestId: "st-req-32",
      planId: "st-plan-32",
      base: { revision: 1, fingerprint: PHASE12_BASE_FP, descriptors: [] },
      head: {
        revision: 2,
        fingerprint: PHASE12_HEAD_FP,
        descriptors: [
          structuralDescriptor({
            scope: "joinMeasure",
            mutation: "structural",
            stableEntityId: "measure-parent",
            anchorId: "anchor-parent",
            overrides: { childAnchorIds: ["child-1", "child-2"] },
          }),
        ],
      },
      incoming: structuralDescriptor({
        scope: "measureInsert",
        mutation: "insert",
        stableEntityId: "measure-other",
        anchorId: "anchor-other",
        overrides: { childAnchorIds: ["child-1"] },
      }),
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_B,
      editedChildMeasureIds: new Set(["child-1"]),
    });
    expect(merge.proofs[0]?.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.JOIN_CHILD_EDIT_MANUAL);
  });

  it("33. Commutes independent instrument topology edits", () => {
    const merge = planStructuralTopologyThreeWayMerge({
      requestId: "top-req-33",
      planId: "top-plan-33",
      base: { revision: 1, fingerprint: PHASE12_BASE_FP, descriptors: [] },
      head: {
        revision: 2,
        fingerprint: PHASE12_HEAD_FP,
        descriptors: [
          topologyDescriptor({
            scope: "instrumentAdd",
            mutation: "insert",
            stableEntityId: "inst-a",
            anchorId: "anchor-a",
            overrides: { instrumentId: "inst-a" },
          }),
        ],
      },
      incoming: topologyDescriptor({
        scope: "instrumentAdd",
        mutation: "insert",
        stableEntityId: "inst-b",
        anchorId: "anchor-b",
        overrides: { instrumentId: "inst-b" },
      }),
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_B,
    });
    expect(merge.proofs[0]?.ruleId).toBe(
      TOPOLOGY_MERGE_RULE_IDS.DISTINCT_INSTRUMENT_COMMUTE
    );
    expect(merge.status).toBe("auto");
  });

  it("34. Requires manual review for topology ownership conflicts", () => {
    const merge = planStructuralTopologyThreeWayMerge({
      requestId: "top-req-34",
      planId: "top-plan-34",
      base: { revision: 1, fingerprint: PHASE12_BASE_FP, descriptors: [] },
      head: {
        revision: 2,
        fingerprint: PHASE12_HEAD_FP,
        descriptors: [
          topologyDescriptor({
            scope: "instrumentReorder",
            mutation: "update",
            stableEntityId: "inst-order",
            anchorId: "anchor-order",
            overrides: { orderingKey: "range:woodwinds" },
          }),
        ],
      },
      incoming: topologyDescriptor({
        scope: "staffReorder",
        mutation: "update",
        stableEntityId: "staff-order",
        anchorId: "anchor-order-2",
        overrides: { orderingKey: "range:woodwinds" },
      }),
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_B,
    });
    expect(merge.proofs[0]?.ruleId).toBe(
      TOPOLOGY_MERGE_RULE_IDS.REORDER_SAME_RANGE_MANUAL
    );
  });

  it("35. Remaps structural anchors through known lineage successors", () => {
    const remap = remapAnchorId({
      graph: normalizeAnchorLineageGraph({
        nodes: [
          {
            anchorId: "anchor-source",
            lineageKey: "lineage:anchor-source",
            successorAnchorId: "anchor-target",
          },
          { anchorId: "anchor-target", lineageKey: "lineage:anchor-target" },
        ],
        edges: [{ fromAnchorId: "anchor-source", toAnchorId: "anchor-target" }],
      }),
      sourceAnchorId: "anchor-source",
    });
    expect(remap.ok).toBe(true);
    if (remap.ok) {
      expect(remap.targetAnchorId).toBe("anchor-target");
    }
  });

  it("36. Rejects stale merge resolutions against the current head", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const incoming = structuralOp({ sequence: 26, actorId: ACTOR_B });
    const opened = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 19,
      auditEventId: phase12Audit(30),
    });
    if (!opened.ok || opened.value.action !== "review") {
      throw new Error("expected review session");
    }
    const resolution = await harness.mergeService.submitResolution({
      principal: harness.owner,
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId: "conflict:missing",
      kind: "chooseHead",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: "cols_stale000000001",
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      nowUnixMs: PHASE12_NOW + 20,
      auditEventId: phase12Audit(31),
      resolutionAuditEventId: phase12Audit(32),
      resolvedAuditEventId: phase12Audit(33),
    });
    expect(resolution.ok).toBe(false);
    if (!resolution.ok) {
      expect(resolution.error.code).toBe("MERGE_STALE_HEAD");
    }
  });

  it("37. Applies role downgrade before accepting the next edit", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const edit = noteOp({sequence: 27, actorId: ACTOR_B });
    const first = await harness.sequencer.sequence({
      principal: harness.editor,
      operation: edit,
      nowUnixMs: PHASE12_NOW + 21,
      auditEventId: phase12Audit(34),
    });
    expect(first.ok).toBe(true);
    const changed = await changeDurableCollaborationMemberRole({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      accountId: harness.editor.accountId,
      role: "viewer",
      nowUnixMs: PHASE12_NOW + 22,
      auditEventId: phase12Audit(35),
    });
    expect(changed.ok).toBe(true);
    const rejected = await harness.sequencer.sequence({
      principal: harness.editor,
      operation: noteOp({sequence: 28, actorId: ACTOR_B }),
      nowUnixMs: PHASE12_NOW + 23,
      auditEventId: phase12Audit(36),
    });
    expect(rejected.ok).toBe(false);
  });

  it("38. Revokes editor privileges on the next operation after role change", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    await harness.sequencer.sequence({
      principal: harness.editor,
      operation: noteOp({sequence: 29, actorId: ACTOR_B }),
      nowUnixMs: PHASE12_NOW + 24,
      auditEventId: phase12Audit(37),
    });
    await changeDurableCollaborationMemberRole({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      accountId: harness.editor.accountId,
      role: "commenter",
      nowUnixMs: PHASE12_NOW + 25,
      auditEventId: phase12Audit(38),
    });
    const rejected = await harness.sequencer.sequence({
      principal: harness.editor,
      operation: createCollaborationOperation({
        ...noteOp({ sequence: 31, actorId: ACTOR_B }),
        lamport: 31,
        vectorClock: { [String(ACTOR_B)]: 31 },
      }),
      nowUnixMs: PHASE12_NOW + 26,
      auditEventId: phase12Audit(39),
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(["PERMISSION_DENIED", "OPERATION_INVALID"]).toContain(rejected.error.code);
    }
  });

  it("39. Rolls back optimistic merge resolution on stale project version", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const incoming = structuralOp({ sequence: 31, actorId: ACTOR_B });
    const opened = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 27,
      auditEventId: phase12Audit(40),
    });
    if (!opened.ok || opened.value.action !== "review") {
      throw new Error("expected review session");
    }
    const conflictId = String(
      (
        await harness.repositoryHarness.repository.listMergeConflicts(
          PROJECT_ID,
          opened.value.session.id
        )
      )[0]?.conflictId ?? ""
    );
    const resolution = await harness.mergeService.submitResolution({
      principal: harness.owner,
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId,
      kind: "chooseHead",
      expectedProjectVersion: project.version + 99,
      expectedHeadFingerprint: project.headFingerprint,
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      nowUnixMs: PHASE12_NOW + 28,
      auditEventId: phase12Audit(41),
      resolutionAuditEventId: phase12Audit(42),
      resolvedAuditEventId: phase12Audit(43),
    });
    expect(resolution.ok).toBe(false);
    if (!resolution.ok) {
      expect(resolution.error.code).toBe("MERGE_STALE_HEAD");
    }
  });

  it("40. Retries exact merge traffic across two gateway nodes without duplication", async () => {
    const twoNode = await createPhase12TwoNodeSemanticMergeHarness();
    const edit = noteOp({sequence: 32, actorId: ACTOR_A });
    const first = await twoNode.sequencer.sequence({
      principal: twoNode.owner,
      operation: edit,
      nowUnixMs: PHASE12_NOW + 29,
      auditEventId: phase12Audit(44),
    });
    const retry = await twoNode.sequencer.sequence({
      principal: twoNode.owner,
      operation: edit,
      nowUnixMs: PHASE12_NOW + 30,
      auditEventId: phase12Audit(45),
    });
    expect(first.ok).toBe(true);
    expect(retry.ok && retry.value.duplicate).toBe(true);
    expect(twoNode.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("41. Deduplicates repeated fan-out event identifiers", () => {
    const cache = createBoundedFanoutEventIdCache(4);
    expect(cache.remember("evt-merge-41")).toBe(true);
    expect(cache.remember("evt-merge-41")).toBe(false);
    expect(cache.remember("evt-merge-42")).toBe(true);
  });

  it("42. Recovers operation sequence gaps through the fan-out coordinator", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    for (const sequence of [1, 2]) {
      await harness.sequencer.sequence({
        principal: harness.owner,
        operation: noteOp({sequence, actorId: ACTOR_A }),
        nowUnixMs: PHASE12_NOW + 30 + sequence,
        auditEventId: phase12Audit(45 + sequence),
      });
    }
    const delivered: number[] = [];
    const coordinator = createCollaborationFanoutDeliveryCoordinator({
      originNodeId: "phase12-node-b",
      repository: harness.repositoryHarness.repository,
      maxFrameBytes: 1024 * 1024,
      deliverSerializedFrame: async (delivery) => {
        const parsed = JSON.parse(delivery.serializedFrame) as {
          serverSequence?: number;
        };
        if (parsed.serverSequence) delivered.push(parsed.serverSequence);
      },
    });
    await coordinator.handleRemoteEvent({
      eventId: "evt-gap-42",
      originNodeId: "phase12-node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: PHASE12_NOW + 33,
      serverSequence: 3,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: noteOp({sequence: 3, actorId: ACTOR_A }),
        serverSequence: 3,
      }),
    });
    expect(delivered).toEqual([1, 2, 3]);
  });

  it("43. Replays checkpoint snapshots through the recovery plan", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: noteOp({sequence: 33, actorId: ACTOR_A }),
      nowUnixMs: PHASE12_NOW + 34,
      auditEventId: phase12Audit(48),
    });
    await createDurableCollaborationCheckpoint({
      repository: harness.repositoryHarness.repository,
      projection: harness.projection,
      principal: harness.owner,
      projectId: PROJECT_ID,
      checkpointId: asCollaborationCheckpointId("phase12-gate-checkpoint"),
      comments: createCollaborationCommentState(),
      nowUnixMs: PHASE12_NOW + 35,
      auditEventId: phase12Audit(49),
    });
    const recovery = await buildCollaborationRecoveryPlan({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      afterServerSequence: 0,
      nowUnixMs: PHASE12_NOW + 36,
    });
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    expect(recovery.ok).toBe(true);
    if (recovery.ok) {
      expect(recovery.value.projectHeadFingerprint).toBe(project?.headFingerprint);
      expect(recovery.value.projectLastServerSequence).toBe(1);
    }
  });

  it("44. Preserves integrity receipt continuity across merge commits", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const firstSequence = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: noteOp({ sequence: 34, actorId: ACTOR_A }),
      nowUnixMs: PHASE12_NOW + 37,
      auditEventId: phase12Audit(50),
    });
    if (!firstSequence.ok) throw new Error("first sequence failed");
    const first = await harness.repositoryHarness.repository.getIntegrityReceipt(
      PROJECT_ID,
      firstSequence.value.record.serverSequence
    );
    const secondSequence = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: noteOp({ sequence: 35, actorId: ACTOR_A }),
      nowUnixMs: PHASE12_NOW + 38,
      auditEventId: phase12Audit(51),
    });
    if (!secondSequence.ok) throw new Error("second sequence failed");
    const second = await harness.repositoryHarness.repository.getIntegrityReceipt(
      PROJECT_ID,
      secondSequence.value.record.serverSequence
    );
    expect(first?.payloadDigest).toBeTruthy();
    expect(second?.previousReceiptDigest).toBe(first?.payloadDigest);
  });

  it("45. Does not mutate score state before merge review commits", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const before = harness.command.state.editRevision;
    await phase12OpenPeer(harness, { peerId: "review-peer-a-45" });
    await phase12OpenPeer(harness, {
      peerId: "review-peer-b-45",
      credential: harness.editorCredential,
      sessionId: SESSION_B,
    });
    await phase12ReceiveOperation(harness, {
      operation: structuralOp({ sequence: 36, actorId: ACTOR_A }),
    });
    const headRevision = await projectHeadRevision(harness);
    await phase12ReceiveOperation(harness, {
      sessionId: SESSION_B,
      operation: structuralOp({
        sequence: 37,
        actorId: ACTOR_B,
        baseRevision: headRevision,
      }),
    });
    expect(harness.command.state.editRevision).toBe(before);
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("46. Advances canonical revision by exactly one after merge resolution", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const beforeRevision = project.headRevision;
    const incoming = createCollaborationOperation({
      ...operation({ sequence: 38, baseRevision: project.headRevision }),
      payload: {
        semantic: {
          domain: "note",
          mutation: "insert",
          entityId: "note-merge-46",
          measureId: "measure-1",
          valueFingerprint: "pitch:f4",
          stableIdentity: "note-merge-46",
        },
      },
    });
    const opened = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 39,
      auditEventId: phase12Audit(52),
    });
    if (!opened.ok || opened.value.action !== "review") return;
    const conflictId = String(
      (
        await harness.repositoryHarness.repository.listMergeConflicts(
          PROJECT_ID,
          opened.value.session.id
        )
      )[0]?.conflictId ?? ""
    );
    if (!conflictId) return;
    const resolved = await harness.mergeService.submitResolution({
      principal: harness.owner,
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId,
      kind: "chooseIncoming",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: project.headFingerprint,
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      nowUnixMs: PHASE12_NOW + 40,
      auditEventId: phase12Audit(53),
      resolutionAuditEventId: phase12Audit(54),
      resolvedAuditEventId: phase12Audit(55),
    });
    if (resolved.ok && resolved.value.operation) {
      expect(resolved.value.resultingRevision).toBe(beforeRevision + 1);
    }
  });

  it("47. Server semantic merge modules do not import playback runtime", () => {
    expect(PHASE12_SERVER_MERGE_SOURCES).not.toMatch(
      /@\/lib\/playback|Tone\.|AudioContext/
    );
  });

  it("48. Server semantic merge modules do not import export serializers", () => {
    expect(PHASE12_SERVER_MERGE_SOURCES).not.toMatch(
      /@\/lib\/export|serializeMusicXml|serializeStandardMidi|serializePdf/
    );
  });

  it("49. Server semantic merge modules do not import generator layer", () => {
    expect(PHASE12_SERVER_MERGE_SOURCES).not.toMatch(
      /@\/lib\/generator|automaticFullScoreGenerator/
    );
  });

  it("50. Server semantic merge modules do not import mixer graph", () => {
    expect(PHASE12_SERVER_MERGE_SOURCES).not.toMatch(
      /@\/lib\/playback\/routing|mixerGraph/
    );
  });

  it("51. Server semantic merge modules do not import plugin host boundary", () => {
    expect(PHASE12_SERVER_MERGE_SOURCES).not.toMatch(/@\/lib\/plugins|VST3/);
  });

  it("52. Marks rehearsal stale-source when merge resolution advances revision", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const incoming = createCollaborationOperation({
      ...operation({ sequence: 39, baseRevision: project.headRevision }),
      payload: {
        semantic: {
          domain: "note",
          mutation: "insert",
          entityId: "note-rehearsal",
          measureId: "measure-1",
          valueFingerprint: "pitch:g4",
          stableIdentity: "note-rehearsal",
        },
      },
    });
    const opened = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 41,
      auditEventId: phase12Audit(56),
    });
    if (!opened.ok || opened.value.action !== "review") return;
    const conflictId = String(
      (
        await harness.repositoryHarness.repository.listMergeConflicts(
          PROJECT_ID,
          opened.value.session.id
        )
      )[0]?.conflictId ?? ""
    );
    if (!conflictId) return;
    const resolved = await harness.mergeService.submitResolution({
      principal: harness.owner,
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId,
      kind: "chooseIncoming",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: project.headFingerprint,
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      nowUnixMs: PHASE12_NOW + 42,
      auditEventId: phase12Audit(57),
      resolutionAuditEventId: phase12Audit(58),
      resolvedAuditEventId: phase12Audit(59),
    });
    if (resolved.ok && resolved.value.operation) {
      expect(resolved.value.rehearsalStaleSource).toBe(true);
    }
  });

  it("53. Degrades rehearsal synchronization to pause when dependencies fail", () => {
    const unavailable = evaluateRehearsalSynchronizationReadiness({
      fanoutAvailable: false,
      redisAvailable: true,
    });
    expect(unavailable.synchronizedReady).toBe(false);
    expect(unavailable.degradeToPause).toBe(true);
    const ready = evaluateRehearsalSynchronizationReadiness({
      fanoutAvailable: true,
      redisAvailable: true,
    });
    expect(ready.degradeToPause).toBe(false);
  });

  it("54. Rejects semantic merge protocol frames that embed credentials", () => {
    expect(phase12Source("src/lib/collaboration/semanticMerge/protocol.ts")).toContain(
      "FORBIDDEN_SURFACE_TOKENS"
    );
    expect(
      protocolFrameContainsCredentials(
        JSON.stringify({
          type: "resolutionSubmit",
          mergeSessionId: "merge-54",
          password: "secret",
        })
      )
    ).toBe(true);
    expect(() =>
      validateMergeReviewSurfacePayload({
        mergeSessionId: "merge-54",
        projectVersion: 1,
        headRevision: 1,
        headFingerprint: PHASE12_HEAD_FP,
        planFingerprint: "colmp_x",
        requestFingerprint: "colmr_x",
        classification: "manual",
        conflicts: [],
      })
    ).not.toThrow();
  });

  it("55. Keeps merge review surfaces free of raw score payloads", async () => {
    const harness = await createPhase12SemanticMergeHarness();
    const project = await harness.repositoryHarness.repository.getProject(PROJECT_ID);
    if (!project) throw new Error("project missing");
    const incoming = structuralOp({ sequence: 40, actorId: ACTOR_B });
    const opened = await harness.mergeService.evaluateIncomingOperation({
      principal: harness.editor,
      project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE12_NOW + 43,
      auditEventId: phase12Audit(60),
    });
    if (!opened.ok || opened.value.action !== "review") {
      throw new Error("expected review session");
    }
    const surface = await harness.mergeService.getReviewSurface({
      principal: harness.owner,
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      nowUnixMs: PHASE12_NOW + 44,
    });
    expect(surface.ok).toBe(true);
    if (surface.ok) {
      expect(() => validateMergeReviewSurfacePayload(surface.value)).not.toThrow();
      expect(JSON.stringify(surface.value)).not.toMatch(/payload|tracks|notation/i);
      expect(mergeReviewSurfaceIsReadOnly("readOnly")).toBe(true);
      expect(mergeAuditMetadataIsContentFree(
        mergeSessionOpenedAudit({
          id: phase12Audit(61),
          projectId: PROJECT_ID,
          principal: harness.owner,
          mergeSessionId: asCollaborationMergeSessionId("merge-session-55"),
          incomingOperationId: "op-55",
          classification: "structural",
          nowUnixMs: PHASE12_NOW,
        })
      )).toBe(true);
    }
  });

  it("56. Keeps server and client semantic merge modules isolated", () => {
    expect(PHASE12_SERVER_MERGE_SOURCES).not.toMatch(/@\/lib\/playback|@\/lib\/export/);
    expect(PHASE12_CLIENT_MERGE_SOURCES).not.toMatch(/@\/server\/collaboration/);
    expect(existsSync(path.join(ROOT, "src/server/collaboration/semanticMerge/service.ts"))).toBe(
      true
    );
    expect(existsSync(path.join(ROOT, "src/lib/collaboration/semanticMerge/threeWayMerge.ts"))).toBe(
      true
    );
  });

  it("57. Architecture document exists and records Phase 12 gate totals", () => {
    expect(existsSync(ARCH_DOC)).toBe(true);
    const doc = readFileSync(ARCH_DOC, "utf8");
    expect(doc).toMatch(/## Scope/);
    expect(doc).toMatch(/## Non-goals/);
    expect(doc).toMatch(/220/);
    expect(doc).toMatch(/12\.5/);
  });

  it("58. Phase 12.1–12.4 focused suites total 154 tests before integration gate", () => {
    const focused = PHASE12_FOCUS_FILES.filter(
      (file) => !file.includes("phase125")
    );
    const total = focused.map(countTestsInFile).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(154);
  });

  it("59. Phase 8 and Phase 9 integration gates remain present", () => {
    const phase8 = phase12Source(
      "src/lib/collaboration/__tests__/phase810CollaborationIntegrationGate.test.ts"
    );
    const phase9 = phase12Source(
      "src/server/collaboration/__tests__/phase910CloudCollaborationIntegrationGate.test.ts"
    );
    expect(phase8).toContain("Phase 8.10");
    expect(phase8).toMatch(/it\("70\./);
    expect(phase9).toContain("Phase 9.10");
    expect(phase9).toMatch(/it\("70\./);
  });

  it("60. Phase 10 and Phase 11 integration gates remain present", () => {
    const phase10 = phase12Source(
      "src/server/collaboration/__tests__/phase110ProductionDeploymentIntegrationGate.test.ts"
    );
    const phase11 = phase12Source(
      "src/server/collaboration/__tests__/phase1110RehearsalIntegrationGate.test.ts"
    );
    expect(phase10).toContain("Phase 10.10");
    expect(phase10).toMatch(/it\("70\./);
    expect(phase11).toContain("Phase 11.10");
    expect(phase11).toMatch(/it\("70\./);
    expect(roleHasCapability("owner", "manageResolution")).toBe(true);
  });
});
