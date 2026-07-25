/**
 * Phase 11.8 — Rehearsal readiness and UI-safe surface gate.
 *
 * Run: npx vitest run src/lib/collaboration/__tests__/phase118RehearsalSurface.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { MeasureId } from "@/types/orchestralScore";
import {
  asCollaborationActorId,
  asRehearsalParticipantId,
  asRehearsalSessionId,
  bucketRehearsalConfidence,
  bucketRehearsalDrift,
  bucketRehearsalJitter,
  bucketRehearsalRtt,
  createFakeRehearsalMonotonicClock,
  createRehearsalClientController,
  createRehearsalSession,
  createRehearsalSurfaceController,
  projectRehearsalSurfaceSnapshot,
  rehearsalSurfaceSnapshotIsBounded,
  rehearsalSurfaceSnapshotIsSerializable,
  rehearsalSurfaceUsesNoAudioRuntime,
  resolveRehearsalTechnicalReadiness,
} from "@/lib/collaboration";
import { PROJECT_ID } from "./phase8CollaborationHarness";

const NOW = 1_850_000_000_000;
const MEASURE_A = "measure-a" as MeasureId;
const MEASURE_B = "measure-b" as MeasureId;
const SESSION_ID = asRehearsalSessionId("rehearsal-session-118");

function anchor(
  measureId: MeasureId,
  numerator: number,
  denominator = 1
): GlobalRationalPosition {
  return {
    measureId,
    position: { numerator, denominator },
  };
}

function sessionFixture() {
  return createRehearsalSession({
    sessionId: SESSION_ID,
    epochId: "rehearsal-epoch-118",
    projectId: PROJECT_ID,
    transportState: "countingIn",
    pinnedSourceRevision: 12,
    scoreFingerprint: "score-fp-abcdef12",
    playbackProjectionFingerprint: "projection-fp-abcdef12",
    tempoMapFingerprint: "tempo-fp-abcdef12",
    serverCommandSequence: 4,
    transportGeneration: 2,
    musicalAnchor: anchor(MEASURE_A, 0),
    playbackRateMultiplier: 1,
    loopRange: {
      start: anchor(MEASURE_A, 0),
      end: anchor(MEASURE_B, 0),
    },
    countInMeasures: 2,
    participants: [
      {
        participantId: asRehearsalParticipantId("participant-a"),
        ready: true,
        reportedAtUnixMs: NOW,
        deviceLatencyMs: 24,
      },
      {
        participantId: asRehearsalParticipantId("participant-b"),
        ready: false,
        reportedAtUnixMs: NOW,
      },
    ],
    updatedAtUnixMs: NOW,
  });
}

function localFixture(overrides?: {
  ready?: boolean;
  joined?: boolean;
  reconnecting?: boolean;
  measuredDriftMs?: number;
  clockSync?: {
    estimatedRttMs?: number;
    jitterMs?: number;
    confidence?: number;
    sampleCount?: number;
    fresh?: boolean;
  };
}) {
  const clock = createFakeRehearsalMonotonicClock(1_000);
  const controller = createRehearsalClientController({
    clock,
    rehearsalSessionId: SESSION_ID,
    participantId: "participant-a",
  });
  controller.join();
  for (let i = 0; i < 3; i += 1) {
    clock.advanceMs(100);
    controller.beginClockSample();
    controller.completeClockSample({
      type: "clockPong",
      rehearsalSessionId: SESSION_ID,
      clientOriginatedAtMs: clock.nowMs() - 20,
      serverReceivedAtMs: clock.nowMs() + 4_000,
      serverRepliedAtMs: clock.nowMs() + 4_002,
      clientReceivedAtMs: clock.nowMs(),
      serverSequence: i + 1,
    });
  }
  controller.reportReadiness({ ready: overrides?.ready ?? true });
  if (overrides?.reconnecting) {
    controller.reconnect();
  }
  const snapshot = controller.snapshot();
  return {
    ...snapshot,
    joined: overrides?.joined ?? snapshot.joined,
    reconnecting: overrides?.reconnecting ?? snapshot.reconnecting,
    ready: overrides?.ready ?? snapshot.ready,
    measuredDriftMs: overrides?.measuredDriftMs ?? snapshot.measuredDriftMs,
    clockSync: {
      ...snapshot.clockSync,
      ...(overrides?.clockSync ?? {}),
    },
  };
}

function projectionInput(overrides?: Partial<Parameters<typeof projectRehearsalSurfaceSnapshot>[0]>) {
  return {
    session: sessionFixture(),
    local: localFixture(),
    conductor: {
      displayName: "Conductor One",
      actorId: asCollaborationActorId("actor-conductor-118"),
    },
    technical: {
      projectionReady: true,
      audioEngineReady: true,
      samplesReady: true,
    },
    liveFingerprints: {
      sourceRevision: 12,
      scoreFingerprint: "score-fp-abcdef12",
      playbackProjectionFingerprint: "projection-fp-abcdef12",
      tempoMapFingerprint: "tempo-fp-abcdef12",
    },
    ...overrides,
  };
}

describe("Phase 11.8 — rehearsal readiness and UI-safe surface", () => {
  it("1. Projects session status and participant readiness counts", () => {
    const surface = projectRehearsalSurfaceSnapshot(projectionInput());
    expect(surface.sessionStatus).toBe("countingIn");
    expect(surface.participantCount).toBe(2);
    expect(surface.readyParticipantCount).toBe(1);
    expect(surface.notReadyParticipantCount).toBe(1);
  });

  it("2. Includes conductor display name and actor ID when provided", () => {
    const surface = projectRehearsalSurfaceSnapshot(projectionInput());
    expect(surface.conductorDisplayName).toBe("Conductor One");
    expect(surface.conductorActorId).toBe("actor-conductor-118");
  });

  it("3. Keeps user readiness separate from technical readiness", () => {
    const surface = projectRehearsalSurfaceSnapshot(
      projectionInput({
        local: localFixture({ ready: true }),
        technical: {
          projectionReady: false,
          audioEngineReady: true,
          samplesReady: true,
        },
      })
    );
    expect(surface.userReadiness.reportedReady).toBe(true);
    expect(surface.technicalReadiness.ready).toBe(false);
  });

  it("4. Requires projection, audio, samples, clock confidence, and fingerprint alignment for technical ready", () => {
    const ready = resolveRehearsalTechnicalReadiness(projectionInput());
    expect(ready.ready).toBe(true);
    const missingProjection = resolveRehearsalTechnicalReadiness(
      projectionInput({
        technical: {
          projectionReady: false,
          audioEngineReady: true,
          samplesReady: true,
        },
      })
    );
    expect(missingProjection.ready).toBe(false);
    const staleFingerprints = resolveRehearsalTechnicalReadiness(
      projectionInput({
        liveFingerprints: {
          sourceRevision: 99,
          scoreFingerprint: "score-fp-abcdef12",
          playbackProjectionFingerprint: "projection-fp-abcdef12",
          tempoMapFingerprint: "tempo-fp-abcdef12",
        },
      })
    );
    expect(staleFingerprints.sourceFingerprintAligned).toBe(false);
  });

  it("5. Buckets RTT, jitter, and confidence without exposing raw latency samples", () => {
    expect(bucketRehearsalRtt(40, 1)).toBe("good");
    expect(bucketRehearsalJitter(4, 1)).toBe("good");
    expect(
      bucketRehearsalConfidence({
        estimatedOffsetMs: 10,
        estimatedRttMs: 40,
        jitterMs: 4,
        confidence: 0.9,
        sampleCount: 3,
        lastUpdatedMonotonicMs: 1_000,
        fresh: true,
      })
    ).toBe("good");
    const surface = projectRehearsalSurfaceSnapshot(projectionInput());
    expect(surface.rttBucket).toBe("good");
    expect(JSON.stringify(surface)).not.toMatch(/clientOriginatedAtMs/);
  });

  it("6. Buckets drift using rehearsal drift policy thresholds", () => {
    expect(bucketRehearsalDrift(4)).toBe("good");
    expect(bucketRehearsalDrift(20)).toBe("fair");
    expect(bucketRehearsalDrift(80)).toBe("poor");
    expect(bucketRehearsalDrift(600)).toBe("critical");
  });

  it("7. Exposes count-in, loop state, and current musical position", () => {
    const surface = projectRehearsalSurfaceSnapshot(
      projectionInput({
        musicalPosition: anchor(MEASURE_A, 1, 4),
      })
    );
    expect(surface.countInMeasures).toBe(2);
    expect(surface.loopEnabled).toBe(true);
    expect(surface.loopRange?.start.measureId).toBe(MEASURE_A);
    expect(surface.currentMusicalPosition).toEqual(anchor(MEASURE_A, 1, 4));
  });

  it("8. Warns when live source fingerprints diverge from the pinned revision", () => {
    const surface = projectRehearsalSurfaceSnapshot(
      projectionInput({
        liveFingerprints: {
          sourceRevision: 13,
          scoreFingerprint: "score-fp-abcdef12",
          playbackProjectionFingerprint: "projection-fp-abcdef12",
          tempoMapFingerprint: "tempo-fp-abcdef12",
        },
      })
    );
    expect(surface.staleSourceWarning).toBe(true);
    expect(surface.pinnedSourceRevision).toBe(12);
  });

  it("9. Reports correction and reconnect/resync status", () => {
    const surface = projectRehearsalSurfaceSnapshot(
      projectionInput({
        local: {
          ...localFixture(),
          correction: {
            kind: "hardResync",
            measuredDriftMs: 200,
            reason: "Hard resync",
          },
          reconnecting: true,
        },
        bridge: {
          requestRearm: true,
          pausedForSync: true,
        },
      })
    );
    expect(surface.correctionState).toEqual({
      kind: "hardResync",
      active: true,
    });
    expect(surface.reconnectStatus).toBe("reconnecting");
    expect(surface.resyncStatus).toBe("requested");
  });

  it("10. Produces immutable bounded snapshots suitable for UI subscription", () => {
    const controller = createRehearsalSurfaceController(projectionInput());
    let notifications = 0;
    const unsubscribe = controller.subscribe(() => {
      notifications += 1;
    });
    controller.publish(projectionInput());
    controller.publish(projectionInput());
    unsubscribe();
    const snapshot = controller.getSnapshot();
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(rehearsalSurfaceSnapshotIsBounded(snapshot)).toBe(true);
    expect(notifications).toBe(0);
  });

  it("11. Rejects forbidden sensitive fields from UI-safe snapshots", () => {
    const snapshot = projectRehearsalSurfaceSnapshot(projectionInput());
    expect(rehearsalSurfaceSnapshotIsSerializable(snapshot)).toBe(true);
    expect(JSON.stringify(snapshot)).not.toMatch(
      /authToken|cookie|privateKey|operationPayload|scoreContent|WebSocket/i
    );
  });

  it("12. Surface source avoids WebSocket, Tone, and WebAudio dependencies", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/lib/collaboration/rehearsal/surface.ts"),
      "utf8"
    );
    expect(rehearsalSurfaceUsesNoAudioRuntime(source)).toBe(true);
  });
});
