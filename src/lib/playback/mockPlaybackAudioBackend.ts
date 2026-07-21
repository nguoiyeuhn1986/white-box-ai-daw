/**
 * Phase 6.6 — In-memory mock audio backend for tests (no VST3, no audio device).
 */

import type { MonotonicPlaybackClock } from "./clock";
import { createFakeMonotonicClock } from "./clock";
import type {
  PlaybackAudioBackend,
  PlaybackBackendLatency,
  ResolvedPlaybackBackendConfiguration,
  ScheduledPlaybackCommand,
  StopAllPlaybackOptions,
} from "./playbackBackendTypes";

export type MockPlaybackAudioBackend = PlaybackAudioBackend & {
  readonly scheduledCommands: readonly ScheduledPlaybackCommand[];
  readonly cancelAfterTimes: readonly number[];
  readonly stopAllCalls: readonly StopAllPlaybackOptions[];
  readonly prepared: boolean;
  reset(): void;
};

export function createMockPlaybackAudioBackend(input?: {
  clock?: MonotonicPlaybackClock;
  latency?: PlaybackBackendLatency;
}): MockPlaybackAudioBackend {
  const clock = input?.clock ?? createFakeMonotonicClock(0);
  let latency: PlaybackBackendLatency = Object.freeze({
    outputLatencySeconds: 0,
    processingLatencySeconds: 0,
    totalCompensationSeconds: 0,
  });
  let prepared = false;
  const scheduled: ScheduledPlaybackCommand[] = [];
  const cancelAfterTimes: number[] = [];
  const stopAllCalls: StopAllPlaybackOptions[] = [];

  const backend: MockPlaybackAudioBackend = {
    get scheduledCommands() {
      return Object.freeze([...scheduled]);
    },
    get cancelAfterTimes() {
      return Object.freeze([...cancelAfterTimes]);
    },
    get stopAllCalls() {
      return Object.freeze([...stopAllCalls]);
    },
    get prepared() {
      return prepared;
    },
    async prepare(configuration: ResolvedPlaybackBackendConfiguration) {
      latency = configuration.latency;
      prepared = true;
    },
    schedule(commands: readonly ScheduledPlaybackCommand[]) {
      scheduled.push(...commands);
    },
    cancelAfter(timeSeconds: number) {
      cancelAfterTimes.push(timeSeconds);
    },
    stopAll(options: StopAllPlaybackOptions) {
      stopAllCalls.push(Object.freeze({ ...options }));
    },
    getClock() {
      return clock;
    },
    getLatency() {
      return latency;
    },
    async dispose() {
      prepared = false;
    },
    reset() {
      scheduled.length = 0;
      cancelAfterTimes.length = 0;
      stopAllCalls.length = 0;
      prepared = false;
    },
  };

  if (input?.latency) {
    latency = input.latency;
  }

  return backend;
}
