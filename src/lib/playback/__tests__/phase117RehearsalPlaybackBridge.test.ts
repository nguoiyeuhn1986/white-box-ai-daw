/**
 * Phase 11.7 — Rehearsal playback engine bridge gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase117RehearsalPlaybackBridge.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyTransportAction,
  computePlaybackTempoMapFingerprint,
  createFakeMonotonicClock,
  createMockPlaybackAudioBackend,
  createRealtimeSchedulerState,
  createRehearsalPlaybackBridge,
  mapServerTargetToLocalAudioSeconds,
  rehearsalPlaybackBridgeUsesPhase6SchedulerOnly,
  tickRealtimeScheduler,
  tickTransportPosition,
  type RehearsalPlaybackStack,
} from "@/lib/playback";
import {
  buildInterpretationStack,
  buildMigratedFixture,
  playbackInput,
  virtualClockSession,
} from "./phase610IntegrationHarness";

function buildStack(overrides?: {
  projectionFingerprint?: string;
  tempoMapFingerprint?: string;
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
    sourceRevision: stack.projection.sourceRevision,
    scoreFingerprint: "score-fp-abcdef12",
  };
}

function pins(stack: RehearsalPlaybackStack) {
  return {
    sourceRevision: stack.sourceRevision,
    scoreFingerprint: stack.scoreFingerprint,
    playbackProjectionFingerprint: stack.projectionFingerprint,
    tempoMapFingerprint: stack.tempoMapFingerprint,
  };
}

function startPosition(stack: RehearsalPlaybackStack) {
  return {
    measureId: stack.measureOrder[0]!,
    position: { numerator: 0, denominator: 1 },
  };
}

function createBridge(
  stack: RehearsalPlaybackStack,
  clock = createFakeMonotonicClock(1),
  offsetMs = 20
) {
  const backend = createMockPlaybackAudioBackend({ clock });
  return createRehearsalPlaybackBridge({
    stack,
    backend,
    clock,
    clockEstimator: { estimatedOffsetMs: offsetMs },
    pins: pins(stack),
    backendPrepared: true,
  });
}

describe("Phase 11.7 — rehearsal playback engine bridge", () => {
  it("1. Maps server target time to local audio time via the clock estimator", () => {
    const mapped = mapServerTargetToLocalAudioSeconds({
      serverTargetMs: 1_020,
      clockEstimator: { estimatedOffsetMs: 20 },
      localAudioClockSeconds: 0.95,
      minimumLeadTimeSeconds: 0.05,
    });
    expect(mapped.localAudioTimeSeconds).toBeCloseTo(1, 5);
    expect(mapped.clamped).toBe(false);
  });

  it("2. Enforces minimum lead time and does not schedule in the past", () => {
    const mapped = mapServerTargetToLocalAudioSeconds({
      serverTargetMs: 500,
      clockEstimator: { estimatedOffsetMs: 0 },
      localAudioClockSeconds: 2,
      minimumLeadTimeSeconds: 0.1,
    });
    expect(mapped.localAudioTimeSeconds).toBeCloseTo(2.1, 5);
    expect(mapped.clamped).toBe(true);
  });

  it("3. Emits armAt at the mapped local audio time", () => {
    const stack = buildStack();
    const clock = createFakeMonotonicClock(0.5);
    const bridge = createBridge(stack, clock);
    bridge.armAt({
      serverTargetMs: 520,
      position: startPosition(stack),
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    const command = bridge.snapshot().emittedCommands.find((c) => c.kind === "armAt");
    expect(command?.localAudioTimeSeconds).toBeGreaterThanOrEqual(0.55);
    expect(command?.position).toEqual(startPosition(stack));
  });

  it("4. Emits startAt and begins Phase 6 transport playback", () => {
    const stack = buildStack();
    const clock = createFakeMonotonicClock(0);
    const bridge = createBridge(stack, clock);
    bridge.startAt({
      serverTargetMs: 50,
      position: startPosition(stack),
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    expect(bridge.snapshot().session.transport.status).toBe("playing");
    expect(bridge.snapshot().emittedCommands.some((c) => c.kind === "startAt")).toBe(
      true
    );
  });

  it("5. Emits pauseAt and pauses synchronized transport", () => {
    const stack = buildStack();
    const clock = createFakeMonotonicClock(0);
    const bridge = createBridge(stack, clock);
    bridge.startAt({
      serverTargetMs: 0,
      position: startPosition(stack),
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    bridge.pauseAt({ serverTargetMs: 20 });
    expect(bridge.snapshot().session.transport.status).toBe("paused");
    expect(bridge.snapshot().pausedForSync).toBe(true);
  });

  it("6. Emits seekAt with scheduling generation at mapped local time", () => {
    const stack = buildStack();
    const clock = createFakeMonotonicClock(0);
    const bridge = createBridge(stack, clock);
    bridge.seekAt({
      serverTargetMs: 60,
      position: startPosition(stack),
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 2,
      schedulingGeneration: 2,
    });
    const seek = bridge.snapshot().emittedCommands.find((c) => c.kind === "seekAt");
    expect(seek?.schedulingGeneration).toBe(2);
    expect(seek?.localAudioTimeSeconds).toBeGreaterThanOrEqual(0.05);
  });

  it("7. Emits stopAt and releases scheduled voices", () => {
    const stack = buildStack();
    const clock = createFakeMonotonicClock(0);
    const backend = createMockPlaybackAudioBackend({ clock });
    const bridge = createRehearsalPlaybackBridge({
      stack,
      backend,
      clock,
      clockEstimator: { estimatedOffsetMs: 0 },
      pins: pins(stack),
      backendPrepared: true,
    });
    bridge.startAt({
      serverTargetMs: 0,
      position: startPosition(stack),
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    for (let i = 0; i < 20; i += 1) {
      clock.advance(0.05);
      bridge.tick();
    }
    bridge.stopAt({ serverTargetMs: 1_000 });
    expect(bridge.snapshot().session.transport.status).toBe("stopped");
    expect(backend.stopAllCalls.length).toBeGreaterThan(0);
    expect(
      Object.values(bridge.snapshot().schedulerState.voices).filter(
        (voice) => voice.phase !== "ended"
      )
    ).toHaveLength(0);
  });

  it("8. Pauses and requests rearm when the projection fingerprint is stale", () => {
    const stack = buildStack();
    const bridge = createBridge(stack);
    const stalePins = {
      ...pins(stack),
      playbackProjectionFingerprint: "projection-fp-stale0001",
    };
    bridge.startAt({
      serverTargetMs: 0,
      position: startPosition(stack),
      pins: stalePins,
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    expect(bridge.snapshot().requestRearm).toBe(true);
    expect(bridge.snapshot().pausedForSync).toBe(true);
    expect(bridge.snapshot().emittedCommands.some((c) => c.kind === "pauseAt")).toBe(
      true
    );
  });

  it("9. Pauses and requests rearm when the tempo map fingerprint is stale", () => {
    const stack = buildStack();
    const bridge = createBridge(stack);
    const stalePins = {
      ...pins(stack),
      tempoMapFingerprint: "tempo-fp-stale00001",
    };
    bridge.armAt({
      serverTargetMs: 0,
      position: startPosition(stack),
      pins: stalePins,
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    expect(bridge.snapshot().requestRearm).toBe(true);
    expect(bridge.snapshot().pausedForSync).toBe(true);
  });

  it("10. Hard resync cancels obsolete scheduled voices before seeking", () => {
    const stack = buildStack();
    const clock = createFakeMonotonicClock(0);
    const backend = createMockPlaybackAudioBackend({ clock });
    const bridge = createRehearsalPlaybackBridge({
      stack,
      backend,
      clock,
      clockEstimator: { estimatedOffsetMs: 0 },
      pins: pins(stack),
      backendPrepared: true,
    });
    bridge.startAt({
      serverTargetMs: 0,
      position: startPosition(stack),
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    for (let i = 0; i < 20; i += 1) {
      clock.advance(0.05);
      bridge.tick();
    }
    const stopCallsBefore = backend.stopAllCalls.length;
    bridge.applySynchronizationPlan({
      correction: {
        kind: "hardResync",
        measuredDriftMs: 200,
        reason: "Hard resync",
        safeBoundaryMs: 1_000,
        anchorKey: "epoch-1:1:1",
      },
      serverTargetMs: 100,
      position: startPosition(stack),
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 2,
    });
    expect(backend.stopAllCalls.length).toBeGreaterThan(stopCallsBefore);
    expect(
      bridge.snapshot().emittedCommands.some((c) => c.kind === "replaceEpoch")
    ).toBe(true);
  });

  it("11. Applies bounded temporary correction rate", () => {
    const stack = buildStack();
    const bridge = createBridge(buildStack());
    bridge.applySynchronizationPlan({
      correction: {
        kind: "softRate",
        measuredDriftMs: 60,
        reason: "Soft correction",
        rateAdjustment: 0.03,
      },
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    expect(bridge.snapshot().correctionMultiplier).toBeCloseTo(1.03, 5);
    expect(
      bridge.snapshot().emittedCommands.some(
        (c) => c.kind === "setTemporaryCorrectionRate"
      )
    ).toBe(true);
  });

  it("12. clearCorrection restores playback rate to the session multiplier", () => {
    const stack = buildStack();
    const bridge = createRehearsalPlaybackBridge({
      stack,
      backend: createMockPlaybackAudioBackend(),
      clock: createFakeMonotonicClock(0),
      clockEstimator: { estimatedOffsetMs: 0 },
      pins: pins(stack),
      sessionRateMultiplier: 1.25,
      backendPrepared: true,
    });
    bridge.applySynchronizationPlan({
      correction: {
        kind: "softRate",
        measuredDriftMs: 60,
        reason: "Soft correction",
        rateAdjustment: 0.04,
      },
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    bridge.applySynchronizationPlan({
      correction: {
        kind: "none",
        measuredDriftMs: 2,
        reason: "Drift within deadband",
      },
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    expect(bridge.snapshot().correctionMultiplier).toBe(1);
    expect(bridge.snapshot().session.transport.playbackRate).toBeCloseTo(1.25, 5);
  });

  it("13. replaceEpoch ignores older generations without rolling back state", () => {
    const stack = buildStack();
    const bridge = createBridge(stack);
    bridge.replaceEpoch({
      epochId: "epoch-2",
      transportGeneration: 2,
      schedulingGeneration: 2,
    });
    bridge.replaceEpoch({
      epochId: "epoch-old",
      transportGeneration: 1,
      schedulingGeneration: 1,
    });
    expect(bridge.snapshot().epochId).toBe("epoch-2");
    expect(bridge.snapshot().transportGeneration).toBe(2);
  });

  it("14. Reuses the Phase 6 realtime scheduler without creating a second engine", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/lib/playback/rehearsal/rehearsalPlaybackBridge.ts"),
      "utf8"
    );
    expect(rehearsalPlaybackBridgeUsesPhase6SchedulerOnly(source)).toBe(true);
    expect(source).toMatch(/\btickRealtimeScheduler\b/);
    expect(source).not.toMatch(/\bnew\s+RealtimeScheduler\b/);
  });

  it("15. Session rate multiplier does not mutate the canonical tempo map", () => {
    const stack = buildStack();
    const tempoBefore = JSON.stringify(stack.tempoMap);
    const bridge = createRehearsalPlaybackBridge({
      stack,
      backend: createMockPlaybackAudioBackend(),
      clock: createFakeMonotonicClock(0),
      clockEstimator: { estimatedOffsetMs: 0 },
      pins: pins(stack),
      sessionRateMultiplier: 1.5,
      backendPrepared: true,
    });
    bridge.startAt({
      serverTargetMs: 0,
      position: startPosition(stack),
      pins: pins(stack),
      epochId: "epoch-1",
      transportGeneration: 1,
      schedulingGeneration: 1,
      sessionRateMultiplier: 1.5,
    });
    expect(JSON.stringify(stack.tempoMap)).toBe(tempoBefore);
    expect(bridge.snapshot().session.transport.playbackRate).toBeCloseTo(1.5, 5);
  });

  it("16. Leaves local solo playback behavior unchanged without the bridge", () => {
    const stack = buildStack();
    const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
    let session = applyTransportAction(ctx.session, { type: "PLAY" }, {
      clock: ctx.clock,
      tempoMap: stack.tempoMap,
      topology: stack.topology,
      measureOrder: stack.measureOrder,
    }).session;
    let scheduler = createRealtimeSchedulerState();
    for (let i = 0; i < 5; i += 1) {
      ctx.clock.advance(0.05);
      session = tickTransportPosition(session, {
        clock: ctx.clock,
        tempoMap: stack.tempoMap,
        topology: stack.topology,
        measureOrder: stack.measureOrder,
      }).session;
      scheduler = tickRealtimeScheduler({
        state: scheduler,
        session,
        clock: ctx.clock,
        tempoMap: stack.tempoMap,
        events: stack.events,
        routingTargets: stack.routingTargets,
        sampleResolutions: stack.sampleResolutions,
        latency: ctx.backend.getLatency(),
        backend: ctx.backend,
        backendPrepared: true,
      }).state;
    }
    expect(session.transport.status).toBe("playing");
    expect(ctx.backend.scheduledCommands.length).toBeGreaterThan(0);
  });
});
