/**
 * Phase 6.11 — Playback stress gate (manual / pre-release).
 *
 * Run: npm run test:playback-stress
 *
 * Uses deterministic mock backends and virtual time only.
 * Not included in default `npm test` CI path due to ~50k schedule-item volume.
 */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_REALTIME_SCHEDULER_CONFIGURATION,
  applyTransportAction,
  buildPlaybackScheduleItems,
  createRealtimeSchedulerState,
  panicRealtimeScheduler,
  resolveActiveVoiceSnapshots,
  tickRealtimeScheduler,
  tickTransportPosition,
} from "@/lib/playback";
import {
  buildInterpretationStack,
  buildMigratedFixture,
  buildSoakTracks,
  playbackInput,
  symphonyOrchestraDocument,
  virtualClockSession,
} from "./phase610IntegrationHarness";

const STRESS_TARGET_EVENTS = 50_000;
const STRESS_SCHEDULER_TICKS = 2_000;
const STRESS_MAX_SCHEDULED_KEYS = 10_000;
const STRESS_MAX_DIAGNOSTICS_PER_TICK = 512;

describe("Phase 6.11 — Playback stress gate", () => {
  it("virtual-time: 50k+ projected schedule items complete without wall clock", () => {
    const { instruments } = symphonyOrchestraDocument();
    const visible = instruments.filter((inst) => inst.visible);
    const tracks = buildSoakTracks(visible, {
      notesPerInstrument: 30,
      beatsPerNote: 0.25,
    });
    const notes = Object.values(tracks).flat();
    const { migrated } = buildMigratedFixture({ notes, projectId: "phase611-stress" });
    const stack = buildInterpretationStack(playbackInput(migrated, tracks));

    expect(stack.interpretation.events.length).toBeGreaterThan(100);

    const latency = Object.freeze({
      outputLatencySeconds: 0,
      processingLatencySeconds: 0,
      totalCompensationSeconds: 0,
    });

    let totalPlanItems = 0;
    const epochsNeeded = Math.ceil(STRESS_TARGET_EVENTS / stack.interpretation.events.length);
    for (let epoch = 0; epoch < epochsNeeded; epoch++) {
      const plan = buildPlaybackScheduleItems({
        events: stack.interpretation.events,
        tempoMap: stack.tempoMap,
        routingTargets: stack.routingTargets,
        sampleResolutions: stack.sampleResolutions,
        schedulingEpoch: epoch,
        loopEpoch: 0,
        latency,
        windowStartSeconds: 0,
        windowEndSeconds: 600,
      });
      totalPlanItems += plan.items.length;
    }

    expect(totalPlanItems).toBeGreaterThanOrEqual(STRESS_TARGET_EVENTS);
  });

  it("virtual-time: scheduler queue bounded, no duplicate growth, voices clear on panic", () => {
    const { instruments } = symphonyOrchestraDocument();
    const visible = instruments.filter((inst) => inst.visible).slice(0, 12);
    const tracks = buildSoakTracks(visible, {
      notesPerInstrument: 20,
      beatsPerNote: 0.25,
    });
    const notes = Object.values(tracks).flat();
    const { migrated } = buildMigratedFixture({ notes, projectId: "phase611-sched" });
    const stack = buildInterpretationStack(playbackInput(migrated, tracks));
    const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);

    let state = createRealtimeSchedulerState();
    let session = applyTransportAction(ctx.session, { type: "PLAY" }, ctx).session;
    let maxScheduledKeys = 0;
    let maxDiagnostics = 0;

    for (let tick = 0; tick < STRESS_SCHEDULER_TICKS; tick++) {
      ctx.clock.advance(0.05);
      const result = tickRealtimeScheduler({
        state,
        session,
        clock: ctx.clock,
        tempoMap: stack.tempoMap,
        events: stack.interpretation.events,
        routingTargets: stack.routingTargets,
        sampleResolutions: stack.sampleResolutions,
        latency: {
          outputLatencySeconds: 0,
          processingLatencySeconds: 0,
          totalCompensationSeconds: 0,
        },
        backend: ctx.backend,
        backendPrepared: true,
        config: DEFAULT_REALTIME_SCHEDULER_CONFIGURATION,
      });
      state = result.state;
      session = tickTransportPosition(session, ctx).session;
      maxScheduledKeys = Math.max(maxScheduledKeys, state.scheduledKeys.size);
      maxDiagnostics = Math.max(maxDiagnostics, result.diagnostics.length);
      expect(result.commands.length).toBeLessThanOrEqual(
        DEFAULT_REALTIME_SCHEDULER_CONFIGURATION.maximumBatchSize
      );
    }

    session = applyTransportAction(session, { type: "STOP" }, ctx).session;
    const panicked = panicRealtimeScheduler({
      state,
      session,
      clock: ctx.clock,
      backend: ctx.backend,
    });

    expect(maxScheduledKeys).toBeLessThan(STRESS_MAX_SCHEDULED_KEYS);
    expect(maxDiagnostics).toBeLessThanOrEqual(STRESS_MAX_DIAGNOSTICS_PER_TICK);
    expect(maxScheduledKeys).toBeLessThan(STRESS_SCHEDULER_TICKS);
    expect(panicked.state.scheduledKeys.size).toBe(0);
    expect(resolveActiveVoiceSnapshots(panicked.state)).toEqual([]);
  });
});
