/**
 * Phase 11.10 — Synchronized rehearsal integration harness.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import {
  COLLABORATION_PROTOCOL_VERSION,
  buildCollaborationBootstrapSnapshot,
  createCollaborationRehearsalWrapperFrame,
  createFakeRehearsalMonotonicClock,
  createRehearsalClientController,
  createRehearsalLatencyEstimator,
  REHEARSAL_PROTOCOL_EXTENSION_NAME,
  REHEARSAL_PROTOCOL_VERSION,
  serializeCollaborationFrame,
  asRehearsalSessionId,
  type CollaborationFrame,
  type CollaborationHelloFrame,
  type CollaborationSessionId,
  asCollaborationActorId,
} from "@/lib/collaboration";
import {
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  commandBridgeFixture,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  computePlaybackTempoMapFingerprint,
  createFakeMonotonicClock,
  createMockPlaybackAudioBackend,
  createRehearsalPlaybackBridge,
  type RehearsalPlaybackStack,
} from "@/lib/playback";
import {
  buildInterpretationStack,
  buildMigratedFixture,
  playbackInput,
} from "@/lib/playback/__tests__/phase610IntegrationHarness";
import type { MeasureId } from "@/types/orchestralScore";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  createAuthoritativeCollaborationSequencer,
  createCollaborationRealtimeGateway,
  createDurableCollaborationProject,
  createFakeCollaborationMonotonicClock,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationAuthenticationProvider,
  createInMemoryCollaborationDurableRepository,
  createInMemoryCollaborationFanoutRegistry,
  createInMemoryRehearsalConductorLeaseStore,
  createInMemoryRehearsalEphemeralStore,
  createInMemoryRehearsalSessionStore,
  createRehearsalGatewayExtension,
  createRehearsalObservability,
  createRehearsalSecurityCoordinator,
  createRehearsalSessionService,
  persistRehearsalEpochSnapshot,
  asRehearsalTransportCommandId,
  type AuthenticatedCollaborationPrincipal,
  type CollaborationGatewayPeer,
  type RehearsalTransportControlCommand,
} from "@/server/collaboration";

export const PHASE11_NOW = 1_884_500_000_000;
export const PHASE11_REHEARSAL_SESSION_ID = "phase11-rehearsal-session";
export const PHASE11_EPOCH_ID = "phase11-epoch";
export const PHASE11_MEASURE_ID = "measure-1" as MeasureId;
export const PHASE11_PARTICIPANT_ID = "phase11-participant";

export const PHASE11_FINGERPRINTS = Object.freeze({
  score: "score-fp-abcdef12",
  projection: "projection-fp-abcdef12",
  tempo: "tempo-fp-abcdef12",
});

const ACCOUNT_OWNER = asCollaborationAccountId("phase11-owner-account");
const ACCOUNT_EDITOR = asCollaborationAccountId("phase11-editor-account");
const ACCOUNT_COMMENTER = asCollaborationAccountId("phase11-commenter-account");
const ACCOUNT_VIEWER = asCollaborationAccountId("phase11-viewer-account");

export const PHASE11_ACTOR_OWNER = asCollaborationActorId("phase11-owner");
export const PHASE11_ACTOR_EDITOR = asCollaborationActorId("phase11-editor");
export const PHASE11_ACTOR_COMMENTER = asCollaborationActorId("phase11-commenter");
export const PHASE11_ACTOR_VIEWER = asCollaborationActorId("phase11-viewer");

const ROOT = process.cwd();

export function phase11Audit(index: number) {
  return asCollaborationAuditEventId(`phase11-gate-audit-${index}`);
}

export function phase11Principal(
  role: "owner" | "editor" | "commenter" | "viewer"
): AuthenticatedCollaborationPrincipal {
  const table = {
    owner: [ACCOUNT_OWNER, PHASE11_ACTOR_OWNER, "owner"],
    editor: [ACCOUNT_EDITOR, PHASE11_ACTOR_EDITOR, "editor"],
    commenter: [ACCOUNT_COMMENTER, PHASE11_ACTOR_COMMENTER, "commenter"],
    viewer: [ACCOUNT_VIEWER, PHASE11_ACTOR_VIEWER, "viewer"],
  } as const;
  const [accountId, actorId, suffix] = table[role];
  return {
    accountId,
    actorId,
    authSessionId: asCollaborationAuthSessionId(`phase11-auth-${suffix}`),
    displayName: `Phase 11 ${suffix}`,
    authenticatedAtUnixMs: PHASE11_NOW - 1_000,
    expiresAtUnixMs: PHASE11_NOW + 3_600_000,
  };
}

export function phase11SessionInput(overrides?: {
  sessionId?: string;
  pinnedSourceRevision?: number;
}) {
  return {
    sessionId: overrides?.sessionId ?? PHASE11_REHEARSAL_SESSION_ID,
    epochId: PHASE11_EPOCH_ID,
    projectId: PROJECT_ID,
    pinnedSourceRevision: overrides?.pinnedSourceRevision ?? 1,
    scoreFingerprint: PHASE11_FINGERPRINTS.score,
    playbackProjectionFingerprint: PHASE11_FINGERPRINTS.projection,
    tempoMapFingerprint: PHASE11_FINGERPRINTS.tempo,
    musicalAnchor: {
      measureId: PHASE11_MEASURE_ID,
      position: { numerator: 0, denominator: 1 },
    },
    updatedAtUnixMs: PHASE11_NOW,
  };
}

export function phase11TransportCommand(
  sequence: number,
  leaseGeneration: number,
  kind: RehearsalTransportControlCommand["kind"],
  commandSuffix = String(sequence)
): RehearsalTransportControlCommand {
  const base = {
    commandId: asRehearsalTransportCommandId(`phase11-cmd-${commandSuffix}`),
    controlSequence: sequence,
    leaseGeneration,
  };
  switch (kind) {
    case "arm":
      return { ...base, kind: "arm" };
    case "start":
      return { ...base, kind: "start" };
    case "pause":
      return { ...base, kind: "pause" };
    case "resume":
      return { ...base, kind: "resume" };
    case "stop":
      return { ...base, kind: "stop" };
    case "seek":
      return {
        ...base,
        kind: "seek",
        position: {
          measureId: PHASE11_MEASURE_ID,
          position: { numerator: 1, denominator: 2 },
        },
      };
    case "setLoop":
      return {
        ...base,
        kind: "setLoop",
        loopRange: {
          start: {
            measureId: PHASE11_MEASURE_ID,
            position: { numerator: 0, denominator: 1 },
          },
          end: {
            measureId: PHASE11_MEASURE_ID,
            position: { numerator: 1, denominator: 1 },
          },
        },
      };
    case "clearLoop":
      return { ...base, kind: "clearLoop" };
    case "setCountIn":
      return { ...base, kind: "setCountIn", countInMeasures: 2 };
    case "setRate":
      return { ...base, kind: "setRate", playbackRateMultiplier: 1.1 };
    case "endSession":
      return { ...base, kind: "endSession" };
    default:
      return { ...base, kind: "arm" };
  }
}

export function phase11Hello(
  sessionId: CollaborationSessionId,
  withRehearsalExtension = true
): CollaborationHelloFrame {
  return {
    type: "hello",
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: PROJECT_ID,
    sessionId,
    lastServerSequence: 0,
    ...(withRehearsalExtension
      ? {
          extensions: [
            {
              name: REHEARSAL_PROTOCOL_EXTENSION_NAME,
              version: REHEARSAL_PROTOCOL_VERSION,
            },
          ],
        }
      : {}),
  };
}

export function phase11RehearsalWrapper(
  sessionId: CollaborationSessionId,
  frame: Record<string, unknown>
) {
  return createCollaborationRehearsalWrapperFrame({
    projectId: PROJECT_ID,
    sessionId,
    frame: frame as never,
  });
}

export function createPhase11GatewayPeer(id: string) {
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
    rehearsalFrames: () =>
      serialized
        .map((item) => JSON.parse(item) as CollaborationFrame)
        .filter((frame) => frame.type === "rehearsal")
        .map((frame) => (frame.type === "rehearsal" ? frame.frame : null))
        .filter((frame): frame is NonNullable<typeof frame> => frame !== null),
  };
}

export function phase11PlaybackStack(overrides?: {
  projectionFingerprint?: string;
  tempoMapFingerprint?: string;
  sourceRevision?: number;
}): RehearsalPlaybackStack {
  const { migrated, tracks } = buildMigratedFixture();
  const stack = buildInterpretationStack(playbackInput(migrated, tracks));
  const projectionFingerprint =
    overrides?.projectionFingerprint ?? stack.projection.sourceFingerprint;
  const tempoMapFingerprint =
    overrides?.tempoMapFingerprint ??
    computePlaybackTempoMapFingerprint(stack.tempoMap);
  return {
    events: stack.interpretation.events,
    tempoMap: stack.tempoMap,
    topology: stack.topology,
    measureOrder: stack.measureOrder,
    routingTargets: stack.routingTargets,
    sampleResolutions: stack.sampleResolutions,
    projectionFingerprint,
    tempoMapFingerprint,
    sourceRevision: overrides?.sourceRevision ?? stack.projection.sourceRevision,
    scoreFingerprint: PHASE11_FINGERPRINTS.score,
  };
}

export function phase11PlaybackPins(stack: RehearsalPlaybackStack) {
  return {
    sourceRevision: stack.sourceRevision,
    scoreFingerprint: stack.scoreFingerprint,
    playbackProjectionFingerprint: stack.projectionFingerprint,
    tempoMapFingerprint: stack.tempoMapFingerprint,
  };
}

export function phase11StartPosition(stack: RehearsalPlaybackStack) {
  return {
    measureId: stack.measureOrder[0]!,
    position: { numerator: 0, denominator: 1 },
  };
}

export function phase11ClientController(
  clock = createFakeRehearsalMonotonicClock(1_000)
) {
  return createRehearsalClientController({
    clock,
    rehearsalSessionId: asRehearsalSessionId(PHASE11_REHEARSAL_SESSION_ID),
    participantId: PHASE11_PARTICIPANT_ID,
  });
}

export function phase11LatencyEstimator() {
  return createRehearsalLatencyEstimator({
    clock: createFakeRehearsalMonotonicClock(1_000),
  });
}

export function phase11PlaybackBridge(
  stack: RehearsalPlaybackStack,
  clock = createFakeMonotonicClock(0),
  offsetMs = 20
) {
  const backend = createMockPlaybackAudioBackend({ clock });
  return createRehearsalPlaybackBridge({
    stack,
    backend,
    clock,
    clockEstimator: { estimatedOffsetMs: offsetMs },
    pins: phase11PlaybackPins(stack),
    backendPrepared: true,
  });
}

export function phase11Source(relative: string): string {
  return readFileSync(path.join(ROOT, relative), "utf8");
}

const SERVER_REHEARSAL_FILES = [
  "security.ts",
  "recovery.ts",
  "observability.ts",
  "gatewayExtension.ts",
  "sessionService.ts",
  "sessionStore.ts",
  "conductorLease.ts",
  "authoritativeClock.ts",
  "transportEpoch.ts",
] as const;

const CLIENT_REHEARSAL_FILES = [
  "session.ts",
  "types.ts",
  "protocol.ts",
  "clockSync.ts",
  "latencyEstimator.ts",
  "driftCorrection.ts",
  "clientController.ts",
  "surface.ts",
] as const;

export const PHASE11_SERVER_REHEARSAL_SOURCES = SERVER_REHEARSAL_FILES.map(
  (file) => phase11Source(`src/server/collaboration/rehearsal/${file}`)
).join("\n");

export const PHASE11_CLIENT_REHEARSAL_SOURCES = CLIENT_REHEARSAL_FILES.map(
  (file) => phase11Source(`src/lib/collaboration/rehearsal/${file}`)
).join("\n");

export type Phase11RehearsalHarness = Awaited<
  ReturnType<typeof createPhase11RehearsalHarness>
>;

export async function createPhase11RehearsalHarness(input?: {
  withRehearsal?: boolean;
  withSecurity?: boolean;
  withObservability?: boolean;
  withEphemeralStore?: boolean;
  allowEditorRequest?: boolean;
  nodeId?: string;
}) {
  const repositoryHarness = createInMemoryCollaborationDurableRepository();
  const command = commandBridgeFixture();
  const initialRevision = command.state.editRevision;
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const owner = phase11Principal("owner");
  const editor = phase11Principal("editor");
  const commenter = phase11Principal("commenter");
  const viewer = phase11Principal("viewer");

  const projectCreated = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 11.10 Gate",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: PHASE11_NOW,
    auditEventId: phase11Audit(1),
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
        joinedAtUnixMs: PHASE11_NOW,
        updatedAtUnixMs: PHASE11_NOW,
      },
      auditEvent: {
        id: phase11Audit(index),
        projectId: PROJECT_ID,
        actorAccountId: owner.accountId,
        action: "member.role_changed",
        occurredAtUnixMs: PHASE11_NOW,
        targetId: String(member.accountId),
        metadata: { role },
      },
    });
    if (!upserted.ok) throw new Error(upserted.error.message);
  }

  const sessionStore = createInMemoryRehearsalSessionStore();
  const leaseStore = createInMemoryRehearsalConductorLeaseStore();
  const ephemeralStore =
    input?.withEphemeralStore === false
      ? undefined
      : createInMemoryRehearsalEphemeralStore();
  const security =
    input?.withSecurity === false ? undefined : createRehearsalSecurityCoordinator();
  const observability =
    input?.withObservability === false
      ? undefined
      : createRehearsalObservability();
  const sessionService = createRehearsalSessionService({
    repository: repositoryHarness.repository,
    sessionStore,
    leaseStore,
    leasePolicy: {
      allowEditorRequest: input?.allowEditorRequest ?? true,
      ttlMs: 30_000,
    },
  });
  const monotonic = createFakeCollaborationMonotonicClock(1_000);
  const rehearsalExtension =
    input?.withRehearsal === false
      ? undefined
      : createRehearsalGatewayExtension({
          sessionService,
          monotonicClock: monotonic,
          security,
          observability,
          ephemeralStore,
        });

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
  const authentication = createInMemoryCollaborationAuthenticationProvider([
    { credential: { scheme: "bearer", value: "phase11-token-owner" }, principal: owner },
    { credential: { scheme: "bearer", value: "phase11-token-editor" }, principal: editor },
    {
      credential: { scheme: "bearer", value: "phase11-token-commenter" },
      principal: commenter,
    },
    { credential: { scheme: "bearer", value: "phase11-token-viewer" }, principal: viewer },
  ]);
  const fanoutRegistry = createInMemoryCollaborationFanoutRegistry();
  const fanout = fanoutRegistry.createBus(input?.nodeId ?? "phase11-node-a");
  const gateway = createCollaborationRealtimeGateway({
    authentication,
    repository: repositoryHarness.repository,
    sequencer,
    fanout,
    rehearsalExtension,
  });

  const sessionCreated = await sessionService.createSession({
    principal: owner,
    session: phase11SessionInput(),
    nowUnixMs: PHASE11_NOW,
  });
  if (!sessionCreated.ok) throw new Error(sessionCreated.error.message);

  const conductorGranted = await sessionService.grantConductor({
    principal: owner,
    projectId: PROJECT_ID,
    sessionId: PHASE11_REHEARSAL_SESSION_ID,
    conductorActorId: owner.actorId,
    nowUnixMs: PHASE11_NOW,
  });
  if (!conductorGranted.ok) throw new Error(conductorGranted.error.message);

  const lease = await leaseStore.get(PROJECT_ID);
  if (!lease) throw new Error("conductor lease missing");
  if (ephemeralStore) {
    await persistRehearsalEpochSnapshot({
      projectId: PROJECT_ID,
      record: sessionCreated.value,
      leaseGeneration: lease.generation,
      ephemeralStore,
    });
  }

  return {
    repositoryHarness,
    command,
    initialRevision,
    projection,
    sequencer,
    authentication,
    gateway,
    fanoutRegistry,
    fanout,
    owner,
    editor,
    commenter,
    viewer,
    ownerCredential: { scheme: "bearer" as const, value: "phase11-token-owner" },
    editorCredential: { scheme: "bearer" as const, value: "phase11-token-editor" },
    commenterCredential: {
      scheme: "bearer" as const,
      value: "phase11-token-commenter",
    },
    viewerCredential: { scheme: "bearer" as const, value: "phase11-token-viewer" },
    sessionService,
    sessionStore,
    leaseStore,
    ephemeralStore,
    security,
    observability,
    rehearsalExtension,
    monotonic,
    session: sessionCreated.value,
    lease,
    helloA: phase11Hello(SESSION_A),
    helloB: phase11Hello(SESSION_B),
  };
}

export async function createPhase11TwoNodeRehearsalHarness() {
  const sharedRegistry = createInMemoryCollaborationFanoutRegistry();
  const base = await createPhase11RehearsalHarness({ nodeId: "phase11-node-a" });
  const fanoutA = sharedRegistry.createBus("phase11-node-a");
  const fanoutB = sharedRegistry.createBus("phase11-node-b");
  const gatewayA = createCollaborationRealtimeGateway({
    authentication: base.authentication,
    repository: base.repositoryHarness.repository,
    sequencer: base.sequencer,
    fanout: fanoutA,
    rehearsalExtension: base.rehearsalExtension,
  });
  const gatewayB = createCollaborationRealtimeGateway({
    authentication: base.authentication,
    repository: base.repositoryHarness.repository,
    sequencer: base.sequencer,
    fanout: fanoutB,
    rehearsalExtension: base.rehearsalExtension,
  });
  return {
    ...base,
    sharedRegistry,
    fanoutA,
    fanoutB,
    gatewayA,
    gatewayB,
  };
}

export async function phase11OpenPeer(
  harness: Phase11RehearsalHarness,
  input: {
    peerId: string;
    gateway?: Phase11RehearsalHarness["gateway"];
    credential?: { scheme: "bearer"; value: string };
    sessionId?: CollaborationSessionId;
    withRehearsal?: boolean;
  }
) {
  const peer = createPhase11GatewayPeer(input.peerId);
  const gateway = input.gateway ?? harness.gateway;
  const opened = await gateway.open({
    peer: peer.peer,
    credential: input.credential ?? harness.ownerCredential,
    hello: phase11Hello(input.sessionId ?? SESSION_A, input.withRehearsal !== false),
    nowUnixMs: PHASE11_NOW,
    auditEventId: phase11Audit(500 + input.peerId.length),
  });
  return { peer, opened, gateway };
}

export async function phase11ReceiveRehearsal(
  harness: Phase11RehearsalHarness,
  input: {
    gateway?: Phase11RehearsalHarness["gateway"];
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
      phase11RehearsalWrapper(input.sessionId ?? SESSION_A, input.frame)
    ),
    nowUnixMs: PHASE11_NOW + (input.nowOffsetMs ?? 0),
    auditEventId: phase11Audit(600 + (input.nowOffsetMs ?? 0)),
  });
}

export function phase11ControlRequest(
  leaseGeneration: number,
  sequence: number,
  kind: string,
  commandId = `phase11-gw-cmd-${sequence}`
) {
  return {
    type: "controlRequest" as const,
    rehearsalSessionId: PHASE11_REHEARSAL_SESSION_ID,
    commandId,
    controlSequence: sequence,
    leaseGeneration,
    kind,
  };
}
