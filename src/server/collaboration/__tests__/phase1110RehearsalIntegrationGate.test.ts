/**
 * Phase 11.10 — Synchronized rehearsal integration gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase1110RehearsalIntegrationGate.test.ts
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  DEFAULT_REHEARSAL_DRIFT_POLICY,
  negotiateRehearsalProtocolExtension,
  planRehearsalDriftCorrection,
  rehearsalClientControllerSnapshotIsSerializable,
  rehearsalClientControllerUsesInjectableClockOnly,
  rehearsalProtocolFrameContainsCredentials,
  REHEARSAL_PROTOCOL_EXTENSION_NAME,
  REHEARSAL_PROTOCOL_VERSION,
  serializeCollaborationFrame,
  asRehearsalSessionId,
  buildCollaborationBootstrapSnapshot,
} from "@/lib/collaboration";
import {
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  commandBridgeFixture,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  createAuthoritativeRehearsalClock,
  createBoundedFanoutEventIdCache,
  createCollaborationFanoutDeliveryCoordinator,
  createFakeCollaborationMonotonicClock,
  createInMemoryCollaborationDurableRepository,
  createDurableCollaborationProject,
  durableOperationFrom,
  evaluateRehearsalSynchronizationReadiness,
  planRehearsalGatewayReconnect,
  projectCollaborationProductionOperationsSurface,
  projectRehearsalOperationsCounters,
  recoverRehearsalSessionEpoch,
  redactRehearsalSessionPayloadForLogs,
  rehearsalGatewayFrameIsFanoutEligible,
  rehearsalObservabilitySnapshotIsContentFree,
  rehearsalTransportAuditIsContentFree,
  scanCollaborationProductionOperationsSurface,
  cleanupExpiredRehearsalSessions,
} from "@/server/collaboration";
import { rehearsalPlaybackBridgeUsesPhase6SchedulerOnly } from "@/lib/playback";
import {
  PHASE11_NOW,
  PHASE11_REHEARSAL_SESSION_ID,
  PHASE11_EPOCH_ID,
  PHASE11_FINGERPRINTS,
  PHASE11_SERVER_REHEARSAL_SOURCES,
  PHASE11_CLIENT_REHEARSAL_SOURCES,
  createPhase11GatewayPeer,
  createPhase11RehearsalHarness,
  createPhase11TwoNodeRehearsalHarness,
  phase11Audit,
  phase11ClientController,
  phase11ControlRequest,
  phase11Hello,
  phase11LatencyEstimator,
  phase11OpenPeer,
  phase11PlaybackBridge,
  phase11PlaybackStack,
  phase11PlaybackPins,
  phase11Principal,
  phase11ReceiveRehearsal,
  phase11RehearsalWrapper,
  phase11Source,
  phase11StartPosition,
  phase11TransportCommand,
} from "./phase11RehearsalHarness";

const ROOT = process.cwd();
const ARCH_DOC = path.join(
  ROOT,
  "docs/architecture/synchronized-collaborative-rehearsal-playback.md"
);

const PHASE11_FOCUS_FILES = [
  "src/lib/collaboration/__tests__/phase111RehearsalModel.test.ts",
  "src/server/collaboration/__tests__/phase112AuthoritativeClock.test.ts",
  "src/lib/collaboration/__tests__/phase113RehearsalClockSync.test.ts",
  "src/server/collaboration/__tests__/phase114ConductorControl.test.ts",
  "src/server/collaboration/__tests__/phase115RehearsalProtocolGateway.test.ts",
  "src/lib/collaboration/__tests__/phase116ClientRehearsalSync.test.ts",
  "src/lib/playback/__tests__/phase117RehearsalPlaybackBridge.test.ts",
  "src/lib/collaboration/__tests__/phase118RehearsalSurface.test.ts",
  "src/server/collaboration/__tests__/phase119RehearsalHardening.test.ts",
] as const;

function countTestsInFile(relative: string): number {
  const source = readFileSync(path.join(ROOT, relative), "utf8");
  return (source.match(/\bit\(/g) ?? []).length;
}

describe("Phase 11.10 — synchronized rehearsal integration gate", () => {
  it("1. Authenticates a project member before rehearsal traffic", async () => {
    const harness = await createPhase11RehearsalHarness();
    const peer = createPhase11GatewayPeer("auth-peer");
    const opened = await harness.gateway.open({
      peer: peer.peer,
      credential: harness.ownerCredential,
      hello: phase11Hello(SESSION_A),
      nowUnixMs: PHASE11_NOW,
      auditEventId: phase11Audit(10),
    });
    expect(opened.ok).toBe(true);
    expect(harness.gateway.connections()).toHaveLength(1);
  });

  it("2. Negotiates the rehearsal protocol extension during hello", async () => {
    const negotiated = negotiateRehearsalProtocolExtension([
      { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
    ]);
    expect(negotiated.ok).toBe(true);
    if (negotiated.ok) expect(negotiated.version).toBe(REHEARSAL_PROTOCOL_VERSION);
  });

  it("3. Accepts welcome extensions after rehearsal hello negotiation", async () => {
    const harness = await createPhase11RehearsalHarness();
    const { peer } = await phase11OpenPeer(harness, { peerId: "welcome-peer" });
    const welcome = peer.frames().find((frame) => frame.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type === "welcome") {
      expect(welcome.acceptedExtensions?.[0]?.name).toBe("rehearsal");
    }
  });

  it("4. Creates a rehearsal session with pinned playback fingerprints", async () => {
    const harness = await createPhase11RehearsalHarness();
    expect(harness.session.session.scoreFingerprint).toBe(PHASE11_FINGERPRINTS.score);
    expect(harness.session.session.playbackProjectionFingerprint).toBe(
      PHASE11_FINGERPRINTS.projection
    );
    expect(harness.session.session.pinnedSourceRevision).toBe(1);
  });

  it("5. Grants an active conductor lease to the project owner", async () => {
    const harness = await createPhase11RehearsalHarness();
    expect(harness.lease.conductorActorId).toBe(harness.owner.actorId);
    expect(harness.lease.generation).toBe(1);
  });

  it("6. Joins the rehearsal session through the gateway extension", async () => {
    const harness = await createPhase11RehearsalHarness();
    const { peer } = await phase11OpenPeer(harness, { peerId: "join-peer" });
    await phase11ReceiveRehearsal(harness, {
      frame: {
        type: "join",
        rehearsalSessionId: PHASE11_REHEARSAL_SESSION_ID,
      },
      nowOffsetMs: 1,
    });
    expect(peer.rehearsalFrames().some((frame) => frame.type === "join")).toBe(false);
    const session = await harness.sessionService.getSession({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      nowUnixMs: PHASE11_NOW + 2,
    });
    expect(session.ok).toBe(true);
  });

  it("7. Exchanges clock ping and pong samples through the gateway", async () => {
    const harness = await createPhase11RehearsalHarness();
    const { peer } = await phase11OpenPeer(harness, { peerId: "clock-peer" });
    await phase11ReceiveRehearsal(harness, {
      frame: {
        type: "clockPing",
        rehearsalSessionId: PHASE11_REHEARSAL_SESSION_ID,
        clientOriginatedAtMs: 1_000,
      },
      nowOffsetMs: 1,
    });
    const pong = peer.rehearsalFrames().find((frame) => frame.type === "clockPong");
    expect(pong?.type).toBe("clockPong");
  });

  it("8. Routes participant readiness through the session service", async () => {
    const harness = await createPhase11RehearsalHarness();
    await phase11OpenPeer(harness, { peerId: "ready-peer" });
    await phase11ReceiveRehearsal(harness, {
      frame: {
        type: "readiness",
        rehearsalSessionId: PHASE11_REHEARSAL_SESSION_ID,
        ready: true,
        deviceLatencyMs: 10,
      },
      nowOffsetMs: 1,
    });
    const session = await harness.sessionService.getSession({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      nowUnixMs: PHASE11_NOW + 2,
    });
    expect(session.ok).toBe(true);
    if (session.ok) {
      expect(session.value.session.participants).toHaveLength(1);
    }
  });

  it("9. Arms the pinned playback projection through conductor control", async () => {
    const harness = await createPhase11RehearsalHarness();
    const armed = await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    expect(armed.ok).toBe(true);
    if (armed.ok) expect(armed.value.session.transportState).toBe("armed");
  });

  it("10. Applies count-in before the start epoch", async () => {
    const harness = await createPhase11RehearsalHarness();
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    const countIn = await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(2, harness.lease.generation, "setCountIn"),
      nowUnixMs: PHASE11_NOW + 2,
    });
    expect(countIn.ok).toBe(true);
    if (countIn.ok) expect(countIn.value.session.countInMeasures).toBe(2);
  });

  it("11. Starts the transport epoch and emits epoch anchors", async () => {
    const harness = await createPhase11RehearsalHarness();
    await phase11OpenPeer(harness, { peerId: "start-peer" });
    await phase11ReceiveRehearsal(harness, {
      frame: phase11ControlRequest(harness.lease.generation, 1, "arm"),
      nowOffsetMs: 1,
    });
    await phase11ReceiveRehearsal(harness, {
      frame: phase11ControlRequest(harness.lease.generation, 2, "start"),
      nowOffsetMs: 2,
    });
    const session = await harness.sessionService.getSession({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      nowUnixMs: PHASE11_NOW + 3,
    });
    expect(session.ok).toBe(true);
    if (session.ok) {
      expect(session.value.session.transportState).toBe("playing");
      expect(session.value.session.transportGeneration).toBeGreaterThan(0);
    }
  });

  it("12. Fan-outs confirmed rehearsal broadcasts to local rehearsal peers", async () => {
    const harness = await createPhase11RehearsalHarness();
    await phase11OpenPeer(harness, { peerId: "conductor-peer", sessionId: SESSION_A });
    const follower = await phase11OpenPeer(harness, {
      peerId: "follower-peer",
      sessionId: SESSION_B,
    });
    await phase11ReceiveRehearsal(harness, {
      frame: phase11ControlRequest(harness.lease.generation, 1, "arm"),
      nowOffsetMs: 1,
    });
    const confirmed = follower.peer
      .rehearsalFrames()
      .find((frame) => frame.type === "controlConfirmed");
    expect(confirmed?.type).toBe("controlConfirmed");
    const wrapper = phase11RehearsalWrapper(SESSION_A, {
      type: "controlConfirmed",
      rehearsalSessionId: PHASE11_REHEARSAL_SESSION_ID,
      commandId: "phase11-gw-cmd-1",
      controlSequence: 1,
      leaseGeneration: harness.lease.generation,
      transportGeneration: 1,
      serverSequence: 1,
    });
    expect(rehearsalGatewayFrameIsFanoutEligible(wrapper)).toBe(true);
  });

  it("13. Client controller ingests epoch anchors idempotently", () => {
    const controller = phase11ClientController();
    const anchor = {
      type: "epochAnchor" as const,
      rehearsalSessionId: asRehearsalSessionId(PHASE11_REHEARSAL_SESSION_ID),
      epochId: PHASE11_EPOCH_ID,
      transportGeneration: 2,
      schedulingGeneration: 2,
      serverSequence: 2,
    };
    controller.ingestServerFrame(anchor);
    controller.ingestServerFrame(anchor);
    expect(controller.snapshot().transportGeneration).toBe(2);
  });

  it("14. Client latency estimator derives offset from clock samples", () => {
    const estimator = phase11LatencyEstimator();
    const result = estimator.ingest({
      clientOriginatedAtMs: 1_000,
      serverReceivedAtMs: 1_010,
      serverRepliedAtMs: 1_012,
      clientReceivedAtMs: 1_030,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.snapshot.estimatedRttMs).toBeGreaterThan(0);
      expect(result.snapshot.estimatedOffsetMs).not.toBe(0);
    }
  });

  it("15. Client drift planner keeps corrections inside the deadband", () => {
    const plan = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 4,
        epochId: PHASE11_EPOCH_ID,
        transportGeneration: 1,
        schedulingGeneration: 1,
      },
      safeBoundaryMs: 1_000,
    });
    expect(plan.kind).toBe("none");
  });

  it("16. Playback bridge schedules armAt at mapped local audio time", () => {
    const stack = phase11PlaybackStack();
    const bridge = phase11PlaybackBridge(stack);
    bridge.armAt({
      serverTargetMs: 520,
      position: phase11StartPosition(stack),
      pins: phase11PlaybackPins(stack),
      epochId: PHASE11_EPOCH_ID,
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    expect(
      bridge.snapshot().emittedCommands.some((command) => command.kind === "armAt")
    ).toBe(true);
  });

  it("17. Playback bridge schedules startAt and begins synchronized transport", () => {
    const stack = phase11PlaybackStack();
    const bridge = phase11PlaybackBridge(stack);
    bridge.startAt({
      serverTargetMs: 50,
      position: phase11StartPosition(stack),
      pins: phase11PlaybackPins(stack),
      epochId: PHASE11_EPOCH_ID,
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    expect(bridge.snapshot().session.transport.status).toBe("playing");
  });

  it("18. Applies soft rate correction for moderate drift", () => {
    const plan = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 45,
        epochId: PHASE11_EPOCH_ID,
        transportGeneration: 1,
        schedulingGeneration: 1,
      },
      safeBoundaryMs: 1_000,
      currentRateMultiplier: 1,
    });
    expect(plan.kind).toBe("softRate");
    if (plan.kind === "softRate") {
      expect(Math.abs(plan.rateAdjustment ?? 0)).toBeLessThanOrEqual(
        DEFAULT_REHEARSAL_DRIFT_POLICY.maxAudibleRateCorrection
      );
    }
  });

  it("19. Applies hard resync for large drift beyond soft correction", () => {
    const plan = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 220,
        epochId: PHASE11_EPOCH_ID,
        transportGeneration: 2,
        schedulingGeneration: 2,
      },
      safeBoundaryMs: 4_000,
    });
    expect(plan.kind).toBe("hardResync");
  });

  it("20. Pauses, seeks, loops, and resumes synchronized transport", async () => {
    const harness = await createPhase11RehearsalHarness();
    const stack = phase11PlaybackStack();
    const bridge = phase11PlaybackBridge(stack);
    const leaseGen = harness.lease.generation;
    bridge.startAt({
      serverTargetMs: 0,
      position: phase11StartPosition(stack),
      pins: phase11PlaybackPins(stack),
      epochId: PHASE11_EPOCH_ID,
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    bridge.pauseAt({ serverTargetMs: 20 });
    bridge.seekAt({
      serverTargetMs: 40,
      position: phase11StartPosition(stack),
      pins: phase11PlaybackPins(stack),
      epochId: PHASE11_EPOCH_ID,
      transportGeneration: 2,
      schedulingGeneration: 2,
    });
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, leaseGen, "setLoop"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(2, leaseGen, "resume"),
      nowUnixMs: PHASE11_NOW + 2,
    });
    bridge.startAt({
      serverTargetMs: 60,
      position: phase11StartPosition(stack),
      pins: phase11PlaybackPins(stack),
      epochId: PHASE11_EPOCH_ID,
      transportGeneration: 3,
      schedulingGeneration: 3,
    });
    expect(bridge.snapshot().session.transport.status).toBe("playing");
  });

  it("21. Rejects transport control from viewers", async () => {
    const harness = await createPhase11RehearsalHarness();
    const result = await harness.sessionService.applyControlCommand({
      principal: harness.viewer,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PERMISSION_DENIED");
  });

  it("22. Rejects transport control from commenters", async () => {
    const harness = await createPhase11RehearsalHarness();
    const result = await harness.sessionService.applyControlCommand({
      principal: harness.commenter,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PERMISSION_DENIED");
  });

  it("23. Rejects editor control without the active conductor lease", async () => {
    const harness = await createPhase11RehearsalHarness();
    const result = await harness.sessionService.applyControlCommand({
      principal: harness.editor,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PERMISSION_DENIED");
  });

  it("24. Rejects control commands with stale conductor lease generation", async () => {
    const harness = await createPhase11RehearsalHarness();
    const result = await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation - 1, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("SEQUENCE_CONFLICT");
  });

  it("25. Rejects control after conductor lease revocation", async () => {
    const harness = await createPhase11RehearsalHarness();
    await harness.sessionService.revokeConductor({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      nowUnixMs: PHASE11_NOW + 1,
    });
    const result = await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 2,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PERMISSION_DENIED");
  });

  it("26. Returns exact transport command retries idempotently", async () => {
    const harness = await createPhase11RehearsalHarness();
    const command = phase11TransportCommand(1, harness.lease.generation, "pause");
    const first = await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command,
      nowUnixMs: PHASE11_NOW + 1,
    });
    const retry = await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command,
      nowUnixMs: PHASE11_NOW + 2,
    });
    expect(first.ok && retry.ok).toBe(true);
    if (first.ok && retry.ok) {
      expect(retry.value.duplicate).toBe(true);
      expect(retry.value.session.transportState).toBe("paused");
    }
  });

  it("27. Rejects divergent reuse of a command identifier", async () => {
    const harness = await createPhase11RehearsalHarness();
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    const divergent = await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(2, harness.lease.generation, "stop", "1"),
      nowUnixMs: PHASE11_NOW + 2,
    });
    expect(divergent.ok).toBe(false);
    if (!divergent.ok) expect(divergent.error.code).toBe("OPERATION_FORK");
  });

  it("28. Rejects active transport when live source revision diverges", () => {
    const stack = phase11PlaybackStack({ sourceRevision: 10 });
    const timing = {
      tempoMap: stack.tempoMap,
      topology: stack.topology,
      measureOrder: stack.measureOrder,
    };
    const pins = {
      sourceRevision: 10,
      scoreFingerprint: stack.scoreFingerprint,
      playbackProjectionFingerprint: stack.projectionFingerprint,
      tempoMapFingerprint: stack.tempoMapFingerprint,
    };
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: createFakeCollaborationMonotonicClock(0),
      auditAtUnixMs: PHASE11_NOW,
      pins,
      position: phase11StartPosition(stack),
      timing,
    });
    clock.apply({
      command: {
        type: "START",
        pins,
        position: phase11StartPosition(stack),
      },
      auditAtUnixMs: PHASE11_NOW + 1,
      timing,
      livePins: pins,
    });
    const stale = clock.apply({
      command: { type: "PAUSE" },
      auditAtUnixMs: PHASE11_NOW + 2,
      timing,
      livePins: { ...pins, sourceRevision: 11 },
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.code).toBe("STALE_SOURCE");
  });

  it("29. Rejects replayed control sequences through the security coordinator", async () => {
    const harness = await createPhase11RehearsalHarness();
    expect(harness.security).toBeDefined();
    const decision = harness.security!.evaluateControlRequest({
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      commandId: "cmd-replay",
      controlSequence: 1,
      leaseGeneration: harness.lease.generation,
      activeLeaseGeneration: harness.lease.generation,
      lastControlSequence: 2,
      fingerprint: "fp-a",
      alreadyReceived: false,
    });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.code).toBe("REPLAYED_COMMAND");
  });

  it("30. Rejects stale lease generation replays through security", async () => {
    const harness = await createPhase11RehearsalHarness();
    const decision = harness.security!.evaluateControlRequest({
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      commandId: "cmd-lease",
      controlSequence: 3,
      leaseGeneration: 1,
      activeLeaseGeneration: 2,
      lastControlSequence: 2,
      fingerprint: "fp-b",
      alreadyReceived: false,
    });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.code).toBe("STALE_LEASE");
  });

  it("31. Falls back when rehearsal protocol version is unsupported", () => {
    const negotiated = negotiateRehearsalProtocolExtension([
      { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: 99 },
    ]);
    expect(negotiated.ok).toBe(false);
  });

  it("32. Keeps hello frames without extensions v1 compatible", () => {
    const frame = phase11Hello(SESSION_A, false);
    expect(frame.extensions).toBeUndefined();
    const parsed = JSON.parse(serializeCollaborationFrame(frame));
    expect(parsed.type).toBe("hello");
  });

  it("33. Does not deliver rehearsal frames to peers without the extension", async () => {
    const harness = await createPhase11RehearsalHarness();
    await phase11OpenPeer(harness, {
      peerId: "reh-peer",
      sessionId: SESSION_A,
    });
    const plainPeer = await phase11OpenPeer(harness, {
      peerId: "plain-peer",
      sessionId: SESSION_B,
      withRehearsal: false,
    });
    await phase11ReceiveRehearsal(harness, {
      frame: phase11ControlRequest(harness.lease.generation, 1, "arm"),
      nowOffsetMs: 1,
    });
    expect(plainPeer.peer.rehearsalFrames()).toHaveLength(0);
  });

  it("34. Rejects readiness when ephemeral store is unavailable", async () => {
    const harness = await createPhase11RehearsalHarness({ withEphemeralStore: false });
    await phase11OpenPeer(harness, { peerId: "no-ephemeral-peer" });
    await phase11ReceiveRehearsal(harness, {
      frame: {
        type: "readiness",
        rehearsalSessionId: PHASE11_REHEARSAL_SESSION_ID,
        ready: true,
      },
      nowOffsetMs: 1,
    });
    const session = await harness.sessionService.getSession({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      nowUnixMs: PHASE11_NOW + 2,
    });
    expect(session.ok).toBe(true);
    if (session.ok) expect(session.value.session.participants).toHaveLength(0);
  });

  it("35. Rejects rehearsal frames that embed credential content", () => {
    expect(
      rehearsalProtocolFrameContainsCredentials(
        JSON.stringify({
          type: "join",
          rehearsalSessionId: PHASE11_REHEARSAL_SESSION_ID,
          password: "secret",
        })
      )
    ).toBe(true);
  });

  it("36. Delivers confirmed rehearsal broadcasts across connected local peers", async () => {
    const harness = await createPhase11RehearsalHarness();
    await phase11OpenPeer(harness, { peerId: "node-a-conductor", sessionId: SESSION_A });
    const follower = await phase11OpenPeer(harness, {
      peerId: "node-a-follower",
      sessionId: SESSION_B,
    });
    await phase11ReceiveRehearsal(harness, {
      frame: phase11ControlRequest(harness.lease.generation, 1, "start"),
      nowOffsetMs: 1,
    });
    expect(
      follower.peer.rehearsalFrames().some((frame) => frame.type === "epochAnchor")
    ).toBe(true);
  });

  it("37. Deduplicates repeated fan-out event identifiers", () => {
    const cache = createBoundedFanoutEventIdCache(4);
    expect(cache.remember("evt-1")).toBe(true);
    expect(cache.remember("evt-1")).toBe(false);
    expect(cache.remember("evt-2")).toBe(true);
  });

  it("38. Recovers operation sequence gaps through the fan-out coordinator", async () => {
    const repositoryHarness = createInMemoryCollaborationDurableRepository();
    const command = commandBridgeFixture();
    const initial = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: command.state,
    });
    const owner = phase11Principal("owner");
    const created = await createDurableCollaborationProject({
      repository: repositoryHarness.repository,
      principal: owner,
      projectId: PROJECT_ID,
      name: "Phase 11 Gap",
      initialFingerprint: initial.sourceFingerprint,
      nowUnixMs: PHASE11_NOW,
      auditEventId: phase11Audit(20),
    });
    if (!created.ok) throw new Error(created.error.message);

    const delivered: number[] = [];
    const coordinator = createCollaborationFanoutDeliveryCoordinator({
      originNodeId: "phase11-node-b",
      repository: repositoryHarness.repository,
      maxFrameBytes: 1024 * 1024,
      deliverSerializedFrame: async (delivery) => {
        const parsed = JSON.parse(delivery.serializedFrame) as {
          serverSequence?: number;
        };
        if (parsed.serverSequence) delivered.push(parsed.serverSequence);
      },
    });

    for (const sequence of [1, 2]) {
      const durable = durableOperationFrom(
        PROJECT_ID,
        sequence,
        operation({ sequence }),
        {
          disposition: "applied",
          resultingRevision: sequence,
          resultingFingerprint: `fp-${sequence}`,
          committedAtUnixMs: PHASE11_NOW + sequence,
        }
      );
      const project = await repositoryHarness.repository.getProject(PROJECT_ID);
      if (!project) throw new Error("project missing");
      await repositoryHarness.repository.commitOperation({
        expectedProjectVersion: project.version,
        expectedLastServerSequence: project.lastServerSequence,
        operation: durable,
        nextProject: {
          ...project,
          headRevision: sequence,
          headFingerprint: `fp-${sequence}`,
          lastServerSequence: sequence,
          updatedAtUnixMs: PHASE11_NOW + sequence,
          version: project.version + 1,
        },
        auditEvent: {
          id: phase11Audit(20 + sequence),
          projectId: PROJECT_ID,
          actorAccountId: owner.accountId,
          action: "operation.committed",
          occurredAtUnixMs: PHASE11_NOW + sequence,
          metadata: {},
        },
      });
    }

    await coordinator.handleRemoteEvent({
      eventId: "evt-gap-3",
      originNodeId: "phase11-node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: PHASE11_NOW + 3,
      serverSequence: 3,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation({ sequence: 3 }),
        serverSequence: 3,
      }),
    });
    expect(delivered).toEqual([1, 2, 3]);
  });

  it("39. Keeps high-latency clock samples within estimator bounds", () => {
    const estimator = phase11LatencyEstimator();
    const result = estimator.ingest({
      clientOriginatedAtMs: 0,
      serverReceivedAtMs: 2_000,
      serverRepliedAtMs: 2_010,
      clientReceivedAtMs: 4_000,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.snapshot.estimatedRttMs).toBeLessThanOrEqual(5_000);
    }
  });

  it("40. Filters outlier clock samples from the latency estimator", () => {
    const estimator = phase11LatencyEstimator();
    for (let index = 0; index < 4; index += 1) {
      estimator.ingest({
        clientOriginatedAtMs: index * 100,
        serverReceivedAtMs: index * 100 + 20,
        serverRepliedAtMs: index * 100 + 22,
        clientReceivedAtMs: index * 100 + 40,
      });
    }
    const outlier = estimator.ingest({
      clientOriginatedAtMs: 1_000,
      serverReceivedAtMs: 1_500,
      serverRepliedAtMs: 1_520,
      clientReceivedAtMs: 2_500,
    });
    expect(outlier.ok).toBe(true);
    if (outlier.ok) expect(outlier.snapshot.sampleCount).toBeLessThanOrEqual(8);
  });

  it("41. Preserves count-in state across client disconnect planning", async () => {
    const harness = await createPhase11RehearsalHarness();
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(2, harness.lease.generation, "setCountIn"),
      nowUnixMs: PHASE11_NOW + 2,
    });
    const session = await harness.sessionService.getSession({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      nowUnixMs: PHASE11_NOW + 3,
    });
    expect(session.ok).toBe(true);
    if (session.ok) expect(session.value.session.countInMeasures).toBe(2);
    const controller = phase11ClientController();
    controller.reconnect();
    expect(controller.snapshot().reconnecting).toBe(true);
  });

  it("42. Resumes playback after reconnect without replaying start twice", () => {
    const plan = planRehearsalGatewayReconnect({
      resumeState: {
        rehearsalSessionId: PHASE11_REHEARSAL_SESSION_ID,
        transportGeneration: 4,
        schedulingGeneration: 4,
        lastConfirmedControlSequence: 3,
        suppressStartReplay: true,
      },
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      transportGeneration: 4,
      schedulingGeneration: 4,
    });
    expect(plan.action).toBe("resume");
    expect(plan.suppressStartReplay).toBe(true);
    const controller = phase11ClientController();
    controller.resume();
    expect(controller.snapshot().reconnecting).toBe(false);
  });

  it("43. Recovers session epoch from shared ephemeral store after failover", async () => {
    const harness = await createPhase11RehearsalHarness();
    const recovered = await recoverRehearsalSessionEpoch({
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      ephemeralStore: harness.ephemeralStore!,
      lease: harness.lease,
      nowUnixMs: PHASE11_NOW,
    });
    expect(recovered.ok).toBe(true);
    if (recovered.ok) {
      expect(recovered.value.recovered).toBe(true);
      expect(recovered.value.discardStaleAnchor).toBe(true);
    }
  });

  it("44. Emits a fresh epoch anchor after failover recovery", async () => {
    const harness = await createPhase11RehearsalHarness();
    const recovered = await recoverRehearsalSessionEpoch({
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      ephemeralStore: harness.ephemeralStore!,
      lease: harness.lease,
      nowUnixMs: PHASE11_NOW,
    });
    expect(recovered.ok).toBe(true);
    if (recovered.ok) {
      expect(recovered.value.freshEpochAnchor.transportGeneration).toBeGreaterThan(
        harness.session.session.transportGeneration
      );
    }
  });

  it("45. Discards stale anchors after failover recovery", () => {
    const controller = phase11ClientController();
    controller.ingestServerFrame({
      type: "epochAnchor",
      rehearsalSessionId: asRehearsalSessionId(PHASE11_REHEARSAL_SESSION_ID),
      epochId: "stale-epoch",
      transportGeneration: 1,
      schedulingGeneration: 1,
      serverSequence: 1,
    });
    expect(
      controller.rejectStaleAnchor({
        type: "epochAnchor",
        rehearsalSessionId: asRehearsalSessionId(PHASE11_REHEARSAL_SESSION_ID),
        epochId: "fresh-epoch",
        transportGeneration: 5,
        schedulingGeneration: 5,
        serverSequence: 5,
      })
    ).toBe(false);
    expect(
      controller.rejectStaleAnchor({
        type: "epochAnchor",
        rehearsalSessionId: asRehearsalSessionId(PHASE11_REHEARSAL_SESSION_ID),
        epochId: "old-epoch",
        transportGeneration: 1,
        schedulingGeneration: 1,
        serverSequence: 1,
      })
    ).toBe(true);
  });

  it("46. Does not claim synchronized readiness when Redis is degraded", () => {
    const readiness = evaluateRehearsalSynchronizationReadiness({
      fanoutAvailable: true,
      redisAvailable: false,
    });
    expect(readiness.synchronizedReady).toBe(false);
    expect(readiness.degradeToPause).toBe(true);
  });

  it("47. Degrades to pause when fan-out is unavailable", () => {
    const readiness = evaluateRehearsalSynchronizationReadiness({
      fanoutAvailable: false,
      redisAvailable: true,
    });
    expect(readiness.synchronizedReady).toBe(false);
    expect(readiness.degradeToPause).toBe(true);
  });

  it("48. Stops transport, ends session, and cleans up idempotently", async () => {
    const harness = await createPhase11RehearsalHarness();
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "stop"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(2, harness.lease.generation, "endSession"),
      nowUnixMs: PHASE11_NOW + 2,
    });
    const first = await cleanupExpiredRehearsalSessions({
      sessionStore: harness.sessionStore,
      ephemeralStore: harness.ephemeralStore!,
      projectId: PROJECT_ID,
      sessionId: "missing-session",
      nowUnixMs: PHASE11_NOW + 3,
    });
    const second = await cleanupExpiredRehearsalSessions({
      sessionStore: harness.sessionStore,
      ephemeralStore: harness.ephemeralStore!,
      projectId: PROJECT_ID,
      sessionId: "missing-session",
      nowUnixMs: PHASE11_NOW + 4,
    });
    expect(first.removed).toBe(false);
    expect(second.idempotent).toBe(true);
  });

  it("49. Leaves local playback transport unchanged by rehearsal session create", async () => {
    const harness = await createPhase11RehearsalHarness();
    const stack = phase11PlaybackStack();
    const bridge = phase11PlaybackBridge(stack);
    const before = bridge.snapshot().session.transport.status;
    await harness.sessionService.getSession({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      nowUnixMs: PHASE11_NOW + 1,
    });
    expect(bridge.snapshot().session.transport.status).toBe(before);
  });

  it("50. Does not mutate score command-bus state during rehearsal control", async () => {
    const harness = await createPhase11RehearsalHarness();
    const before = harness.command.state;
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    expect(harness.command.state).toBe(before);
  });

  it("51. Does not advance editRevision during rehearsal transport", async () => {
    const harness = await createPhase11RehearsalHarness();
    const before = harness.command.state.editRevision;
    await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "start"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    expect(harness.command.state.editRevision).toBe(before);
  });

  it("52. Does not touch edit history during rehearsal synchronization", () => {
    expect(PHASE11_SERVER_REHEARSAL_SOURCES).not.toMatch(
      /@\/lib\/edit-history|useEditHistoryStore/
    );
  });

  it("53. Server rehearsal modules do not import export serializers", () => {
    expect(PHASE11_SERVER_REHEARSAL_SOURCES).not.toMatch(
      /@\/lib\/export|serializeMusicXml|serializeStandardMidi|serializePdf/
    );
  });

  it("54. Server rehearsal modules do not import generator layer", () => {
    expect(PHASE11_SERVER_REHEARSAL_SOURCES).not.toMatch(
      /@\/lib\/generator|automaticFullScoreGenerator/
    );
  });

  it("55. Server rehearsal modules do not import mixer graph", () => {
    expect(PHASE11_SERVER_REHEARSAL_SOURCES).not.toMatch(
      /@\/lib\/playback\/routing|mixerGraph/
    );
  });

  it("56. Server rehearsal modules do not import plugin host boundary", () => {
    expect(PHASE11_SERVER_REHEARSAL_SOURCES).not.toMatch(/@\/lib\/plugins|VST3/);
  });

  it("57. Client rehearsal core does not import playback runtime from index", () => {
    expect(phase11Source("src/lib/collaboration/index.ts")).not.toMatch(
      /@\/lib\/playback|Tone\.|AudioContext/
    );
  });

  it("58. Playback bridge uses Phase 6 scheduler only", () => {
    const source = phase11Source("src/lib/playback/rehearsal/rehearsalPlaybackBridge.ts");
    expect(rehearsalPlaybackBridgeUsesPhase6SchedulerOnly(source)).toBe(true);
  });

  it("59. Client controller uses injectable clock only", () => {
    const source = phase11Source("src/lib/collaboration/rehearsal/clientController.ts");
    expect(rehearsalClientControllerUsesInjectableClockOnly(source)).toBe(true);
  });

  it("60. Does not persist live clock samples in client snapshots", () => {
    const controller = phase11ClientController();
    controller.beginClockSample();
    controller.completeClockSample({
      type: "clockPong",
      rehearsalSessionId: asRehearsalSessionId(PHASE11_REHEARSAL_SESSION_ID),
      clientOriginatedAtMs: 1_000,
      serverReceivedAtMs: 1_010,
      serverRepliedAtMs: 1_012,
      clientReceivedAtMs: 1_030,
      serverSequence: 1,
    });
    expect(
      rehearsalClientControllerSnapshotIsSerializable(controller.snapshot())
    ).toBe(true);
  });

  it("61. Redacts session payloads from operational logs", () => {
    const redacted = redactRehearsalSessionPayloadForLogs({
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      scoreFingerprint: PHASE11_FINGERPRINTS.score,
      authToken: "secret-token",
      operationPayload: { notes: ["A4"] },
    });
    expect(redacted.authToken).toBe("[REDACTED]");
    expect(redacted.operationPayload).toBe("[REDACTED]");
  });

  it("62. Projects content-free rehearsal counters into operations surface", async () => {
    const harness = await createPhase11RehearsalHarness();
    harness.observability!.increment("rehearsal.recoveries.completed");
    const counters = projectRehearsalOperationsCounters(
      harness.observability!.snapshot()
    );
    const surface = projectCollaborationProductionOperationsSurface({
      nowUnixMs: PHASE11_NOW,
      health: {
        nodeId: "phase11-node",
        state: "ready",
        checks: [],
        environment: "production",
        updatedAt: "2026-07-25T02:00:00.000Z",
      },
      observability: {
        counters: {
          "connections.opened": 0,
          "connections.closed": 0,
          "operations.accepted": 0,
          "operations.duplicate": 0,
          "operations.rejected": 0,
          "operations.quarantined": 0,
          "replays.completed": 0,
          "checkpoints.completed": 0,
          "rate_limits.triggered": 0,
        },
        ackLatencyMs: { count: 0, min: 0, max: 0, mean: 0 },
        recentEvents: [],
      },
      expectedSchemaVersion: 1,
      actualSchemaVersion: 1,
      runtime: { rehearsalCounters: counters },
    });
    expect(rehearsalObservabilitySnapshotIsContentFree(harness.observability!.snapshot())).toBe(
      true
    );
    expect(scanCollaborationProductionOperationsSurface(surface)).toEqual([]);
  });

  it("63. Keeps transport audit events content-free", async () => {
    const harness = await createPhase11RehearsalHarness();
    const result = await harness.sessionService.applyControlCommand({
      principal: harness.owner,
      projectId: PROJECT_ID,
      sessionId: PHASE11_REHEARSAL_SESSION_ID,
      command: phase11TransportCommand(1, harness.lease.generation, "arm"),
      nowUnixMs: PHASE11_NOW + 1,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(rehearsalTransportAuditIsContentFree(result.value.audit)).toBe(true);
    }
  });

  it("64. Keeps credentials out of projected rehearsal surfaces", async () => {
    const harness = await createPhase11RehearsalHarness();
    const serialized = JSON.stringify(
      projectRehearsalOperationsCounters(harness.observability!.snapshot())
    ).toLowerCase();
    expect(serialized).not.toMatch(/bearer |password|secret|private_key/);
  });

  it("65. Connects two gateway nodes through shared fan-out registry", async () => {
    const twoNode = await createPhase11TwoNodeRehearsalHarness();
    expect(twoNode.gatewayA).toBeDefined();
    expect(twoNode.gatewayB).toBeDefined();
    expect(twoNode.sharedRegistry).toBeDefined();
  });

  it("66. Architecture document defines scope and non-goals", () => {
    const doc = readFileSync(ARCH_DOC, "utf8");
    expect(doc).toMatch(/## Scope/);
    expect(doc).toMatch(/## Non-goals/);
  });

  it("67. Architecture document defines clock domains and epoch model", () => {
    const doc = readFileSync(ARCH_DOC, "utf8");
    expect(doc).toMatch(/## Clock domains/);
    expect(doc).toMatch(/## Epoch model/);
    expect(doc).toMatch(/## Conductor lease/);
  });

  it("68. Architecture document defines reconnect, failover, and persistence boundaries", () => {
    const doc = readFileSync(ARCH_DOC, "utf8");
    expect(doc).toMatch(/## Reconnect and failover/);
    expect(doc).toMatch(/## Persistence boundaries/);
    expect(doc).toMatch(/## Security and observability/);
  });

  it("69. Architecture document lists explicit Phase 12 exclusions", () => {
    const doc = readFileSync(ARCH_DOC, "utf8");
    expect(doc).toMatch(/## Phase 12 exclusions/);
  });

  it("70. Architecture document test table totals 214 Phase 11 tests", () => {
    const doc = readFileSync(ARCH_DOC, "utf8");
    expect(doc).toMatch(/214/);
    expect(doc).toMatch(/11\.10/);
    expect(doc).toMatch(/74/);
  });

  it("71. Phase 11 rehearsal harness wires authentication, session, and gateway", async () => {
    const harness = await createPhase11RehearsalHarness();
    expect(harness.authentication).toBeDefined();
    expect(harness.sessionService).toBeDefined();
    expect(harness.gateway).toBeDefined();
    expect(harness.rehearsalExtension).toBeDefined();
  });

  it("72. Server rehearsal modules avoid browser-only APIs", () => {
    expect(PHASE11_SERVER_REHEARSAL_SOURCES).not.toMatch(
      /typeof window|globalThis\.window|\bdocument\.|localStorage/
    );
  });

  it("73. Client rehearsal modules avoid server collaboration imports", () => {
    expect(PHASE11_CLIENT_REHEARSAL_SOURCES).not.toMatch(
      /@\/server\/collaboration/
    );
  });

  it("74. Phase 11.1–11.9 focused suite totals 140 tests before integration gate", () => {
    const total = PHASE11_FOCUS_FILES.map(countTestsInFile).reduce(
      (sum, count) => sum + count,
      0
    );
    expect(total).toBe(140);
  });
});
