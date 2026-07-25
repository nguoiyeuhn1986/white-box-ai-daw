/**
 * Phase 12.5 — Semantic merge integration harness.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import {
  COLLABORATION_PROTOCOL_VERSION,
  buildCollaborationBootstrapSnapshot,
  createCollaborationOperation,
  extractSemanticOperationFootprints,
  serializeCollaborationFrame,
  type CollaborationFrame,
  type CollaborationHelloFrame,
  type CollaborationOperation,
  type CollaborationSessionId,
  type SemanticMergeBranchSnapshot,
  type SemanticMergeOperationPayload,
} from "@/lib/collaboration";
import {
  createCollaborationSemanticMergeWrapperFrame,
  negotiateSemanticMergeProtocolExtension,
  SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME,
  SEMANTIC_MERGE_PROTOCOL_VERSION,
} from "@/lib/collaboration/semanticMerge/protocol";
import {
  ACTOR_A,
  ACTOR_B,
  NOTE_SCOPE_A,
  NOTE_SCOPE_B,
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  commandBridgeFixture,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  createAuthoritativeCollaborationSequencer,
  createCollaborationFanoutDeliveryCoordinator,
  createCollaborationRealtimeGateway,
  createDurableCollaborationProject,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationAuthenticationProvider,
  createInMemoryCollaborationDurableRepository,
  createInMemoryCollaborationFanoutRegistry,
  createSemanticMergeGatewayExtension,
  createServerSemanticMergeService,
  createTestOperationIntegrityService,
  createFakeCollaborationMonotonicClock,
  createInMemoryRehearsalConductorLeaseStore,
  createInMemoryRehearsalEphemeralStore,
  createInMemoryRehearsalSessionStore,
  createRehearsalGatewayExtension,
  createRehearsalSessionService,
  persistRehearsalEpochSnapshot,
  type AuthenticatedCollaborationPrincipal,
  type CollaborationDurableRepository,
  type CollaborationGatewayPeer,
  type DurableCollaborationProject,
} from "@/server/collaboration";
import {
  PHASE11_FINGERPRINTS,
  PHASE11_REHEARSAL_SESSION_ID,
  phase11SessionInput,
} from "./phase11RehearsalHarness";

export const PHASE12_NOW = 1_890_000_000_000;
export const PHASE12_BASE_FP = "cols_base000000000005";
export const PHASE12_HEAD_FP = "cols_head000000000005";

const ROOT = process.cwd();

const ACCOUNT_OWNER = asCollaborationAccountId("phase12-owner-account");
const ACCOUNT_EDITOR = asCollaborationAccountId("phase12-editor-account");
const ACCOUNT_COMMENTER = asCollaborationAccountId("phase12-commenter-account");
const ACCOUNT_VIEWER = asCollaborationAccountId("phase12-viewer-account");

export function phase12Audit(index: number) {
  return asCollaborationAuditEventId(`phase12-gate-audit-${index}`);
}

export function phase12Principal(
  role: "owner" | "editor" | "commenter" | "viewer"
): AuthenticatedCollaborationPrincipal {
  const table = {
    owner: [ACCOUNT_OWNER, ACTOR_A, "owner"],
    editor: [ACCOUNT_EDITOR, ACTOR_B, "editor"],
    commenter: [ACCOUNT_COMMENTER, ACTOR_B, "commenter"],
    viewer: [ACCOUNT_VIEWER, ACTOR_B, "viewer"],
  } as const;
  const [accountId, actorId, suffix] = table[role];
  return {
    accountId,
    actorId,
    authSessionId: asCollaborationAuthSessionId(`phase12-auth-${suffix}`),
    displayName: `Phase 12 ${suffix}`,
    authenticatedAtUnixMs: PHASE12_NOW - 1_000,
    expiresAtUnixMs: PHASE12_NOW + 3_600_000,
  };
}

export function phase12Hello(
  sessionId: CollaborationSessionId,
  options?: { semanticMerge?: boolean; rehearsal?: boolean }
): CollaborationHelloFrame {
  const extensions = [];
  if (options?.semanticMerge !== false) {
    extensions.push({
      name: SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME,
      version: SEMANTIC_MERGE_PROTOCOL_VERSION,
    });
  }
  if (options?.rehearsal) {
    extensions.push({
      name: "rehearsal",
      version: 1,
    });
  }
  return {
    type: "hello",
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: PROJECT_ID,
    sessionId,
    lastServerSequence: 0,
    ...(extensions.length > 0 ? { extensions } : {}),
  };
}

export function createPhase12GatewayPeer(id: string) {
  const serialized: string[] = [];
  const peer: CollaborationGatewayPeer = {
    id,
    async send(frame) {
      serialized.push(frame);
    },
    async close() {},
  };
  return {
    peer,
    serialized,
    frames: () =>
      serialized.map((item) => JSON.parse(item) as CollaborationFrame),
    semanticMergeFrames: () =>
      serialized
        .map((item) => JSON.parse(item) as CollaborationFrame)
        .filter((frame) => frame.type === "semanticMerge")
        .map((frame) => (frame.type === "semanticMerge" ? frame.frame : null))
        .filter((frame): frame is NonNullable<typeof frame> => frame !== null),
  };
}

export function phase12SemanticPayload(
  overrides: Partial<SemanticMergeOperationPayload> & {
    entityId: string;
    measureId: string;
  }
): SemanticMergeOperationPayload {
  const { entityId, measureId, ...rest } = overrides;
  return {
    domain: "note",
    mutation: "update",
    valueFingerprint: `fp:${entityId}`,
    stableIdentity: entityId,
    ...rest,
    entityId,
    measureId,
  };
}

export function phase12NoteOperation(input: {
  sequence: number;
  actorId?: typeof ACTOR_A | typeof ACTOR_B;
  scope?: typeof NOTE_SCOPE_A;
  semantic?: SemanticMergeOperationPayload;
  baseRevision?: number;
}) {
  const actorId = input.actorId ?? ACTOR_A;
  const base = operation({
    sequence: input.sequence,
    baseRevision: input.baseRevision ?? 1,
    scope: input.scope ?? NOTE_SCOPE_A,
  });
  return createCollaborationOperation({
    ...base,
    actorId,
    vectorClock: { [String(actorId)]: input.sequence },
    payload: {
      semantic: input.semantic ?? phase12SemanticPayload({
        entityId: "note-a",
        measureId: "measure-1",
      }),
    },
  });
}

export function phase12StructuralOperation(input: {
  sequence: number;
  actorId?: typeof ACTOR_A | typeof ACTOR_B;
  entityId?: string;
  measureId?: string;
  baseRevision?: number;
}) {
  const actorId = input.actorId ?? ACTOR_A;
  const entityId = input.entityId ?? "inst-a";
  const measureId = input.measureId ?? "measure-1";
  const base = operation({
    sequence: input.sequence,
    baseRevision: input.baseRevision ?? 1,
  });
  return createCollaborationOperation({
    ...base,
    actorId,
    vectorClock: { [String(actorId)]: input.sequence },
    scope: {
      kind: "topology",
      entityIds: [entityId],
      measureIds: [measureId],
      mutation: "structural",
    },
    payload: {
      semantic: {
        domain: "topology",
        mutation: "structural",
        entityId,
        measureId,
        valueFingerprint: `topo:${entityId}`,
        stableIdentity: entityId,
      },
    },
  });
}

export function phase12DisjointOperation(input: {
  sequence: number;
  actorId?: typeof ACTOR_A | typeof ACTOR_B;
  entityId: string;
  measureId: string;
}) {
  return phase12NoteOperation({
    sequence: input.sequence,
    actorId: input.actorId,
    scope: {
      kind: "note",
      entityIds: [input.entityId],
      measureIds: [input.measureId],
      mutation: "update",
    },
    semantic: phase12SemanticPayload({
      entityId: input.entityId,
      measureId: input.measureId,
    }),
  });
}

export async function phase12BuildMergeSnapshots(
  repository: CollaborationDurableRepository,
  input: {
    project: DurableCollaborationProject;
    operation: CollaborationOperation;
  }
) {
  const project = await repository.getProject(input.project.id);
  if (!project) {
    return {
      ok: false as const,
      error: {
        code: "PROJECT_NOT_FOUND" as const,
        retryable: false,
        message: "Project not found for merge snapshots",
      },
    };
  }
  const records = await repository.listOperationsAfter(project.id, 0, 10_000);
  const footprints = records.flatMap((record) =>
    extractSemanticOperationFootprints(record.operation)
  );
  return {
    ok: true as const,
    value: {
      head: {
        revision: project.headRevision,
        fingerprint: project.headFingerprint,
        footprints,
      } satisfies SemanticMergeBranchSnapshot,
      base: {
        revision: input.operation.baseRevision,
        fingerprint: PHASE12_BASE_FP,
        footprints: [],
      } satisfies SemanticMergeBranchSnapshot,
    },
  };
}

const SERVER_MERGE_FILES = [
  "service.ts",
  "repository.ts",
  "sequencerIntegration.ts",
  "reviewSurface.ts",
  "audit.ts",
  "gatewayExtension.ts",
  "index.ts",
] as const;

const CLIENT_MERGE_FILES = [
  "protocol.ts",
  "threeWayMerge.ts",
  "manualResolution.ts",
  "structuralMerge.ts",
  "topologyMerge.ts",
  "anchorRemap.ts",
  "operationFootprint.ts",
  "normalization.ts",
] as const;

export function phase12Source(relative: string): string {
  return readFileSync(path.join(ROOT, relative), "utf8");
}

export const PHASE12_SERVER_MERGE_SOURCES = SERVER_MERGE_FILES.map((file) =>
  phase12Source(`src/server/collaboration/semanticMerge/${file}`)
).join("\n");

export const PHASE12_CLIENT_MERGE_SOURCES = CLIENT_MERGE_FILES.map((file) =>
  phase12Source(`src/lib/collaboration/semanticMerge/${file}`)
).join("\n");

export const PHASE12_FOCUS_FILES = [
  "src/lib/collaboration/__tests__/phase121SemanticMergeModel.test.ts",
  "src/lib/collaboration/__tests__/phase122SemanticMergeEngine.test.ts",
  "src/lib/collaboration/__tests__/phase123StructuralTopologyMerge.test.ts",
  "src/server/collaboration/__tests__/phase124ServerSemanticMerge.test.ts",
  "src/server/collaboration/__tests__/phase125SemanticMergeIntegrationGate.test.ts",
  "src/server/collaboration/__tests__/phase125SemanticMergeStressGate.test.ts",
] as const;

export function countTestsInFile(relative: string): number {
  return (phase12Source(relative).match(/\bit\(/g) ?? []).length;
}

export type Phase12SemanticMergeHarness = Awaited<
  ReturnType<typeof createPhase12SemanticMergeHarness>
>;

export async function createPhase12SemanticMergeHarness(input?: {
  withIntegrity?: boolean;
  withRehearsal?: boolean;
  nodeId?: string;
  semanticMergeEnabled?: boolean;
}) {
  const integrity =
    input?.withIntegrity === false
      ? undefined
      : await createTestOperationIntegrityService("phase12-key", PHASE12_NOW);
  const repositoryHarness = createInMemoryCollaborationDurableRepository({
    integrity,
  });
  const command = commandBridgeFixture();
  const initialRevision = command.state.editRevision;
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const owner = phase12Principal("owner");
  const editor = phase12Principal("editor");
  const commenter = phase12Principal("commenter");
  const viewer = phase12Principal("viewer");

  const projectCreated = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 12.5 Gate",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: PHASE12_NOW,
    auditEventId: phase12Audit(1),
  });
  if (!projectCreated.ok) throw new Error(projectCreated.error.message);

  for (const [member, role, index] of [
    [editor, "editor", 2],
    [commenter, "commenter", 3],
    [viewer, "viewer", 4],
  ] as const) {
    const upserted = await repositoryHarness.repository.upsertMember({
      member: {
        projectId: PROJECT_ID,
        accountId: member.accountId,
        actorId: member.actorId,
        displayName: member.displayName,
        role,
        joinedAtUnixMs: PHASE12_NOW,
        updatedAtUnixMs: PHASE12_NOW,
      },
      auditEvent: {
        id: phase12Audit(index),
        projectId: PROJECT_ID,
        actorAccountId: owner.accountId,
        action: "member.role_changed",
        occurredAtUnixMs: PHASE12_NOW,
        targetId: String(member.accountId),
        metadata: { role },
      },
    });
    if (!upserted.ok) throw new Error(upserted.error.message);
  }

  const projection = createHeadlessCommandBusCollaborationProjection({
    projects: [{ projectId: PROJECT_ID, state: command.state }],
    registry: command.registry,
    contextFor: ({ state }) => ({
      ...command.context,
      currentRevision: state.editRevision,
    }),
  });
  const mergeService = createServerSemanticMergeService({
    repository: repositoryHarness.repository,
    projection,
  });
  const buildMergeSnapshots = (request: {
    project: DurableCollaborationProject;
    operation: CollaborationOperation;
  }) =>
    phase12BuildMergeSnapshots(repositoryHarness.repository, request);
  const sequencer = createAuthoritativeCollaborationSequencer({
    repository: repositoryHarness.repository,
    projection,
    mergeService,
    buildMergeSnapshots,
    semanticMergeEnabled: input?.semanticMergeEnabled ?? true,
  });
  const semanticMergeExtension = createSemanticMergeGatewayExtension({
    service: mergeService,
  });
  const authentication = createInMemoryCollaborationAuthenticationProvider([
    { credential: { scheme: "bearer", value: "phase12-token-owner" }, principal: owner },
    { credential: { scheme: "bearer", value: "phase12-token-editor" }, principal: editor },
    {
      credential: { scheme: "bearer", value: "phase12-token-commenter" },
      principal: commenter,
    },
    { credential: { scheme: "bearer", value: "phase12-token-viewer" }, principal: viewer },
  ]);
  const fanoutRegistry = createInMemoryCollaborationFanoutRegistry();
  const fanout = fanoutRegistry.createBus(input?.nodeId ?? "phase12-node-a");

  let rehearsalExtension = undefined;
  let sessionService = undefined;
  if (input?.withRehearsal) {
    const sessionStore = createInMemoryRehearsalSessionStore();
    const leaseStore = createInMemoryRehearsalConductorLeaseStore();
    const ephemeralStore = createInMemoryRehearsalEphemeralStore();
    const monotonic = createFakeCollaborationMonotonicClock(1_000);
    sessionService = createRehearsalSessionService({
      repository: repositoryHarness.repository,
      sessionStore,
      leaseStore,
      leasePolicy: { allowEditorRequest: true, ttlMs: 30_000 },
    });
    rehearsalExtension = createRehearsalGatewayExtension({
      sessionService,
      monotonicClock: monotonic,
      ephemeralStore,
    });
    const sessionCreated = await sessionService.createSession({
      principal: owner,
      session: phase11SessionInput(),
      nowUnixMs: PHASE12_NOW,
    });
    if (!sessionCreated.ok) throw new Error(sessionCreated.error.message);
    const lease = await leaseStore.get(PROJECT_ID);
    if (!lease) throw new Error("conductor lease missing");
    await persistRehearsalEpochSnapshot({
      projectId: PROJECT_ID,
      record: sessionCreated.value,
      leaseGeneration: lease.generation,
      ephemeralStore,
    });
  }

  const gateway = createCollaborationRealtimeGateway({
    authentication,
    repository: repositoryHarness.repository,
    sequencer,
    fanout,
    semanticMergeExtension,
    rehearsalExtension,
  });

  return {
    repositoryHarness,
    command,
    initialRevision,
    projection,
    mergeService,
    sequencer,
    authentication,
    gateway,
    fanoutRegistry,
    fanout,
    semanticMergeExtension,
    rehearsalExtension,
    sessionService,
    owner,
    editor,
    commenter,
    viewer,
    ownerCredential: { scheme: "bearer" as const, value: "phase12-token-owner" },
    editorCredential: { scheme: "bearer" as const, value: "phase12-token-editor" },
    commenterCredential: {
      scheme: "bearer" as const,
      value: "phase12-token-commenter",
    },
    viewerCredential: { scheme: "bearer" as const, value: "phase12-token-viewer" },
    helloA: phase12Hello(SESSION_A, { rehearsal: input?.withRehearsal }),
    helloB: phase12Hello(SESSION_B, { rehearsal: input?.withRehearsal }),
  };
}

export async function createPhase12TwoNodeSemanticMergeHarness() {
  const sharedRegistry = createInMemoryCollaborationFanoutRegistry();
  const base = await createPhase12SemanticMergeHarness({ nodeId: "phase12-node-a" });
  const fanoutA = sharedRegistry.createBus("phase12-node-a");
  const fanoutB = sharedRegistry.createBus("phase12-node-b");
  const gatewayA = createCollaborationRealtimeGateway({
    authentication: base.authentication,
    repository: base.repositoryHarness.repository,
    sequencer: base.sequencer,
    fanout: fanoutA,
    semanticMergeExtension: base.semanticMergeExtension,
  });
  const gatewayB = createCollaborationRealtimeGateway({
    authentication: base.authentication,
    repository: base.repositoryHarness.repository,
    sequencer: base.sequencer,
    fanout: fanoutB,
    semanticMergeExtension: base.semanticMergeExtension,
  });
  const coordinator = createCollaborationFanoutDeliveryCoordinator({
    originNodeId: "phase12-node-a",
    repository: base.repositoryHarness.repository,
    maxFrameBytes: 1024 * 1024,
    deliverSerializedFrame: async () => {},
  });
  return {
    ...base,
    sharedRegistry,
    fanoutA,
    fanoutB,
    gatewayA,
    gatewayB,
    coordinator,
  };
}

export async function phase12OpenPeer(
  harness: Phase12SemanticMergeHarness,
  input: {
    peerId: string;
    gateway?: Phase12SemanticMergeHarness["gateway"];
    credential?: { scheme: "bearer"; value: string };
    sessionId?: CollaborationSessionId;
    semanticMerge?: boolean;
  }
) {
  const peer = createPhase12GatewayPeer(input.peerId);
  const gateway = input.gateway ?? harness.gateway;
  const opened = await gateway.open({
    peer: peer.peer,
    credential: input.credential ?? harness.ownerCredential,
    hello: phase12Hello(input.sessionId ?? SESSION_A, {
      semanticMerge: input.semanticMerge !== false,
      rehearsal: harness.sessionService !== undefined,
    }),
    nowUnixMs: PHASE12_NOW,
    auditEventId: phase12Audit(500 + input.peerId.length),
  });
  return { peer, opened, gateway };
}

export async function phase12ReceiveOperation(
  harness: Phase12SemanticMergeHarness,
  input: {
    gateway?: Phase12SemanticMergeHarness["gateway"];
    sessionId?: CollaborationSessionId;
    operation: CollaborationOperation;
    nowOffsetMs?: number;
    auditIndex?: number;
  }
) {
  const gateway = input.gateway ?? harness.gateway;
  return gateway.receive({
    projectId: PROJECT_ID,
    sessionId: input.sessionId ?? SESSION_A,
    serializedFrame: serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: input.operation,
    }),
    nowUnixMs: PHASE12_NOW + (input.nowOffsetMs ?? 0),
    auditEventId: phase12Audit(input.auditIndex ?? 600 + (input.nowOffsetMs ?? 0)),
  });
}

export async function phase12ReceiveSemanticMerge(
  harness: Phase12SemanticMergeHarness,
  input: {
    gateway?: Phase12SemanticMergeHarness["gateway"];
    sessionId?: CollaborationSessionId;
    frame: Record<string, unknown>;
    nowOffsetMs?: number;
  }
) {
  const gateway = input.gateway ?? harness.gateway;
  return gateway.receive({
    projectId: PROJECT_ID,
    sessionId: input.sessionId ?? SESSION_A,
    serializedFrame: serializeCollaborationFrame(
      createCollaborationSemanticMergeWrapperFrame({
        projectId: PROJECT_ID,
        sessionId: input.sessionId ?? SESSION_A,
        frame: input.frame as never,
      })
    ),
    nowUnixMs: PHASE12_NOW + (input.nowOffsetMs ?? 0),
    auditEventId: phase12Audit(700 + (input.nowOffsetMs ?? 0)),
  });
}

export function phase12NegotiatedExtension() {
  return negotiateSemanticMergeProtocolExtension([
    { name: SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME, version: 1 },
  ]);
}

export { NOTE_SCOPE_A, NOTE_SCOPE_B, PHASE11_REHEARSAL_SESSION_ID, PHASE11_FINGERPRINTS, PROJECT_ID, SESSION_A, SESSION_B };
