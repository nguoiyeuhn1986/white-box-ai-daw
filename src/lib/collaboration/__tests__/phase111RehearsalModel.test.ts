/**
 * Phase 11.1 — Canonical collaborative rehearsal model gate.
 *
 * Run: npx vitest run src/lib/collaboration/__tests__/phase111RehearsalModel.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { MeasureId } from "@/types/orchestralScore";
import {
  REHEARSAL_RUNTIME_PERSISTENCE_FORBIDDEN_FIELDS,
  asRehearsalParticipantId,
  asRehearsalSessionId,
  createPersistedCollaborationProjectState,
  createRehearsalSession,
  validateRehearsalLoopRange,
  validateRehearsalMusicalAnchor,
  validateRehearsalReconnectPolicy,
  validateRehearsalSession,
  normalizeRehearsalParticipantReadiness,
} from "@/lib/collaboration";
import { PROJECT_ID } from "./phase8CollaborationHarness";

const NOW = 1_850_000_000_000;
const MEASURE_A = "measure-a" as MeasureId;
const MEASURE_B = "measure-b" as MeasureId;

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
    sessionId: "rehearsal-session-1",
    epochId: "rehearsal-epoch-1",
    projectId: PROJECT_ID,
    transportState: "armed",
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
    ],
    updatedAtUnixMs: NOW,
  });
}

describe("Phase 11.1 — canonical collaborative rehearsal model", () => {
  it("1. Valid rehearsal ids are branded without transformation", () => {
    expect(String(asRehearsalSessionId("rehearsal:session-1"))).toBe(
      "rehearsal:session-1"
    );
  });

  it("2. Unsafe rehearsal ids are rejected", () => {
    expect(() => asRehearsalSessionId("../escape")).toThrow(/safe ASCII/);
    expect(() => asRehearsalParticipantId("white space")).toThrow(/safe ASCII/);
  });

  it("3. Creates a rehearsal session with pinned revisions and fingerprints", () => {
    const session = sessionFixture();
    expect(session.pinnedSourceRevision).toBe(12);
    expect(session.scoreFingerprint).toBe("score-fp-abcdef12");
    expect(session.playbackProjectionFingerprint).toBe("projection-fp-abcdef12");
    expect(session.tempoMapFingerprint).toBe("tempo-fp-abcdef12");
    expect(session.serverCommandSequence).toBe(4);
    expect(session.transportGeneration).toBe(2);
    expect(session.transportState).toBe("armed");
  });

  it("4. Rehearsal session state is deep-frozen and immutable", () => {
    const session = sessionFixture();
    expect(Object.isFrozen(session)).toBe(true);
    expect(Object.isFrozen(session.participants)).toBe(true);
    expect(() => {
      (session as { transportState: string }).transportState = "playing";
    }).toThrow();
  });

  it("5. Rejects non-finite or negative timestamps", () => {
    expect(() =>
      createRehearsalSession({
        sessionId: "rehearsal-session-ts",
        epochId: "rehearsal-epoch-ts",
        projectId: PROJECT_ID,
        pinnedSourceRevision: 0,
        scoreFingerprint: "score-fp-abcdef12",
        playbackProjectionFingerprint: "projection-fp-abcdef12",
        tempoMapFingerprint: "tempo-fp-abcdef12",
        musicalAnchor: anchor(MEASURE_A, 0),
        updatedAtUnixMs: -1,
      })
    ).toThrow(/updatedAtUnixMs/);
    expect(() =>
      normalizeRehearsalParticipantReadiness({
        participantId: asRehearsalParticipantId("participant-a"),
        ready: false,
        reportedAtUnixMs: Number.NaN,
      })
    ).toThrow(/reportedAtUnixMs/);
  });

  it("6. Rejects invalid musical anchor positions", () => {
    expect(() =>
      validateRehearsalMusicalAnchor(anchor(MEASURE_A, -1))
    ).toThrow(/non-negative/);
    expect(() =>
      validateRehearsalMusicalAnchor({
        measureId: MEASURE_A,
        position: { numerator: 1, denominator: 0 },
      })
    ).toThrow(/safe integer/);
  });

  it("7. Rejects playback-rate multipliers outside rehearsal bounds", () => {
    expect(() =>
      createRehearsalSession({
        sessionId: "rehearsal-session-2",
        epochId: "rehearsal-epoch-2",
        projectId: PROJECT_ID,
        pinnedSourceRevision: 1,
        scoreFingerprint: "score-fp-abcdef12",
        playbackProjectionFingerprint: "projection-fp-abcdef12",
        tempoMapFingerprint: "tempo-fp-abcdef12",
        musicalAnchor: anchor(MEASURE_A, 0),
        playbackRateMultiplier: 8,
        updatedAtUnixMs: NOW,
      })
    ).toThrow(/playbackRateMultiplier/);
  });

  it("8. Rejects loop ranges where start is not before end", () => {
    expect(() =>
      validateRehearsalLoopRange({
        start: anchor(MEASURE_A, 2),
        end: anchor(MEASURE_A, 1),
      })
    ).toThrow(/loop start/);
    expect(() =>
      validateRehearsalLoopRange({
        start: anchor(MEASURE_B, 0),
        end: anchor(MEASURE_A, 0),
      })
    ).toThrow(/loop start/);
  });

  it("9. Validates optional count-in measures within policy", () => {
    const session = createRehearsalSession({
      sessionId: "rehearsal-session-3",
      epochId: "rehearsal-epoch-3",
      projectId: PROJECT_ID,
      pinnedSourceRevision: 0,
      scoreFingerprint: "score-fp-abcdef12",
      playbackProjectionFingerprint: "projection-fp-abcdef12",
      tempoMapFingerprint: "tempo-fp-abcdef12",
      musicalAnchor: anchor(MEASURE_A, 0),
      countInMeasures: 4,
      updatedAtUnixMs: NOW,
    });
    expect(session.countInMeasures).toBe(4);
    expect(() =>
      createRehearsalSession({
        sessionId: "rehearsal-session-4",
        epochId: "rehearsal-epoch-4",
        projectId: PROJECT_ID,
        pinnedSourceRevision: 0,
        scoreFingerprint: "score-fp-abcdef12",
        playbackProjectionFingerprint: "projection-fp-abcdef12",
        tempoMapFingerprint: "tempo-fp-abcdef12",
        musicalAnchor: anchor(MEASURE_A, 0),
        countInMeasures: 99,
        updatedAtUnixMs: NOW,
      })
    ).toThrow(/countInMeasures/);
  });

  it("10. Validates reconnect policy backoff and jitter bounds", () => {
    const policy = validateRehearsalReconnectPolicy({
      maxAttempts: 5,
      initialBackoffMs: 100,
      maxBackoffMs: 2_000,
      jitterRatio: 0.15,
    });
    expect(policy.maxAttempts).toBe(5);
    expect(() =>
      validateRehearsalReconnectPolicy({
        maxAttempts: 1,
        initialBackoffMs: 500,
        maxBackoffMs: 100,
        jitterRatio: 0.1,
      })
    ).toThrow(/maxBackoffMs/);
    expect(() =>
      validateRehearsalReconnectPolicy({
        maxAttempts: 1,
        initialBackoffMs: 100,
        maxBackoffMs: 500,
        jitterRatio: 1.5,
      })
    ).toThrow(/jitterRatio/);
  });

  it("11. Normalizes participant readiness and device-latency metadata", () => {
    const participant = normalizeRehearsalParticipantReadiness({
      participantId: asRehearsalParticipantId("participant-b"),
      ready: true,
      reportedAtUnixMs: NOW,
      deviceLatencyMs: 18,
    });
    expect(participant.deviceLatencyMs).toBe(18);
    expect(() =>
      normalizeRehearsalParticipantReadiness({
        participantId: asRehearsalParticipantId("participant-c"),
        ready: false,
        reportedAtUnixMs: NOW,
        deviceLatencyMs: 120_000,
      })
    ).toThrow(/deviceLatencyMs/);
  });

  it("12. Rejects invalid server command sequence and transport generation", () => {
    expect(() =>
      createRehearsalSession({
        sessionId: "rehearsal-session-5",
        epochId: "rehearsal-epoch-5",
        projectId: PROJECT_ID,
        pinnedSourceRevision: 0,
        scoreFingerprint: "score-fp-abcdef12",
        playbackProjectionFingerprint: "projection-fp-abcdef12",
        tempoMapFingerprint: "tempo-fp-abcdef12",
        musicalAnchor: anchor(MEASURE_A, 0),
        serverCommandSequence: -1,
        updatedAtUnixMs: NOW,
      })
    ).toThrow(/serverCommandSequence/);
    expect(() =>
      createRehearsalSession({
        sessionId: "rehearsal-session-6",
        epochId: "rehearsal-epoch-6",
        projectId: PROJECT_ID,
        pinnedSourceRevision: 0,
        scoreFingerprint: "score-fp-abcdef12",
        playbackProjectionFingerprint: "projection-fp-abcdef12",
        tempoMapFingerprint: "tempo-fp-abcdef12",
        musicalAnchor: anchor(MEASURE_A, 0),
        transportGeneration: 0,
        updatedAtUnixMs: NOW,
      })
    ).toThrow(/transportGeneration/);
    expect(validateRehearsalSession(sessionFixture()).transportGeneration).toBe(2);
  });

  it("13. Keeps live rehearsal fields out of persisted project state", () => {
    const persisted = createPersistedCollaborationProjectState({
      enabled: true,
      projectId: PROJECT_ID,
    });
    const serialized = JSON.stringify(persisted);
    for (const field of REHEARSAL_RUNTIME_PERSISTENCE_FORBIDDEN_FIELDS) {
      expect(serialized).not.toContain(`"${field}"`);
    }
    expect(serialized).not.toMatch(/rehearsalSession|transportGeneration|musicalAnchor/);
  });

  it("14. Rehearsal model sources avoid websocket, redis, tone, react, and server imports", () => {
    const files = [
      "src/lib/collaboration/rehearsal/types.ts",
      "src/lib/collaboration/rehearsal/identity.ts",
      "src/lib/collaboration/rehearsal/session.ts",
      "src/lib/collaboration/rehearsal/index.ts",
    ];
    const forbidden =
      /from ["']@\/server\/|from ["']react|from ["']tone|WebSocket|redis|repository/i;
    for (const file of files) {
      const source = readFileSync(resolve(process.cwd(), file), "utf8");
      expect(source).not.toMatch(forbidden);
    }
  });
});
