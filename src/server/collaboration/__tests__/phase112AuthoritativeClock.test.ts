/**
 * Phase 11.2 — Authoritative rehearsal musical clock gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase112AuthoritativeClock.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { asProjectId, type MeasureId } from "@/types/orchestralScore";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing";
import { emptyTracks } from "@/types/music";
import { buildPlaybackTempoMap } from "@/lib/playback/buildPlaybackTempoMap";
import {
  createAuthoritativeRehearsalClock,
  createFakeCollaborationMonotonicClock,
  rehearsalClockUsesMonotonicSchedulingOnly,
  type CollaborationMonotonicClock,
  type RehearsalEpochPins,
  type RehearsalMusicalTimingContext,
} from "@/server/collaboration/rehearsal";

const AUDIT_NOW = 1_860_000_000_000;

function buildTiming(): RehearsalMusicalTimingContext {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId: asProjectId("phase112-rehearsal-clock"),
  });
  const doc = migrated.project.orchestralDocument!;
  const meterMap = buildEffectiveMeterMap(
    doc.timeline,
    migrated.project.scoreEvents,
    "4/4"
  );
  const built = buildTimelineDurationTopology({
    timeline: doc.timeline,
    meterMap,
  });
  if (!built.ok || !built.topology) throw new Error("topology build failed");
  const measureOrder = doc.timeline.measures.map((measure) => measure.id);
  const tempoMap = buildPlaybackTempoMap({
    scoreEvents: migrated.project.scoreEvents,
    topology: built.topology,
    measureOrder,
    fallbackTempo: 120,
  }).tempoMap;
  return {
    tempoMap,
    topology: built.topology,
    measureOrder,
  };
}

function pins(revision = 12): RehearsalEpochPins {
  return {
    sourceRevision: revision,
    scoreFingerprint: "score-fp-abcdef12",
    playbackProjectionFingerprint: "projection-fp-abcdef12",
    tempoMapFingerprint: "tempo-fp-abcdef12",
  };
}

function startPosition(
  measureOrder: readonly MeasureId[]
): { measureId: MeasureId; position: { numerator: number; denominator: number } } {
  return {
    measureId: measureOrder[0]!,
    position: { numerator: 0, denominator: 1 },
  };
}

describe("Phase 11.2 — authoritative rehearsal musical clock", () => {
  it("1. Advances rehearsal scheduling with a fake monotonic clock only", () => {
    const clock = createFakeCollaborationMonotonicClock(1_000);
    clock.advanceMs(250);
    expect(clock.nowMs()).toBe(1_250);
    const source = readFileSync(
      resolve(
        process.cwd(),
        "src/server/collaboration/rehearsal/authoritativeClock.ts"
      ),
      "utf8"
    );
    expect(rehearsalClockUsesMonotonicSchedulingOnly(source)).toBe(true);
  });

  it("2. Creates an epoch with pinned source revision and fingerprints", () => {
    const timing = buildTiming();
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: createFakeCollaborationMonotonicClock(0),
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    expect(clock.epoch().pins.sourceRevision).toBe(12);
    expect(clock.epoch().pins.scoreFingerprint).toBe("score-fp-abcdef12");
    expect(clock.epoch().generation).toBe(1);
  });

  it("3. Start transport creates a new generation and epoch anchor", () => {
    const timing = buildTiming();
    const monotonic = createFakeCollaborationMonotonicClock(500);
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    const result = clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.epoch.generation).toBe(2);
      expect(result.epoch.transportState).toBe("playing");
      expect(result.epoch.monotonicAnchorMs).toBe(500);
    }
  });

  it("4. Resume creates a new generation while preserving paused musical position", () => {
    const timing = buildTiming();
    const monotonic = createFakeCollaborationMonotonicClock(0);
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    monotonic.advanceMs(1_000);
    clock.apply({
      command: { type: "PAUSE" },
      auditAtUnixMs: AUDIT_NOW + 2,
      timing,
      livePins: pins(),
    });
    const pausedSeconds = clock.epoch().anchorScoreSeconds;
    const resumed = clock.apply({
      command: { type: "RESUME", pins: pins() },
      auditAtUnixMs: AUDIT_NOW + 3,
      timing,
      livePins: pins(),
    });
    expect(resumed.ok).toBe(true);
    if (resumed.ok) {
      expect(resumed.epoch.generation).toBe(3);
      expect(resumed.epoch.anchorScoreSeconds).toBe(pausedSeconds);
    }
  });

  it("5. Seek creates a new generation and bumps scheduling generation", () => {
    const timing = buildTiming();
    const monotonic = createFakeCollaborationMonotonicClock(0);
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    const before = clock.epoch().schedulingGeneration;
    const seekTarget = {
      measureId: timing.measureOrder[1]!,
      position: { numerator: 0, denominator: 1 },
    };
    const seeked = clock.apply({
      command: {
        type: "SEEK",
        position: seekTarget,
        expectedSchedulingGeneration: before,
        pins: pins(),
      },
      auditAtUnixMs: AUDIT_NOW + 2,
      timing,
      livePins: pins(),
    });
    expect(seeked.ok).toBe(true);
    if (seeked.ok) {
      expect(seeked.epoch.generation).toBe(3);
      expect(seeked.epoch.schedulingGeneration).toBe(before + 1);
      expect(seeked.epoch.musicalPosition.measureId).toBe(seekTarget.measureId);
    }
  });

  it("6. Pause holds the exact musical position at pause time", () => {
    const timing = buildTiming();
    const monotonic = createFakeCollaborationMonotonicClock(0);
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
        playbackRateMultiplier: 1,
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    monotonic.advanceMs(2_000);
    clock.apply({
      command: { type: "PAUSE" },
      auditAtUnixMs: AUDIT_NOW + 2,
      timing,
      livePins: pins(),
    });
    const paused = clock.resolvePosition({ timing });
    monotonic.advanceMs(5_000);
    const stillPaused = clock.resolvePosition({ timing });
    expect(paused.ok && stillPaused.ok).toBe(true);
    if (paused.ok && stillPaused.ok) {
      expect(stillPaused.value.scoreSeconds).toBe(paused.value.scoreSeconds);
      expect(stillPaused.value.musicalPosition).toEqual(
        paused.value.musicalPosition
      );
    }
  });

  it("7. Client resolves musical position locally from epoch anchor", () => {
    const timing = buildTiming();
    const monotonic = createFakeCollaborationMonotonicClock(1_000);
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    monotonic.advanceMs(1_000);
    const resolved = clock.resolvePosition({ timing });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.value.scoreSeconds).toBeGreaterThan(0);
      expect(resolved.value.domain).toBe("score");
    }
  });

  it("8. Rejects seek commands with stale scheduling generation", () => {
    const timing = buildTiming();
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: createFakeCollaborationMonotonicClock(0),
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    const stale = clock.apply({
      command: {
        type: "SEEK",
        position: startPosition(timing.measureOrder),
        expectedSchedulingGeneration: 0,
        pins: pins(),
      },
      auditAtUnixMs: AUDIT_NOW + 2,
      timing,
      livePins: pins(),
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.code).toBe("STALE_GENERATION");
  });

  it("9. Rejects non-finite elapsed durations", () => {
    const timing = buildTiming();
    let broken = false;
    const monotonic: CollaborationMonotonicClock = {
      nowMs() {
        return broken ? Number.NaN : 0;
      },
    };
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    broken = true;
    const resolved = clock.resolvePosition({ timing });
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) expect(resolved.code).toBe("NON_FINITE_VALUE");
  });

  it("10. Rejects negative count-in durations", () => {
    const timing = buildTiming();
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: createFakeCollaborationMonotonicClock(0),
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    const result = clock.apply({
      command: {
        type: "START_COUNT_IN",
        countInMeasures: 2,
        countInDurationSeconds: -1,
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("INVALID_DURATION");
  });

  it("11. Count-in stays in negative score domain without changing score anchor", () => {
    const timing = buildTiming();
    const monotonic = createFakeCollaborationMonotonicClock(0);
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START_COUNT_IN",
        countInMeasures: 2,
        countInDurationSeconds: 4,
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    const resolved = clock.resolvePosition({ timing });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.value.domain).toBe("countIn");
      expect(resolved.value.scoreSeconds).toBeLessThan(0);
      expect(resolved.value.musicalPosition).toEqual(
        startPosition(timing.measureOrder)
      );
    }
  });

  it("12. Count-in advances toward zero without mutating pinned score revision", () => {
    const timing = buildTiming();
    const monotonic = createFakeCollaborationMonotonicClock(0);
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(20),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START_COUNT_IN",
        countInMeasures: 1,
        countInDurationSeconds: 2,
        pins: pins(20),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(20),
    });
    monotonic.advanceMs(1_000);
    const resolved = clock.resolvePosition({ timing });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.value.scoreSeconds).toBe(-1);
      expect(clock.epoch().pins.sourceRevision).toBe(20);
    }
  });

  it("13. Loop wrap is deterministic and increments loop epoch", () => {
    const timing = buildTiming();
    const monotonic = createFakeCollaborationMonotonicClock(0);
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    const loop = {
      start: startPosition(timing.measureOrder),
      end: {
        measureId: timing.measureOrder[0]!,
        position: { numerator: 1, denominator: 2 },
      },
    };
    clock.apply({
      command: { type: "SET_LOOP", loop },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 2,
      timing,
      livePins: pins(),
    });
    monotonic.advanceMs(10_000);
    const first = clock.resolvePosition({ timing });
    monotonic.setMs(monotonic.nowMs());
    const second = clock.resolvePosition({ timing });
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.value.loopEpoch).toBeGreaterThan(0);
      expect(second.value.loopEpoch).toBe(first.value.loopEpoch);
    }
  });

  it("14. Returns stale-source when live revision changes during active transport", () => {
    const timing = buildTiming();
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: createFakeCollaborationMonotonicClock(0),
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(10),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START",
        pins: pins(10),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(10),
    });
    const stale = clock.apply({
      command: { type: "PAUSE" },
      auditAtUnixMs: AUDIT_NOW + 2,
      timing,
      livePins: pins(11),
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.code).toBe("STALE_SOURCE");
      expect(stale.epoch.pins.sourceRevision).toBe(10);
    }
  });

  it("15. Exposes epoch snapshots only and never continuous tick scheduling", () => {
    const timing = buildTiming();
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: createFakeCollaborationMonotonicClock(0),
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    expect(typeof clock.epoch).toBe("function");
    expect(typeof clock.resolvePosition).toBe("function");
    expect("publishTick" in clock).toBe(false);
    expect("scheduleContinuousTicks" in clock).toBe(false);
  });

  it("16. Records wall-clock audit metadata separately from monotonic scheduling", () => {
    const timing = buildTiming();
    const monotonic = createFakeCollaborationMonotonicClock(42);
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: monotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    const started = clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 99,
      timing,
      livePins: pins(),
    });
    expect(started.ok).toBe(true);
    if (started.ok) {
      expect(started.epoch.auditAtUnixMs).toBe(AUDIT_NOW + 99);
      expect(started.epoch.monotonicAnchorMs).toBe(42);
    }
  });

  it("17. Stop invalidates scheduling generation for stale command rejection", () => {
    const timing = buildTiming();
    const clock = createAuthoritativeRehearsalClock({
      monotonicClock: createFakeCollaborationMonotonicClock(0),
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    clock.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    const generation = clock.epoch().schedulingGeneration;
    clock.apply({
      command: { type: "STOP" },
      auditAtUnixMs: AUDIT_NOW + 2,
      timing,
      livePins: pins(),
    });
    expect(clock.epoch().schedulingGeneration).toBe(generation + 1);
  });

  it("18. Scales elapsed score time by the session playback-rate multiplier", () => {
    const timing = buildTiming();
    const fastMonotonic = createFakeCollaborationMonotonicClock(0);
    const fast = createAuthoritativeRehearsalClock({
      monotonicClock: fastMonotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    fast.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
        playbackRateMultiplier: 2,
      },
      auditAtUnixMs: AUDIT_NOW + 1,
      timing,
      livePins: pins(),
    });
    fastMonotonic.advanceMs(1_000);
    const fastResolved = fast.resolvePosition({ timing });

    const slowMonotonic = createFakeCollaborationMonotonicClock(0);
    const slow = createAuthoritativeRehearsalClock({
      monotonicClock: slowMonotonic,
      auditAtUnixMs: AUDIT_NOW,
      pins: pins(),
      position: startPosition(timing.measureOrder),
      timing,
    });
    slow.apply({
      command: {
        type: "START",
        pins: pins(),
        position: startPosition(timing.measureOrder),
        playbackRateMultiplier: 1,
      },
      auditAtUnixMs: AUDIT_NOW + 2,
      timing,
      livePins: pins(),
    });
    slowMonotonic.advanceMs(1_000);
    const slowResolved = slow.resolvePosition({ timing });

    expect(fastResolved.ok && slowResolved.ok).toBe(true);
    if (fastResolved.ok && slowResolved.ok) {
      expect(fastResolved.value.scoreSeconds).toBeGreaterThan(
        slowResolved.value.scoreSeconds
      );
    }
  });
});
