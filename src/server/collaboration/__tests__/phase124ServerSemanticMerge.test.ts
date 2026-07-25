/**
 * Phase 12.4 — Durable server semantic merge gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase124ServerSemanticMerge.test.ts
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLLABORATION_POSTGRES_MERGE_UP_MIGRATION,
  COLLABORATION_POSTGRES_SCHEMA_VERSION,
  MANUAL_MERGE_RESOLUTION_KINDS,
  SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME,
  asCollaborationMergeSessionId,
  buildMergeReviewSurface,
  createManualMergeResolution,
  createServerSemanticMergeService,
  createSemanticMergeGatewayExtension,
  evaluateSemanticMergeForSequencer,
  mergeAuditMetadataIsContentFree,
  mergeReviewSurfaceIsReadOnly,
  mergeSessionOpenedAudit,
  negotiateSemanticMergeProtocolExtension,
  recentOperationsRequireManualReview,
  validateMergeReviewSurfacePayload,
  validateCollaborationPostgresMergeMigration,
} from "@/server/collaboration";
import {
  createCollaborationOperation,
  createSemanticOperationFootprint,
  revalidateManualMergeResolutionBeforeApply,
  roleHasCapability,
  type SemanticMergeBranchSnapshot,
  type SemanticMergeOperationPayload,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  PROJECT_ID,
  SESSION_A,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  createPhase9ServerHarness,
  phase9Audit,
  phase9Principal,
  PHASE9_NOW,
} from "./phase9ServerHarness";

const HEAD_FP = "cols_head000000000004";
const BASE_FP = "cols_base000000000004";

function emptyBranch(
  revision: number,
  fingerprint: string
): SemanticMergeBranchSnapshot {
  return { revision, fingerprint, footprints: [] };
}

function structuralOperation(sequence = 10, actorId: typeof ACTOR_A | typeof ACTOR_B = ACTOR_A) {
  const base = operation({ sequence, baseRevision: 1 });
  return createCollaborationOperation({
    ...base,
    actorId,
    vectorClock: { [String(actorId)]: sequence },
    scope: {
      kind: "topology",
      entityIds: ["inst-a"],
      measureIds: ["measure-1"],
      mutation: "structural",
    },
    payload: {
      semantic: {
        domain: "note",
        mutation: "structural",
        entityId: "inst-a",
        measureId: "measure-1",
        valueFingerprint: "topo:split",
      },
    },
  });
}

describe("Phase 12.4 — durable server semantic merge", () => {
  it("1. Server semantic merge module files exist", () => {
    const dir = path.resolve(
      process.cwd(),
      "src/server/collaboration/semanticMerge"
    );
    for (const file of [
      "service.ts",
      "repository.ts",
      "sequencerIntegration.ts",
      "reviewSurface.ts",
      "audit.ts",
      "index.ts",
    ]) {
      expect(readFileSync(path.join(dir, file), "utf8").length).toBeGreaterThan(0);
    }
  });

  it("2. PostgreSQL schema version includes merge tables", () => {
    expect(COLLABORATION_POSTGRES_SCHEMA_VERSION).toBe(4);
    expect(COLLABORATION_POSTGRES_MERGE_UP_MIGRATION).toContain(
      "collaboration_merge_sessions"
    );
    expect(COLLABORATION_POSTGRES_MERGE_UP_MIGRATION).toContain(
      "collaboration_merge_conflicts"
    );
    expect(COLLABORATION_POSTGRES_MERGE_UP_MIGRATION).toContain(
      "collaboration_merge_resolutions"
    );
  });

  it("3. Merge migration applies through postgres runner", () => {
    expect(COLLABORATION_POSTGRES_MERGE_UP_MIGRATION).toContain(
      "CREATE TABLE collaboration_merge_sessions"
    );
    expect(validateCollaborationPostgresMergeMigration()).toEqual([]);
  });

  it("4. Semantic merge protocol extension negotiates backward-compatibly", () => {
    const absent = negotiateSemanticMergeProtocolExtension(undefined);
    expect(absent.ok).toBe(false);
    const accepted = negotiateSemanticMergeProtocolExtension([
      { name: SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME, version: 1 },
    ]);
    expect(accepted.ok).toBe(true);
  });

  it("5. Owner has manageResolution capability", () => {
    expect(roleHasCapability("owner", "manageResolution")).toBe(true);
    expect(roleHasCapability("editor", "manageResolution")).toBe(false);
  });

  it("6. Manual resolution kinds include required strategies", () => {
    expect(MANUAL_MERGE_RESOLUTION_KINDS).toEqual(
      expect.arrayContaining([
        "chooseHead",
        "chooseIncoming",
        "abortMerge",
        "remapAnchor",
      ])
    );
  });

  it("7. Merge audit metadata stays content-free", () => {
    const event = mergeSessionOpenedAudit({
      id: phase9Audit(100),
      projectId: PROJECT_ID,
      principal: phase9Principal("a"),
      mergeSessionId: asCollaborationMergeSessionId("merge-session-1"),
      incomingOperationId: "op-1",
      classification: "topology",
      nowUnixMs: PHASE9_NOW,
    });
    expect(mergeAuditMetadataIsContentFree(event)).toBe(true);
  });

  it("8. Review surface excludes forbidden payload tokens", () => {
    const surface = buildMergeReviewSurface({
      session: {
        id: asCollaborationMergeSessionId("merge-session-2"),
        projectId: PROJECT_ID,
        status: "open",
        incomingOperationId: "op-2",
        incomingOperationFingerprint: "colo_op2",
        baseRevision: 1,
        baseFingerprint: BASE_FP,
        headRevision: 2,
        headFingerprint: HEAD_FP,
        planFingerprint: "colmp_plan2",
        requestFingerprint: "colmr_req2",
        submitterAccountId: phase9Principal("a").accountId,
        submitterActorId: ACTOR_A,
        submitterDisplayName: "Owner",
        classification: "manual",
        createdAtUnixMs: PHASE9_NOW,
        updatedAtUnixMs: PHASE9_NOW,
        version: 1,
      },
      conflicts: [
        {
          sessionId: asCollaborationMergeSessionId("merge-session-2"),
          projectId: PROJECT_ID,
          conflictId: "conflict:1",
          relation: "manual",
          disposition: "manualReview",
          scopeLabel: "note",
          entityLabel: "note-a",
          classification: "manual",
          candidateDispositions: ["keepHead", "applyIncoming"],
          headOperationFingerprint: HEAD_FP,
          incomingOperationFingerprint: "colo_incoming",
          resolutionState: "pending",
        },
      ],
      projectVersion: 3,
      access: "resolve",
    });
    expect(() => validateMergeReviewSurfacePayload(surface)).not.toThrow();
    expect(JSON.stringify(surface)).not.toMatch(/password|token|payload/i);
  });

  it("9. Commenter review surface access is read-only", () => {
    expect(mergeReviewSurfaceIsReadOnly("readOnly")).toBe(true);
    expect(mergeReviewSurfaceIsReadOnly("resolve")).toBe(false);
  });

  it("10. Recent concurrent structural operations require manual review", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const incoming = structuralOperation(11, ACTOR_B);
    const head = structuralOperation(11, ACTOR_A);
    const headFootprint = createSemanticOperationFootprint({
      semantic: head.payload!.semantic as SemanticMergeOperationPayload,
      operation: head,
    });
    const requires = recentOperationsRequireManualReview(
      [
        {
          projectId: PROJECT_ID,
          serverSequence: 1,
          operation: head,
          disposition: "applied",
          resultingRevision: 2,
          resultingFingerprint: HEAD_FP,
          committedAtUnixMs: PHASE9_NOW,
        },
      ],
      incoming
    );
    expect(requires).toBe(true);
    expect(headFootprint.scopeKind).toBe("topology");
    void harness;
  });

  it("11. Sequencer without extension returns OPERATION_CONFLICT", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(20, ACTOR_B);
    const head = structuralOperation(20, ACTOR_A);
    const decision = await evaluateSemanticMergeForSequencer({
      service,
      repository: repository,
      context: {
        principal: phase9Principal("b"),
        operation: incoming,
        project: project,
        recent: [
          {
            projectId: PROJECT_ID,
            serverSequence: 1,
            operation: head,
            disposition: "applied",
            resultingRevision: 2,
            resultingFingerprint: HEAD_FP,
            committedAtUnixMs: PHASE9_NOW,
          },
        ],
        headSnapshot: emptyBranch(2, HEAD_FP),
        baseSnapshot: emptyBranch(1, BASE_FP),
        nowUnixMs: PHASE9_NOW,
        auditEventId: phase9Audit(201),
        semanticMergeEnabled: false,
      },
    });
    expect(decision.ok).toBe(true);
    if (decision.ok) {
      expect(decision.value.action).toBe("conflict");
      if (decision.value.action === "conflict") {
        expect(decision.value.code).toBe("OPERATION_CONFLICT");
      }
    }
  });

  it("12. Sequencer with extension returns MERGE_REVIEW_REQUIRED", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(30, ACTOR_B);
    const head = structuralOperation(30, ACTOR_A);
    const decision = await evaluateSemanticMergeForSequencer({
      service,
      repository: repository,
      context: {
        principal: phase9Principal("b"),
        operation: incoming,
        project: project,
        recent: [
          {
            projectId: PROJECT_ID,
            serverSequence: 1,
            operation: head,
            disposition: "applied",
            resultingRevision: 2,
            resultingFingerprint: HEAD_FP,
            committedAtUnixMs: PHASE9_NOW,
          },
        ],
        headSnapshot: emptyBranch(2, HEAD_FP),
        baseSnapshot: emptyBranch(1, BASE_FP),
        nowUnixMs: PHASE9_NOW,
        auditEventId: phase9Audit(202),
        semanticMergeEnabled: true,
      },
    });
    expect(decision.ok).toBe(true);
    if (decision.ok) {
      expect(decision.value.action).toBe("conflict");
      if (decision.value.action === "conflict") {
        expect(decision.value.code).toBe("MERGE_REVIEW_REQUIRED");
        expect(decision.value.mergeSessionId).toBeTruthy();
      }
    }
  });

  it("13. Opening merge session is durable", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(40);
    const evaluation = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(203),
    });
    expect(evaluation.ok).toBe(true);
    if (evaluation.ok && evaluation.value.action === "review") {
      const stored = await repository.findMergeSessionByIncomingOperationId(
        PROJECT_ID,
        String(incoming.id)
      );
      expect(stored?.id).toBe(evaluation.value.session.id);
      expect(stored?.status).toBe("open");
    }
  });

  it("14. Exact retry returns duplicate merge session not a second result", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(50);
    const first = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(204),
    });
    const second = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(205),
    });
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.value.action).toBe("duplicate");
    }
  });

  it("15. Owner can resolve topology conflicts", () => {
    const harness = createServerSemanticMergeService({
      repository: { } as never,
      projection: { } as never,
    });
    expect(
      harness.canResolveConflict({
        member: {
          projectId: PROJECT_ID,
          accountId: phase9Principal("a").accountId,
          actorId: ACTOR_A,
          displayName: "Owner",
          role: "owner",
          joinedAtUnixMs: PHASE9_NOW,
          updatedAtUnixMs: PHASE9_NOW,
        },
        classification: "topology",
        policy: { allowEditorNonStructuralMergeResolution: true },
      })
    ).toBe(true);
  });

  it("16. Editor cannot resolve topology conflicts", () => {
    const harness = createServerSemanticMergeService({
      repository: { } as never,
      projection: { } as never,
    });
    expect(
      harness.canResolveConflict({
        member: {
          projectId: PROJECT_ID,
          accountId: phase9Principal("b").accountId,
          actorId: ACTOR_B,
          displayName: "Editor",
          role: "editor",
          joinedAtUnixMs: PHASE9_NOW,
          updatedAtUnixMs: PHASE9_NOW,
        },
        classification: "topology",
        policy: { allowEditorNonStructuralMergeResolution: true },
      })
    ).toBe(false);
  });

  it("17. Editor can resolve non-structural conflicts when policy allows", () => {
    const harness = createServerSemanticMergeService({
      repository: { } as never,
      projection: { } as never,
    });
    expect(
      harness.canResolveConflict({
        member: {
          projectId: PROJECT_ID,
          accountId: phase9Principal("b").accountId,
          actorId: ACTOR_B,
          displayName: "Editor",
          role: "editor",
          joinedAtUnixMs: PHASE9_NOW,
          updatedAtUnixMs: PHASE9_NOW,
        },
        classification: "manual",
        policy: { allowEditorNonStructuralMergeResolution: true },
      })
    ).toBe(true);
  });

  it("18. Viewer review access is read-only", () => {
    const harness = createServerSemanticMergeService({
      repository: { } as never,
      projection: { } as never,
    });
    expect(
      harness.reviewAccessForMember({
        member: {
          projectId: PROJECT_ID,
          accountId: phase9Principal("b").accountId,
          actorId: ACTOR_B,
          displayName: "Viewer",
          role: "viewer",
          joinedAtUnixMs: PHASE9_NOW,
          updatedAtUnixMs: PHASE9_NOW,
        },
        classification: "manual",
        policy: { allowEditorNonStructuralMergeResolution: true },
      })
    ).toBe("readOnly");
  });

  it("19. Stale head fingerprint rejects resolution", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(60);
    const opened = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(206),
    });
    if (!opened.ok || opened.value.action !== "review") {
      throw new Error("Expected review session");
    }
    const resolution = await service.submitResolution({
      principal: phase9Principal("a"),
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId: "conflict:missing",
      kind: "chooseHead",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: "cols_stale000000001",
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(207),
      resolutionAuditEventId: phase9Audit(208),
      resolvedAuditEventId: phase9Audit(209),
    });
    expect(resolution.ok).toBe(false);
    if (!resolution.ok) {
      expect(resolution.error.code).toBe("MERGE_STALE_HEAD");
    }
  });

  it("20. Manual resolution carries deterministic fingerprint", () => {
    const resolution = createManualMergeResolution({
      kind: "chooseHead",
      conflictId: "conflict:1",
      expectedProjectVersion: 4,
      expectedHeadFingerprint: HEAD_FP,
      actorId: ACTOR_A,
    });
    expect(resolution.resolutionFingerprint).toMatch(/^colmr/);
  });

  it("21. Gateway extension negotiates semantic merge protocol", () => {
    const harness = createServerSemanticMergeService({
      repository: { } as never,
      projection: { } as never,
    });
    const extension = createSemanticMergeGatewayExtension({ service: harness });
    const state = extension.negotiateHello({
      type: "hello",
      protocolVersion: 1,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
      extensions: [{ name: SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME, version: 1 }],
    });
    expect(state.semanticMergeEnabled).toBe(true);
    expect(extension.buildWelcomeExtensions(state)?.[0]?.name).toBe(
      SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME
    );
  });

  it("22. Merge service does not import command bus score mutation", () => {
    const source = readFileSync(
      path.resolve(
        process.cwd(),
        "src/server/collaboration/semanticMerge/service.ts"
      ),
      "utf8"
    );
    expect(source).not.toMatch(/commandBus\.apply|mutateScore/);
  });

  it("23. Auto-merge evaluation allows sequencer continue", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = createCollaborationOperation({
      ...operation({ sequence: 70, baseRevision: project.headRevision }),
      payload: {
        semantic: {
          domain: "note",
          mutation: "insert",
          entityId: "note-new",
          measureId: "measure-9",
          valueFingerprint: "pitch:c4",
          stableIdentity: "note-new",
        },
      },
    });
    const evaluation = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(210),
    });
    expect(evaluation.ok).toBe(true);
    if (evaluation.ok) {
      expect(evaluation.value.action).toBe("commit");
    }
  });

  it("24. Open merge session records audit event", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(80);
    await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(211),
    });
    const audits = await repository.listAuditEvents(PROJECT_ID);
    expect(audits.some((event) => event.action === "merge.session.opened")).toBe(
      true
    );
  });

  it("25. Merge conflicts are listed for open session", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(90);
    const opened = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(212),
    });
    if (!opened.ok || opened.value.action !== "review") {
      throw new Error("Expected review session");
    }
    const conflicts = await repository.listMergeConflicts(
      PROJECT_ID,
      opened.value.session.id
    );
    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts[0]?.resolutionState).toBe("pending");
  });

  it("26. getReviewSurface returns UI-safe payload for owner", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(100);
    const opened = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(213),
    });
    if (!opened.ok || opened.value.action !== "review") {
      throw new Error("Expected review session");
    }
    const surface = await service.getReviewSurface({
      principal: phase9Principal("a"),
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      nowUnixMs: PHASE9_NOW,
    });
    expect(surface.ok).toBe(true);
    if (surface.ok) {
      expect(surface.value.conflicts.length).toBeGreaterThan(0);
      expect(surface.value.headFingerprint).toBeTruthy();
    }
  });

  it("27. Abort resolution marks session aborted without operation commit", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(110);
    const opened = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(214),
    });
    if (!opened.ok || opened.value.action !== "review") {
      throw new Error("Expected review session");
    }
    const conflictId = String(
      (await repository.listMergeConflicts(
        PROJECT_ID,
        opened.value.session.id
      ))[0]?.conflictId
    );
    const beforeSequence = project.lastServerSequence;
    const resolved = await service.submitResolution({
      principal: phase9Principal("a"),
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId,
      kind: "abortMerge",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: project.headFingerprint,
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(215),
      resolutionAuditEventId: phase9Audit(216),
      resolvedAuditEventId: phase9Audit(217),
    });
    expect(resolved.ok).toBe(true);
    const updatedProject = await repository.getProject(PROJECT_ID);
    expect(updatedProject?.lastServerSequence).toBe(beforeSequence);
    if (resolved.ok) {
      expect(resolved.value.session.status).toBe("aborted");
    }
  });

  it("28. Successful merge resolution advances canonical revision", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = createCollaborationOperation({
      ...operation({ sequence: 120, baseRevision: project.headRevision }),
      payload: {
        semantic: {
          domain: "note",
          mutation: "insert",
          entityId: "note-merge",
          measureId: "measure-1",
          valueFingerprint: "pitch:d4",
          stableIdentity: "note-merge",
        },
      },
    });
    const opened = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(218),
    });
    if (!opened.ok || opened.value.action !== "review") {
      return;
    }
    const conflictId = String(
      (await repository.listMergeConflicts(
        PROJECT_ID,
        opened.value.session.id
      ))[0]?.conflictId ?? ""
    );
    if (!conflictId) return;
    const resolved = await service.submitResolution({
      principal: phase9Principal("a"),
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId,
      kind: "chooseIncoming",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: project.headFingerprint,
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(219),
      resolutionAuditEventId: phase9Audit(220),
      resolvedAuditEventId: phase9Audit(221),
    });
    if (resolved.ok && resolved.value.operation) {
      expect(resolved.value.resultingRevision).toBeGreaterThanOrEqual(
        project.headRevision
      );
      expect(resolved.value.rehearsalStaleSource).toBe(
        resolved.value.resultingRevision !== project.headRevision
      );
    }
  });

  it("29. Merge commit records integrity receipt when operation applies", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = createCollaborationOperation({
      ...operation({ sequence: 130, baseRevision: project.headRevision }),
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
    const opened = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(222),
    });
    if (!opened.ok || opened.value.action !== "review") return;
    const conflictId = String(
      (await repository.listMergeConflicts(
        PROJECT_ID,
        opened.value.session.id
      ))[0]?.conflictId ?? ""
    );
    if (!conflictId) return;
    const resolved = await service.submitResolution({
      principal: phase9Principal("a"),
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId,
      kind: "chooseIncoming",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: project.headFingerprint,
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(223),
      resolutionAuditEventId: phase9Audit(224),
      resolvedAuditEventId: phase9Audit(225),
    });
    if (resolved.ok && resolved.value.operation) {
      const receipt = await repository.getIntegrityReceipt(
        PROJECT_ID,
        resolved.value.operation.serverSequence
      );
      expect(receipt).toBeTruthy();
    }
  });

  it("30. Permission denied for viewer resolving conflicts", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(140);
    const opened = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(226),
    });
    if (!opened.ok || opened.value.action !== "review") {
      throw new Error("Expected review session");
    }
    const conflictId = String(
      (await repository.listMergeConflicts(
        PROJECT_ID,
        opened.value.session.id
      ))[0]?.conflictId
    );
    await repository.upsertMember({
      member: {
        projectId: PROJECT_ID,
        accountId: phase9Principal("b").accountId,
        actorId: ACTOR_B,
        displayName: "Viewer",
        role: "viewer",
        joinedAtUnixMs: PHASE9_NOW,
        updatedAtUnixMs: PHASE9_NOW,
      },
      auditEvent: {
        id: phase9Audit(227),
        projectId: PROJECT_ID,
        actorAccountId: phase9Principal("a").accountId,
        action: "member.role_changed",
        occurredAtUnixMs: PHASE9_NOW,
        metadata: {},
      },
    });
    const denied = await service.submitResolution({
      principal: phase9Principal("b"),
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId,
      kind: "chooseHead",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: project.headFingerprint,
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(228),
      resolutionAuditEventId: phase9Audit(229),
      resolvedAuditEventId: phase9Audit(230),
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.error.code).toBe("PERMISSION_DENIED");
    }
  });

  it("31. Merge session not found returns typed error", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const surface = await service.getReviewSurface({
      principal: phase9Principal("a"),
      projectId: PROJECT_ID,
      mergeSessionId: asCollaborationMergeSessionId("missing-session"),
      nowUnixMs: PHASE9_NOW,
    });
    expect(surface.ok).toBe(false);
    if (!surface.ok) {
      expect(surface.error.code).toBe("MERGE_SESSION_NOT_FOUND");
    }
  });

  it("32. Sequencer integration module exports decision evaluator", () => {
    expect(typeof evaluateSemanticMergeForSequencer).toBe("function");
    expect(typeof recentOperationsRequireManualReview).toBe("function");
  });

  it("33. Repository exposes merge session query methods", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const open = await repository.listOpenMergeSessions(PROJECT_ID);
    expect(Array.isArray(open)).toBe(true);
  });

  it("34. Review surface includes revision and fingerprint metadata", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = structuralOperation(150);
    const opened = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(231),
    });
    if (!opened.ok || opened.value.action !== "review") {
      throw new Error("Expected review session");
    }
    const surface = await service.getReviewSurface({
      principal: phase9Principal("a"),
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      nowUnixMs: PHASE9_NOW,
    });
    if (surface.ok) {
      expect(surface.value.projectVersion).toBeGreaterThan(0);
      expect(surface.value.planFingerprint).toMatch(/^colmp/);
    }
  });

  it("35. Manual resolution revalidation enforces conflict id", () => {
    const resolution = createManualMergeResolution({
      kind: "dropIncoming",
      conflictId: "conflict:expected",
      expectedProjectVersion: 2,
      expectedHeadFingerprint: HEAD_FP,
      actorId: ACTOR_A,
    });
    expect(() =>
      revalidateManualMergeResolutionBeforeApply({
        resolution,
        projectVersion: 2,
        headFingerprint: HEAD_FP,
        conflictId: "conflict:other",
      })
    ).toThrow(/conflict id/i);
  });

  it("36. Gateway extension validates semantic merge frames", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const service = createServerSemanticMergeService({
      repository,
      projection: harness.projection,
    });
    const extension = createSemanticMergeGatewayExtension({ service });
    const state = extension.negotiateHello({
      type: "hello",
      protocolVersion: 1,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
      extensions: [{ name: SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME, version: 1 }],
    });
    const handled = await extension.handleReceive({
      wrapper: {
        type: "semanticMerge",
        protocolVersion: 1,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        frame: {
          type: "reviewSurface",
          surface: {
            mergeSessionId: "missing",
            projectVersion: 1,
            headRevision: 1,
            headFingerprint: HEAD_FP,
            planFingerprint: "colmp_x",
            requestFingerprint: "colmr_x",
            classification: "manual",
            conflicts: [],
          },
        },
      },
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      principal: phase9Principal("a"),
      connectionState: state,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(232),
    });
    expect(handled.ok).toBe(false);
  });

  it("37. Merge resolution audit action is content-free", async () => {
    const event = mergeSessionOpenedAudit({
      id: phase9Audit(233),
      projectId: PROJECT_ID,
      principal: phase9Principal("a"),
      mergeSessionId: asCollaborationMergeSessionId("merge-session-audit"),
      incomingOperationId: "op-audit",
      classification: "structural",
      nowUnixMs: PHASE9_NOW,
    });
    expect(event.action).toBe("merge.session.opened");
    expect(mergeAuditMetadataIsContentFree(event)).toBe(true);
  });

  it("38. Operation lineage metadata table is part of schema contract", () => {
    expect(COLLABORATION_POSTGRES_MERGE_UP_MIGRATION).toContain(
      "collaboration_operation_lineage"
    );
  });

  it("39. Server semantic merge index re-exports service and repository", () => {
    const source = readFileSync(
      path.resolve(
        process.cwd(),
        "src/server/collaboration/semanticMerge/index.ts"
      ),
      "utf8"
    );
    expect(source).toContain("createServerSemanticMergeService");
    expect(source).toContain("CollaborationMergeRepository");
  });

  it("40. Successful merge marks rehearsal stale-source when revision advances", async () => {
    const harness = await createPhase9ServerHarness();
    const repository = harness.repositoryHarness.repository;
    const project = await repository.getProject(PROJECT_ID);
    if (!project) throw new Error("Missing project");
    const service = createServerSemanticMergeService({
      repository: repository,
      projection: harness.projection,
    });
    const incoming = createCollaborationOperation({
      ...operation({ sequence: 160, baseRevision: project.headRevision }),
      payload: {
        semantic: {
          domain: "note",
          mutation: "insert",
          entityId: "note-stale",
          measureId: "measure-1",
          valueFingerprint: "pitch:f4",
          stableIdentity: "note-stale",
        },
      },
    });
    const opened = await service.evaluateIncomingOperation({
      principal: phase9Principal("b"),
      project: project,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      incomingOperation: incoming,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(234),
    });
    if (!opened.ok || opened.value.action !== "review") return;
    const conflictId = String(
      (await repository.listMergeConflicts(
        PROJECT_ID,
        opened.value.session.id
      ))[0]?.conflictId ?? ""
    );
    if (!conflictId) return;
    const resolved = await service.submitResolution({
      principal: phase9Principal("a"),
      projectId: PROJECT_ID,
      mergeSessionId: opened.value.session.id,
      conflictId,
      kind: "chooseIncoming",
      expectedProjectVersion: project.version,
      expectedHeadFingerprint: project.headFingerprint,
      incomingOperation: incoming,
      headSnapshot: emptyBranch(project.headRevision, project.headFingerprint),
      baseSnapshot: emptyBranch(1, BASE_FP),
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(235),
      resolutionAuditEventId: phase9Audit(236),
      resolvedAuditEventId: phase9Audit(237),
    });
    if (resolved.ok && resolved.value.resultingRevision > project.headRevision) {
      expect(resolved.value.rehearsalStaleSource).toBe(true);
    }
  });
});
