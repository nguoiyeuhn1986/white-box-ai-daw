/**
 * Phase 11.6 — Client rehearsal synchronization controller gate.
 *
 * Run: npx vitest run src/lib/collaboration/__tests__/phase116ClientRehearsalSync.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  REHEARSAL_PROTOCOL_EXTENSION_NAME,
  REHEARSAL_PROTOCOL_VERSION,
  asRehearsalSessionId,
  createFakeRehearsalMonotonicClock,
  createRehearsalClientController,
  planRehearsalDriftCorrection,
  rehearsalClientControllerSnapshotIsSerializable,
  rehearsalClientControllerUsesInjectableClockOnly,
  validateRehearsalDriftPolicy,
  DEFAULT_REHEARSAL_DRIFT_POLICY,
} from "@/lib/collaboration";

const SESSION_ID = asRehearsalSessionId("phase116-rehearsal-session");
const PARTICIPANT_ID = "phase116-participant";

function pongSample(clientOriginatedAtMs: number) {
  return {
    type: "clockPong" as const,
    rehearsalSessionId: SESSION_ID,
    clientOriginatedAtMs,
    serverReceivedAtMs: clientOriginatedAtMs + 4_000,
    serverRepliedAtMs: clientOriginatedAtMs + 4_002,
    clientReceivedAtMs: clientOriginatedAtMs + 20,
    serverSequence: 1,
  };
}

function controller(clock = createFakeRehearsalMonotonicClock(1_000)) {
  return createRehearsalClientController({
    clock,
    rehearsalSessionId: SESSION_ID,
    participantId: PARTICIPANT_ID,
  });
}

function anchor(
  generation: number,
  schedulingGeneration = generation,
  epochId = "epoch-1"
) {
  return {
    type: "epochAnchor" as const,
    rehearsalSessionId: SESSION_ID,
    epochId,
    transportGeneration: generation,
    schedulingGeneration,
    serverSequence: generation,
  };
}

describe("Phase 11.6 — client rehearsal synchronization controller", () => {
  it("1. Advertises rehearsal extension negotiation in hello extensions", () => {
    const ctrl = controller();
    expect(ctrl.buildHelloExtensions()).toEqual([
      { name: REHEARSAL_PROTOCOL_EXTENSION_NAME, version: REHEARSAL_PROTOCOL_VERSION },
    ]);
  });

  it("2. Begins clock sampling with an injectable monotonic ping timestamp", () => {
    const clock = createFakeRehearsalMonotonicClock(2_500);
    const ctrl = controller(clock);
    const ping = ctrl.beginClockSample();
    expect(ping.clientOriginatedAtMs).toBe(2_500);
    expect(ping.type).toBe("clockPing");
  });

  it("3. Ingests clock pong samples into the latency estimator snapshot", () => {
    const ctrl = controller();
    ctrl.beginClockSample();
    const snapshot = ctrl.completeClockSample(pongSample(2_500));
    expect(snapshot.clockSync.sampleCount).toBe(1);
    expect(snapshot.clockSync.estimatedRttMs).toBeGreaterThan(0);
  });

  it("4. Updates joined state for session join and leave", () => {
    const ctrl = controller();
    expect(ctrl.join().type).toBe("join");
    expect(ctrl.snapshot().joined).toBe(true);
    expect(ctrl.leave().type).toBe("leave");
    expect(ctrl.snapshot().joined).toBe(false);
  });

  it("5. Reports readiness through rehearsal readiness frames", () => {
    const ctrl = controller();
    const frame = ctrl.reportReadiness({ ready: true, deviceLatencyMs: 12 });
    expect(frame.type).toBe("readiness");
    expect(ctrl.snapshot().ready).toBe(true);
  });

  it("6. Tracks latest confirmed control sequence and generation", () => {
    const ctrl = controller();
    ctrl.ingestServerFrame({
      type: "controlConfirmed",
      rehearsalSessionId: SESSION_ID,
      commandId: "cmd-1",
      controlSequence: 3,
      leaseGeneration: 2,
      transportGeneration: 4,
      serverSequence: 10,
    });
    const snapshot = ctrl.snapshot();
    expect(snapshot.latestConfirmedControlSequence).toBe(3);
    expect(snapshot.transportGeneration).toBe(4);
    expect(snapshot.leaseGeneration).toBe(2);
  });

  it("7. Applies epoch anchors idempotently for repeated anchors", () => {
    const ctrl = controller();
    const frame = anchor(2, 2, "epoch-a");
    ctrl.ingestServerFrame(frame);
    const first = ctrl.snapshot();
    ctrl.ingestServerFrame(frame);
    const second = ctrl.snapshot();
    expect(first.transportGeneration).toBe(2);
    expect(second.transportGeneration).toBe(2);
    expect(second.epochId).toBe("epoch-a");
  });

  it("8. Rejects stale anchors with older transport generation", () => {
    const ctrl = controller();
    ctrl.ingestServerFrame(anchor(3));
    expect(ctrl.rejectStaleAnchor(anchor(2))).toBe(true);
    expect(ctrl.snapshot().transportGeneration).toBe(3);
  });

  it("9. Plans no correction for drift within the deadband", () => {
    const plan = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 5,
        epochId: "epoch-a",
        transportGeneration: 1,
        schedulingGeneration: 1,
      },
      safeBoundaryMs: 1_000,
    });
    expect(plan.kind).toBe("none");
  });

  it("10. Plans bounded soft rate correction for moderate drift", () => {
    const plan = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 50,
        epochId: "epoch-a",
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

  it("11. Plans hard resync at a safe boundary for large drift", () => {
    const plan = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 200,
        epochId: "epoch-a",
        transportGeneration: 2,
        schedulingGeneration: 2,
      },
      safeBoundaryMs: 4_000,
    });
    expect(plan.kind).toBe("hardResync");
    if (plan.kind === "hardResync") {
      expect(plan.safeBoundaryMs).toBe(4_000);
    }
  });

  it("12. Plans pause and fresh epoch request for impossible drift", () => {
    const plan = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 900,
        epochId: "epoch-a",
        transportGeneration: 1,
        schedulingGeneration: 1,
      },
      safeBoundaryMs: 1_000,
    });
    expect(plan.kind).toBe("pauseAndRequestEpoch");
    expect(plan.requestFreshEpoch).toBe(true);
  });

  it("13. Keeps soft correction within the audible rate limit", () => {
    const plan = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 60,
        epochId: "epoch-a",
        transportGeneration: 1,
        schedulingGeneration: 1,
      },
      safeBoundaryMs: 2_000,
      currentRateMultiplier: 1,
    });
    expect(plan.kind).toBe("softRate");
    expect(Math.abs(plan.rateAdjustment ?? 0)).toBeLessThanOrEqual(
      DEFAULT_REHEARSAL_DRIFT_POLICY.maxAudibleRateCorrection
    );
  });

  it("14. Does not duplicate hard resync scheduling for the same anchor", () => {
    const first = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 200,
        epochId: "epoch-a",
        transportGeneration: 2,
        schedulingGeneration: 2,
      },
      safeBoundaryMs: 3_000,
    });
    const second = planRehearsalDriftCorrection({
      measurement: {
        measuredDriftMs: 210,
        epochId: "epoch-a",
        transportGeneration: 2,
        schedulingGeneration: 2,
      },
      safeBoundaryMs: 3_000,
      lastHardResyncAnchorKey: first.anchorKey,
    });
    expect(first.kind).toBe("hardResync");
    expect(second.kind).toBe("none");
  });

  it("15. Discards local clock samples on reconnect", () => {
    const ctrl = controller();
    ctrl.beginClockSample();
    ctrl.completeClockSample(pongSample(1_000));
    const reconnected = ctrl.reconnect();
    expect(reconnected.clockSync.sampleCount).toBe(0);
    expect(reconnected.reconnecting).toBe(true);
    expect(reconnected.pendingClockPingMs).toBeUndefined();
  });

  it("16. Exposes immutable snapshots without raw clock samples", () => {
    const ctrl = controller();
    ctrl.beginClockSample();
    const snapshot = ctrl.completeClockSample(pongSample(1_500));
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(rehearsalClientControllerSnapshotIsSerializable(snapshot)).toBe(true);
    expect(() => {
      (snapshot as { joined: boolean }).joined = true;
    }).toThrow();
  });

  it("17. Avoids direct Tone or WebAudio dependencies in controller sources", () => {
    const sources = [
      "src/lib/collaboration/rehearsal/clientController.ts",
      "src/lib/collaboration/rehearsal/driftCorrection.ts",
    ];
    for (const file of sources) {
      const source = readFileSync(resolve(process.cwd(), file), "utf8");
      expect(rehearsalClientControllerUsesInjectableClockOnly(source)).toBe(true);
    }
  });

  it("18. Validates configurable drift policy thresholds", () => {
    expect(() =>
      validateRehearsalDriftPolicy({
        ...DEFAULT_REHEARSAL_DRIFT_POLICY,
        softDriftThresholdMs: 4,
      })
    ).toThrow();
    expect(() =>
      createRehearsalClientController({
        clock: createFakeRehearsalMonotonicClock(1_000),
        rehearsalSessionId: SESSION_ID,
        participantId: PARTICIPANT_ID,
        driftPolicy: {
          ...DEFAULT_REHEARSAL_DRIFT_POLICY,
          maxSoftRateCorrection: 0.1,
          maxAudibleRateCorrection: 0.05,
        },
      })
    ).toThrow();

    const tightPolicy = validateRehearsalDriftPolicy({
      ...DEFAULT_REHEARSAL_DRIFT_POLICY,
      deadbandMs: 5,
      softDriftThresholdMs: 10,
      hardDriftThresholdMs: 30,
      impossibleDriftThresholdMs: 80,
    });
    const ctrl = createRehearsalClientController({
      clock: createFakeRehearsalMonotonicClock(1_000),
      rehearsalSessionId: SESSION_ID,
      participantId: PARTICIPANT_ID,
      driftPolicy: tightPolicy,
    });
    ctrl.ingestServerFrame(anchor(1));
    ctrl.measureDrift({
      expectedServerPositionMs: 1_000,
      localMappedPositionMs: 1_015,
    });
    expect(ctrl.planCorrection({ safeBoundaryMs: 2_000 }).kind).toBe("softRate");
  });
});
