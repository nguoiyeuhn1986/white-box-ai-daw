/**
 * Phase 11.5 — Rehearsal protocol extension and gateway wiring gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase115RehearsalProtocolGateway.test.ts
 */

import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  buildCollaborationBootstrapSnapshot,
  createCollaborationRehearsalWrapperFrame,
  negotiateRehearsalProtocolExtension,
  parseCollaborationFrame,
  parseCollaborationRehearsalWrapperFrame,
  parseRehearsalProtocolInnerFrame,
  REHEARSAL_PROTOCOL_EXTENSION_NAME,
  REHEARSAL_PROTOCOL_VERSION,
  rehearsalProtocolFrameContainsCredentials,
  serializeCollaborationFrame,
  asRehearsalSessionId,
  validateCollaborationRehearsalWrapperFrame,
  type CollaborationFrame,
  type CollaborationHelloFrame,
  asCollaborationActorId,
} from "@/lib/collaboration";
import {
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  operation,
  commandBridgeFixture,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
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
  createRehearsalSessionService,
  rehearsalGatewayFrameIsFanoutEligible,
  type CollaborationGatewayPeer,
  type AuthenticatedCollaborationPrincipal,
} from "@/server/collaboration";

const NOW = 1_882_000_000_000;
const REHEARSAL_SESSION_ID = "phase115-rehearsal-session";
const EPOCH_ID = "phase115-epoch";
const MEASURE_ID = "measure-1" as MeasureId;
const ACCOUNT = asCollaborationAccountId("phase115-account");
const ACTOR = asCollaborationActorId("phase115-actor");

function audit(index: number) {
  return asCollaborationAuditEventId(`phase115-audit-${index}`);
}

function principal(): AuthenticatedCollaborationPrincipal {
  return {
    accountId: ACCOUNT,
    actorId: ACTOR,
    authSessionId: asCollaborationAuthSessionId("phase115-auth"),
    displayName: "Phase 115",
    authenticatedAtUnixMs: NOW - 1_000,
    expiresAtUnixMs: NOW + 3_600_000,
  };
}

function createPeer(id: string) {
  const sent: string[] = [];
  const peer: CollaborationGatewayPeer = {
    id,
    async send(frame) {
      sent.push(frame);
    },
    async close() {},
  };
  return {
    peer,
    sent,
    frames: () => sent.map((item) => JSON.parse(item) as CollaborationFrame),
  };
}

function hello(
  sessionId: string,
  extensions?: CollaborationHelloFrame["extensions"]
): CollaborationHelloFrame {
  return {
    type: "hello",
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: PROJECT_ID,
    sessionId: sessionId as never,
    lastServerSequence: 0,
    ...(extensions ? { extensions } : {}),
  };
}

function rehearsalWrapper(
  sessionId: string,
  frame: Record<string, unknown>
) {
  return createCollaborationRehearsalWrapperFrame({
    projectId: PROJECT_ID,
    sessionId: sessionId as never,
    frame: frame as never,
  });
}

async function gatewayFixture(input?: { withRehearsal?: boolean }) {
  const repositoryHarness = createInMemoryCollaborationDurableRepository();
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const owner = principal();
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 11.5",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: NOW,
    auditEventId: audit(1),
  });
  if (!created.ok) throw new Error(created.error.message);

  const sessionStore = createInMemoryRehearsalSessionStore();
  const leaseStore = createInMemoryRehearsalConductorLeaseStore();
  const sessionService = createRehearsalSessionService({
    repository: repositoryHarness.repository,
    sessionStore,
    leaseStore,
  });
  await sessionService.createSession({
    principal: owner,
    session: {
      sessionId: REHEARSAL_SESSION_ID,
      epochId: EPOCH_ID,
      projectId: PROJECT_ID,
      pinnedSourceRevision: 1,
      scoreFingerprint: "score-fp-abcdef12",
      playbackProjectionFingerprint: "projection-fp-abcdef12",
      tempoMapFingerprint: "tempo-fp-abcdef12",
      musicalAnchor: {
        measureId: MEASURE_ID,
        position: { numerator: 0, denominator: 1 },
      },
      updatedAtUnixMs: NOW,
    },
    nowUnixMs: NOW,
  });
  await sessionService.grantConductor({
    principal: owner,
    projectId: PROJECT_ID,
    sessionId: REHEARSAL_SESSION_ID,
    conductorActorId: owner.actorId,
    nowUnixMs: NOW,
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
    {
      credential: { scheme: "bearer", value: "phase115-token" },
      principal: owner,
    },
  ]);
  const fanoutRegistry = createInMemoryCollaborationFanoutRegistry();
  const fanout = fanoutRegistry.createBus("phase115-node");
  const monotonic = createFakeCollaborationMonotonicClock(1_000);
  const ephemeralStore = createInMemoryRehearsalEphemeralStore();
  const rehearsalExtension =
    input?.withRehearsal === false
      ? undefined
      : createRehearsalGatewayExtension({
          sessionService,
          monotonicClock: monotonic,
          ephemeralStore,
        });
  const gateway = createCollaborationRealtimeGateway({
    authentication,
    repository: repositoryHarness.repository,
    sequencer,
    fanout,
    rehearsalExtension,
  });

  return {
    gateway,
    owner,
    sessionService,
    fanoutRegistry,
    rehearsalExtension,
  };
}

describe("Phase 11.5 — rehearsal protocol extension and gateway wiring", () => {
  it("1. Keeps hello frames without extensions v1 compatible", () => {
    const frame: CollaborationFrame = hello(SESSION_A);
    const parsed = parseCollaborationFrame(serializeCollaborationFrame(frame));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.frame.type).toBe("hello");
      expect("extensions" in parsed.frame).toBe(false);
    }
  });

  it("2. Parses hello frames that advertise the rehearsal extension", () => {
    const frame: CollaborationFrame = hello(SESSION_A, [
      { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
    ]);
    const parsed = parseCollaborationFrame(serializeCollaborationFrame(frame));
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.frame.type === "hello") {
      expect(parsed.frame.extensions?.[0]?.name).toBe("rehearsal");
    }
  });

  it("3. Rejects unsupported rehearsal protocol versions during negotiation", () => {
    const negotiated = negotiateRehearsalProtocolExtension([
      { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: 99 },
    ]);
    expect(negotiated.ok).toBe(false);
  });

  it("4. Round trips rehearsal wrapper frames through the collaboration parser", () => {
    const wrapper = rehearsalWrapper(SESSION_A, {
      type: "join",
      rehearsalSessionId: REHEARSAL_SESSION_ID,
      participantId: "participant-a",
    });
    const parsed = parseCollaborationFrame(serializeCollaborationFrame(wrapper));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.frame.type).toBe("rehearsal");
  });

  it("5. Rejects unknown rehearsal inner frame types", () => {
    const parsed = parseRehearsalProtocolInnerFrame({
      type: "mystery",
      rehearsalSessionId: REHEARSAL_SESSION_ID,
    });
    expect(parsed.ok).toBe(false);
  });

  it("6. Enforces max bytes on rehearsal wrapper parsing", () => {
    const parsed = parseCollaborationRehearsalWrapperFrame(
      JSON.stringify({
        type: "rehearsal",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        rehearsalProtocolVersion: REHEARSAL_PROTOCOL_VERSION,
        frame: {
          type: "join",
          rehearsalSessionId: REHEARSAL_SESSION_ID,
          participantId: "x",
        },
      }),
      32
    );
    expect(parsed.ok).toBe(false);
  });

  it("7. Rejects rehearsal wrapper project scope mismatch", () => {
    const wrapper = createCollaborationRehearsalWrapperFrame({
      projectId: "other-project" as never,
      sessionId: SESSION_A as never,
      frame: {
        type: "join",
        rehearsalSessionId: asRehearsalSessionId(REHEARSAL_SESSION_ID),
        participantId: "participant-a",
      },
    });
    const validated = validateCollaborationRehearsalWrapperFrame(wrapper, {
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
    });
    expect(validated.ok).toBe(false);
  });

  it("8. Rejects rehearsal wrapper session scope mismatch at gateway receive", async () => {
    const fx = await gatewayFixture();
    const peer = createPeer("phase115-peer-a");
    const opened = await fx.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(2),
    });
    expect(opened.ok).toBe(true);
    const wrapper = rehearsalWrapper(SESSION_B, {
      type: "clockPing",
      rehearsalSessionId: REHEARSAL_SESSION_ID,
      clientOriginatedAtMs: 100,
    });
    const received = await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame(wrapper),
      nowUnixMs: NOW + 1,
      auditEventId: audit(3),
    });
    expect(received.ok).toBe(false);
  });

  it("9. Rejects rehearsal frames that embed credential content", () => {
    const serialized = JSON.stringify({
      type: "readiness",
      rehearsalSessionId: REHEARSAL_SESSION_ID,
      ready: true,
      authorization: "Bearer secret",
    });
    expect(rehearsalProtocolFrameContainsCredentials(serialized)).toBe(true);
    const parsed = parseRehearsalProtocolInnerFrame(JSON.parse(serialized));
    expect(parsed.ok).toBe(false);
  });

  it("10. Does not deliver rehearsal frames to peers without the extension", async () => {
    const fx = await gatewayFixture();
    const rehearsalPeer = createPeer("rehearsal-peer");
    const plainPeer = createPeer("plain-peer");
    await fx.gateway.open({
      peer: rehearsalPeer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(4),
    });
    await fx.gateway.open({
      peer: plainPeer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_B),
      nowUnixMs: NOW,
      auditEventId: audit(5),
    });
    const wrapper = rehearsalWrapper(SESSION_A, {
      type: "clockPing",
      rehearsalSessionId: REHEARSAL_SESSION_ID,
      clientOriginatedAtMs: 250,
    });
    await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame(wrapper),
      nowUnixMs: NOW + 1,
      auditEventId: audit(6),
    });
    expect(
      plainPeer.frames().some((frame) => frame.type === "rehearsal")
    ).toBe(false);
    expect(
      rehearsalPeer.frames().some((frame) => frame.type === "rehearsal")
    ).toBe(true);
  });

  it("11. Answers clockPing with an authoritative clockPong sequence", async () => {
    const fx = await gatewayFixture();
    const peer = createPeer("clock-peer");
    await fx.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(7),
    });
    await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame(
        rehearsalWrapper(SESSION_A, {
          type: "clockPing",
          rehearsalSessionId: REHEARSAL_SESSION_ID,
          clientOriginatedAtMs: 500,
        })
      ),
      nowUnixMs: NOW + 1,
      auditEventId: audit(8),
    });
    const pong = peer
      .frames()
      .filter((frame) => frame.type === "rehearsal")
      .map((frame) => (frame.type === "rehearsal" ? frame.frame : null))
      .find((frame) => frame?.type === "clockPong");
    expect(pong?.serverSequence).toBe(1);
  });

  it("12. Routes readiness frames through the rehearsal session service", async () => {
    const fx = await gatewayFixture();
    const peer = createPeer("ready-peer");
    await fx.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(9),
    });
    await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame(
        rehearsalWrapper(SESSION_A, {
          type: "readiness",
          rehearsalSessionId: REHEARSAL_SESSION_ID,
          ready: true,
          deviceLatencyMs: 8,
        })
      ),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    const session = await fx.sessionService.getSession({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: REHEARSAL_SESSION_ID,
      nowUnixMs: NOW + 2,
    });
    expect(session.ok).toBe(true);
    if (session.ok) {
      expect(session.value.session.participants).toHaveLength(1);
    }
  });

  it("13. Confirms control requests only after authoritative session transition", async () => {
    const fx = await gatewayFixture();
    const peer = createPeer("control-peer");
    await fx.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(11),
    });
    await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame(
        rehearsalWrapper(SESSION_A, {
          type: "controlRequest",
          rehearsalSessionId: REHEARSAL_SESSION_ID,
          commandId: "phase115-cmd-1",
          controlSequence: 1,
          leaseGeneration: 1,
          kind: "arm",
        })
      ),
      nowUnixMs: NOW + 1,
      auditEventId: audit(12),
    });
    const innerTypes = peer
      .frames()
      .filter((frame) => frame.type === "rehearsal")
      .map((frame) => (frame.type === "rehearsal" ? frame.frame.type : ""));
    expect(innerTypes).toContain("controlConfirmed");
    expect(innerTypes).toContain("transportState");
    expect(innerTypes).toContain("epochAnchor");
  });

  it("14. Returns exact control request retries idempotently through the gateway", async () => {
    const fx = await gatewayFixture();
    const peer = createPeer("retry-peer");
    await fx.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(13),
    });
    const wrapper = rehearsalWrapper(SESSION_A, {
      type: "controlRequest",
      rehearsalSessionId: REHEARSAL_SESSION_ID,
      commandId: "phase115-cmd-retry",
      controlSequence: 1,
      leaseGeneration: 1,
      kind: "pause",
    });
    await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame(wrapper),
      nowUnixMs: NOW + 1,
      auditEventId: audit(14),
    });
    await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame(wrapper),
      nowUnixMs: NOW + 2,
      auditEventId: audit(15),
    });
    const confirmed = peer
      .frames()
      .filter(
        (frame) =>
          frame.type === "rehearsal" && frame.frame.type === "controlConfirmed"
      );
    expect(confirmed.length).toBeGreaterThanOrEqual(2);
    if (confirmed[1]?.type === "rehearsal" && confirmed[1].frame.type === "controlConfirmed") {
      expect(confirmed[1].frame.duplicate).toBe(true);
    }
  });

  it("15. Keeps fan-out limited to confirmed collaboration frame kinds", async () => {
    const fx = await gatewayFixture();
    const peer = createPeer("fanout-peer");
    await fx.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(16),
    });
    const request = rehearsalWrapper(SESSION_A, {
      type: "controlRequest",
      rehearsalSessionId: REHEARSAL_SESSION_ID,
      commandId: "phase115-cmd-fanout",
      controlSequence: 1,
      leaseGeneration: 1,
      kind: "start",
    });
    expect(rehearsalGatewayFrameIsFanoutEligible(request)).toBe(false);
    await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame(request),
      nowUnixMs: NOW + 1,
      auditEventId: audit(17),
    });
    expect(
      fx.fanoutRegistry.publishedEvents().some((event) =>
        event.serializedFrame.includes('"type":"rehearsal"')
      )
    ).toBe(false);
  });

  it("16. Leaves operation frame handling unchanged with rehearsal enabled", async () => {
    const fx = await gatewayFixture();
    const peer = createPeer("operation-peer");
    await fx.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(18),
    });
    const edit = operation({
      actorId: fx.owner.actorId,
      sessionId: SESSION_A as never,
    });
    const result = await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: edit,
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(19),
    });
    expect(result.ok).toBe(true);
    expect(peer.frames().some((frame) => frame.type === "ack")).toBe(true);
  });

  it("17. Leaves presence frame handling unchanged with rehearsal enabled", async () => {
    const fx = await gatewayFixture();
    const peer = createPeer("presence-peer");
    await fx.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    const result = await fx.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A as never,
      serializedFrame: serializeCollaborationFrame({
        type: "presence",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        presence: {
          actorId: fx.owner.actorId,
          sessionId: SESSION_A as never,
          displayName: "Phase 115",
          color: "#3366ff",
          surface: "fullScore",
          selection: {
            noteIds: [],
            measureIds: [],
            staffIds: [],
          },
          heartbeatAtUnixMs: NOW + 1,
          expiresAtUnixMs: NOW + 10_001,
        },
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(21),
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value?.type).toBe("presence");
  });

  it("18. Sends welcome acceptedExtensions after rehearsal hello negotiation", async () => {
    const fx = await gatewayFixture();
    const peer = createPeer("welcome-peer");
    const opened = await fx.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase115-token" },
      hello: hello(SESSION_A, [
        { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
      ]),
      nowUnixMs: NOW,
      auditEventId: audit(22),
    });
    expect(opened.ok).toBe(true);
    const welcome = peer.frames().find((frame) => frame.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type === "welcome") {
      expect(welcome.acceptedExtensions?.[0]?.name).toBe("rehearsal");
    }
  });
});
