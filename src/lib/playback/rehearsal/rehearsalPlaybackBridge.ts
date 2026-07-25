/**
 * Phase 11.7 — Rehearsal playback engine bridge.
 *
 * Reuses the Phase 6 transport, realtime scheduler, and voice lifecycle.
 * Emits provider-neutral rehearsal commands while driving the existing engine.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import type { RehearsalDriftCorrectionPlan } from "@/lib/collaboration/rehearsal/driftCorrection";
import type { MonotonicPlaybackClock } from "../clock";
import type { PlaybackDiagnostic } from "../diagnostics";
import type { InterpretedNoteParameters } from "../interpretationTypes";
import type { PlaybackAudioBackend } from "../playbackBackendTypes";
import type { PlaybackRoutingTargetId } from "../identity";
import type { ResolveSampleArticulationResult } from "../sampleLibraryTypes";
import type { PlaybackTempoMap } from "../tempoMapTypes";
import type { PlaybackControlEvent } from "../types";
import {
  applyTransportAction,
  createTransportSession,
  tickTransportPosition,
  type TransportSession,
} from "../transportStateMachine";
import {
  createRealtimeSchedulerState,
  panicRealtimeScheduler,
  reconcileSchedulerOnSeek,
  tickRealtimeScheduler,
} from "../realtimeScheduler";
import {
  DEFAULT_REALTIME_SCHEDULER_CONFIGURATION,
  type RealtimeSchedulerConfiguration,
  type RealtimeSchedulerState,
} from "../schedulerTypes";
import {
  boundRehearsalCorrectionMultiplier,
  DEFAULT_REHEARSAL_SCHEDULING_POLICY,
  planRehearsalCorrectionCommands,
  planRehearsalTransportCommand,
  rehearsalPlaybackPinsMatchStack,
  validateRehearsalSchedulingPolicy,
  type RehearsalClockEstimator,
  type RehearsalPlaybackCommand,
  type RehearsalPlaybackEpochPins,
  type RehearsalSchedulingPolicy,
  type RehearsalTransportDirectiveKind,
} from "./rehearsalScheduling";

export type RehearsalPlaybackStack = Readonly<{
  events: readonly InterpretedNoteParameters[];
  tempoMap: PlaybackTempoMap;
  topology: TimelineDurationTopology;
  measureOrder: readonly MeasureId[];
  routingTargets: Readonly<Record<string, PlaybackRoutingTargetId>>;
  sampleResolutions: Readonly<Record<string, ResolveSampleArticulationResult>>;
  controlEvents?: readonly PlaybackControlEvent[];
  projectionFingerprint: string;
  tempoMapFingerprint: string;
  sourceRevision: number;
  scoreFingerprint: string;
}>;

export type RehearsalPlaybackBridgeSnapshot = Readonly<{
  session: TransportSession;
  schedulerState: RealtimeSchedulerState;
  emittedCommands: readonly RehearsalPlaybackCommand[];
  requestRearm: boolean;
  pausedForSync: boolean;
  sessionRateMultiplier: number;
  correctionMultiplier: number;
  epochId?: string;
  transportGeneration: number;
  schedulingGeneration: number;
  pins: RehearsalPlaybackEpochPins;
}>;

type QueuedBridgeExecution = Readonly<{
  command: RehearsalPlaybackCommand;
  executeAtSeconds: number;
}>;

export type RehearsalPlaybackBridgeTickResult = Readonly<{
  snapshot: RehearsalPlaybackBridgeSnapshot;
  diagnostics: readonly PlaybackDiagnostic[];
}>;

export type RehearsalPlaybackBridge = Readonly<{
  armAt(input: {
    serverTargetMs: number;
    position: GlobalRationalPosition;
    pins: RehearsalPlaybackEpochPins;
    epochId: string;
    transportGeneration: number;
    schedulingGeneration: number;
  }): RehearsalPlaybackBridgeTickResult;
  startAt(input: {
    serverTargetMs: number;
    position: GlobalRationalPosition;
    pins: RehearsalPlaybackEpochPins;
    epochId: string;
    transportGeneration: number;
    schedulingGeneration: number;
    sessionRateMultiplier?: number;
  }): RehearsalPlaybackBridgeTickResult;
  pauseAt(input: { serverTargetMs: number }): RehearsalPlaybackBridgeTickResult;
  seekAt(input: {
    serverTargetMs: number;
    position: GlobalRationalPosition;
    pins: RehearsalPlaybackEpochPins;
    epochId: string;
    transportGeneration: number;
    schedulingGeneration: number;
  }): RehearsalPlaybackBridgeTickResult;
  stopAt(input: { serverTargetMs: number }): RehearsalPlaybackBridgeTickResult;
  applySynchronizationPlan(input: {
    correction: RehearsalDriftCorrectionPlan;
    serverTargetMs?: number;
    position?: GlobalRationalPosition;
    pins: RehearsalPlaybackEpochPins;
    epochId: string;
    transportGeneration: number;
    schedulingGeneration: number;
  }): RehearsalPlaybackBridgeTickResult;
  replaceEpoch(input: {
    epochId: string;
    transportGeneration: number;
    schedulingGeneration: number;
    pins?: RehearsalPlaybackEpochPins;
  }): RehearsalPlaybackBridgeTickResult;
  tick(): RehearsalPlaybackBridgeTickResult;
  snapshot(): RehearsalPlaybackBridgeSnapshot;
}>;

function freezeSnapshot(snapshot: RehearsalPlaybackBridgeSnapshot): RehearsalPlaybackBridgeSnapshot {
  return Object.freeze({
    ...snapshot,
    emittedCommands: Object.freeze([...snapshot.emittedCommands]),
  });
}

function effectivePlaybackRate(
  sessionRateMultiplier: number,
  correctionMultiplier: number
): number {
  return sessionRateMultiplier * correctionMultiplier;
}

export function createRehearsalPlaybackBridge(input: {
  stack: RehearsalPlaybackStack;
  backend: PlaybackAudioBackend;
  clock: MonotonicPlaybackClock;
  clockEstimator: RehearsalClockEstimator;
  pins: RehearsalPlaybackEpochPins;
  schedulingPolicy?: RehearsalSchedulingPolicy;
  schedulerConfiguration?: RealtimeSchedulerConfiguration;
  sessionRateMultiplier?: number;
  backendPrepared?: boolean;
}): RehearsalPlaybackBridge {
  const stack = input.stack;
  const policy = validateRehearsalSchedulingPolicy(
    input.schedulingPolicy ?? DEFAULT_REHEARSAL_SCHEDULING_POLICY
  );
  const schedulerConfiguration =
    input.schedulerConfiguration ?? DEFAULT_REALTIME_SCHEDULER_CONFIGURATION;

  let session = createTransportSession({
    measureId: stack.measureOrder[0],
  });
  let schedulerState = createRealtimeSchedulerState();
  let emittedCommands: RehearsalPlaybackCommand[] = [];
  let queuedExecutions: QueuedBridgeExecution[] = [];
  let requestRearm = false;
  let pausedForSync = false;
  let sessionRateMultiplier = input.sessionRateMultiplier ?? 1;
  let correctionMultiplier = 1;
  let epochId: string | undefined;
  let transportGeneration = 0;
  let schedulingGeneration = 0;
  let pins = input.pins;

  const transportContext = () => ({
    clock: input.clock,
    tempoMap: stack.tempoMap,
    topology: stack.topology,
    measureOrder: stack.measureOrder,
    controlEvents: stack.controlEvents,
  });

  const schedulerTickInput = () => ({
    state: schedulerState,
    session,
    clock: input.clock,
    tempoMap: stack.tempoMap,
    events: stack.events,
    routingTargets: stack.routingTargets,
    sampleResolutions: stack.sampleResolutions,
    latency: input.backend.getLatency(),
    backend: input.backend,
    backendPrepared: input.backendPrepared ?? true,
    configuration: schedulerConfiguration,
  });

  const buildSnapshot = (): RehearsalPlaybackBridgeSnapshot =>
    freezeSnapshot({
      session,
      schedulerState,
      emittedCommands,
      requestRearm,
      pausedForSync,
      sessionRateMultiplier,
      correctionMultiplier,
      epochId,
      transportGeneration,
      schedulingGeneration,
      pins,
    });

  const emit = (command: RehearsalPlaybackCommand) => {
    const frozen = Object.freeze({ ...command });
    emittedCommands = [...emittedCommands, frozen];
    const dueNow =
      frozen.localAudioTimeSeconds <=
      input.clock.nowSeconds() + policy.minimumLeadTimeSeconds + 1e-6;
    if (dueNow) {
      executeCommand(frozen);
      return;
    }
    queuedExecutions = [
      ...queuedExecutions,
      Object.freeze({
        command: frozen,
        executeAtSeconds: frozen.localAudioTimeSeconds,
      }),
    ];
  };

  const pinsAreCurrent = (nextPins: RehearsalPlaybackEpochPins): boolean =>
    rehearsalPlaybackPinsMatchStack({
      pins: nextPins,
      projectionFingerprint: stack.projectionFingerprint,
      tempoMapFingerprint: stack.tempoMapFingerprint,
      sourceRevision: stack.sourceRevision,
      scoreFingerprint: stack.scoreFingerprint,
    });

  const pauseForStaleSource = (reason: string): RehearsalPlaybackBridgeTickResult => {
    pausedForSync = true;
    requestRearm = true;
    const pauseCommand = planRehearsalTransportCommand({
      kind: "pause",
      serverTargetMs: input.clock.nowSeconds() * 1_000,
      clockEstimator: input.clockEstimator,
      localAudioClockSeconds: input.clock.nowSeconds(),
      policy,
      reason,
    });
    emit(pauseCommand);
    return processDueExecutions();
  };

  const applyEffectiveRate = () => {
    const rate = effectivePlaybackRate(sessionRateMultiplier, correctionMultiplier);
    const result = applyTransportAction(
      session,
      { type: "SET_PLAYBACK_RATE", rate },
      transportContext()
    );
    session = result.session;
  };

  const executeCommand = (command: RehearsalPlaybackCommand) => {
    switch (command.kind) {
      case "armAt": {
        if (command.position) {
          const seek = applyTransportAction(
            session,
            { type: "SEEK", position: command.position },
            transportContext()
          );
          session = seek.session;
        }
        const stop = applyTransportAction(session, { type: "STOP" }, transportContext());
        session = stop.session;
        break;
      }
      case "startAt": {
        if (command.position) {
          const seek = applyTransportAction(
            session,
            { type: "SEEK", position: command.position },
            transportContext()
          );
          session = seek.session;
        }
        if (command.sessionRateMultiplier !== undefined) {
          sessionRateMultiplier = command.sessionRateMultiplier;
        }
        applyEffectiveRate();
        const play = applyTransportAction(session, { type: "PLAY" }, transportContext());
        session = play.session;
        break;
      }
      case "pauseAt": {
        const pause = applyTransportAction(session, { type: "PAUSE" }, transportContext());
        session = pause.session;
        pausedForSync = true;
        break;
      }
      case "seekAt": {
        if (command.position) {
          const seek = applyTransportAction(
            session,
            { type: "SEEK", position: command.position },
            transportContext()
          );
          session = seek.session;
        }
        schedulerState = reconcileSchedulerOnSeek({
          state: schedulerState,
          session,
          clock: input.clock,
          events: stack.events,
          tempoMap: stack.tempoMap,
          controlEvents: stack.controlEvents,
          topology: stack.topology,
          backend: input.backend,
        });
        break;
      }
      case "stopAt": {
        const stop = applyTransportAction(session, { type: "STOP" }, transportContext());
        session = stop.session;
        const panic = panicRealtimeScheduler({
          state: schedulerState,
          session,
          clock: input.clock,
          backend: input.backend,
        });
        schedulerState = panic.state;
        pausedForSync = false;
        break;
      }
      case "setTemporaryCorrectionRate": {
        correctionMultiplier = boundRehearsalCorrectionMultiplier(
          command.correctionRate ?? 1,
          policy
        );
        applyEffectiveRate();
        break;
      }
      case "clearCorrection": {
        correctionMultiplier = 1;
        if (command.sessionRateMultiplier !== undefined) {
          sessionRateMultiplier = command.sessionRateMultiplier;
        }
        applyEffectiveRate();
        break;
      }
      case "replaceEpoch": {
        if (
          command.transportGeneration !== undefined &&
          command.transportGeneration < transportGeneration
        ) {
          break;
        }
        if (
          command.transportGeneration === transportGeneration &&
          command.schedulingGeneration !== undefined &&
          command.schedulingGeneration < schedulingGeneration
        ) {
          break;
        }
        epochId = command.epochId ?? epochId;
        if (command.transportGeneration !== undefined) {
          transportGeneration = command.transportGeneration;
        }
        if (command.schedulingGeneration !== undefined) {
          schedulingGeneration = command.schedulingGeneration;
          session = Object.freeze({
            ...session,
            schedulingEpoch: schedulingGeneration,
          });
        }
        break;
      }
      default:
        break;
    }
  };

  const processDueExecutions = (): RehearsalPlaybackBridgeTickResult => {
    const now = input.clock.nowSeconds();
    const due = queuedExecutions.filter((entry) => entry.executeAtSeconds <= now);
    const pending = queuedExecutions.filter((entry) => entry.executeAtSeconds > now);
    queuedExecutions = pending;
    for (const entry of due) {
      executeCommand(entry.command);
    }

    const tickedTransport = tickTransportPosition(session, transportContext());
    session = tickedTransport.session;

    const shouldSchedule =
      session.transport.status === "playing" ||
      session.transport.status === "starting" ||
      session.transport.status === "seeking";
    const tickedScheduler = shouldSchedule
      ? tickRealtimeScheduler(schedulerTickInput())
      : Object.freeze({
          state: schedulerState,
          commands: Object.freeze([]),
          diagnostics: Object.freeze([]),
        });
    schedulerState = tickedScheduler.state;

    return Object.freeze({
      snapshot: buildSnapshot(),
      diagnostics: Object.freeze([
        ...tickedTransport.diagnostics,
        ...tickedScheduler.diagnostics,
      ]),
    });
  };

  const issueTransport = (
    kind: RehearsalTransportDirectiveKind,
    next: {
      serverTargetMs: number;
      position?: GlobalRationalPosition;
      pins: RehearsalPlaybackEpochPins;
      epochId: string;
      transportGeneration: number;
      schedulingGeneration: number;
      sessionRateMultiplier?: number;
    }
  ): RehearsalPlaybackBridgeTickResult => {
    if (!pinsAreCurrent(next.pins)) {
      return pauseForStaleSource("Stale rehearsal source fingerprints");
    }

    epochId = next.epochId;
    transportGeneration = next.transportGeneration;
    schedulingGeneration = next.schedulingGeneration;
    pins = next.pins;
    requestRearm = false;
    pausedForSync = false;

    const command = planRehearsalTransportCommand({
      kind,
      serverTargetMs: next.serverTargetMs,
      clockEstimator: input.clockEstimator,
      localAudioClockSeconds: input.clock.nowSeconds(),
      policy,
      position: next.position,
      epochId: next.epochId,
      transportGeneration: next.transportGeneration,
      schedulingGeneration: next.schedulingGeneration,
    });

    if (kind === "start" && next.sessionRateMultiplier !== undefined) {
      emit(
        Object.freeze({
          ...command,
          sessionRateMultiplier: next.sessionRateMultiplier,
        })
      );
    } else {
      emit(command);
    }

    return processDueExecutions();
  };

  return Object.freeze({
    armAt(next) {
      return issueTransport("arm", next);
    },

    startAt(next) {
      return issueTransport("start", next);
    },

    pauseAt({ serverTargetMs }) {
      const command = planRehearsalTransportCommand({
        kind: "pause",
        serverTargetMs,
        clockEstimator: input.clockEstimator,
        localAudioClockSeconds: input.clock.nowSeconds(),
        policy,
      });
      emit(command);
      return processDueExecutions();
    },

    seekAt(next) {
      return issueTransport("seek", next);
    },

    stopAt({ serverTargetMs }) {
      const command = planRehearsalTransportCommand({
        kind: "stop",
        serverTargetMs,
        clockEstimator: input.clockEstimator,
        localAudioClockSeconds: input.clock.nowSeconds(),
        policy,
      });
      emit(command);
      return processDueExecutions();
    },

    applySynchronizationPlan(next) {
      if (!pinsAreCurrent(next.pins)) {
        return pauseForStaleSource("Stale rehearsal source fingerprints");
      }

      if (next.correction.kind === "hardResync") {
        const panic = panicRealtimeScheduler({
          state: schedulerState,
          session,
          clock: input.clock,
          backend: input.backend,
        });
        schedulerState = panic.state;
      }

      const commands = planRehearsalCorrectionCommands({
        correction: next.correction,
        sessionRateMultiplier,
        correctionMultiplier,
        policy,
        localAudioClockSeconds: input.clock.nowSeconds(),
        epochId: next.epochId,
        transportGeneration: next.transportGeneration,
        schedulingGeneration: next.schedulingGeneration,
        position: next.position,
        serverTargetMs: next.serverTargetMs,
        clockEstimator: input.clockEstimator,
      });

      for (const command of commands) {
        emit(command);
      }

      return processDueExecutions();
    },

    replaceEpoch(next) {
      if (next.transportGeneration < transportGeneration) {
        return Object.freeze({
          snapshot: buildSnapshot(),
          diagnostics: Object.freeze([]),
        });
      }
      if (
        next.transportGeneration === transportGeneration &&
        next.schedulingGeneration < schedulingGeneration
      ) {
        return Object.freeze({
          snapshot: buildSnapshot(),
          diagnostics: Object.freeze([]),
        });
      }

      emit(
        Object.freeze({
          kind: "replaceEpoch",
          localAudioTimeSeconds:
            input.clock.nowSeconds() + policy.minimumLeadTimeSeconds,
          epochId: next.epochId,
          transportGeneration: next.transportGeneration,
          schedulingGeneration: next.schedulingGeneration,
        })
      );

      if (next.pins) {
        pins = next.pins;
      }

      return processDueExecutions();
    },

    tick() {
      return processDueExecutions();
    },

    snapshot() {
      return buildSnapshot();
    },
  });
}

export function rehearsalPlaybackBridgeUsesPhase6SchedulerOnly(
  source: string
): boolean {
  return (
    /\btickRealtimeScheduler\b/.test(source) &&
    !/\bclass\s+\w*Scheduler\b/.test(source) &&
    !/\bcreateMockPlaybackAudioBackend\b/.test(source)
  );
}
