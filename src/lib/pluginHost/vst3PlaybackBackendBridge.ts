/**
 * Phase 6.7 — Bridge Phase 6.6 PlaybackAudioBackend to plugin host service.
 *
 * Does not load VST3 in renderer — delegates to serializable host protocol.
 */

import type { MonotonicPlaybackClock } from "@/lib/playback/clock";
import { createFakeMonotonicClock } from "@/lib/playback/clock";
import type {
  PlaybackAudioBackend,
  PlaybackBackendLatency,
  ResolvedPlaybackBackendConfiguration,
  ScheduledPlaybackCommand,
  StopAllPlaybackOptions,
} from "@/lib/playback/playbackBackendTypes";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import { canonicalPitchToMidi } from "@/lib/fullScoreGeneration/registerPitchMath";
import { PLUGIN_HOST_DIAGNOSTIC_CODES } from "./diagnostics";
import type { PluginHostService } from "./pluginHostService";
import { pluginLatencySamplesToBackendLatency } from "./pluginLatency";
import type { PluginInstanceId } from "./identity";
import type { PluginScheduledEvent } from "./types";

function pitchToMidi(pitch: CanonicalPitch): number {
  return canonicalPitchToMidi(pitch);
}

function commandToPluginEvents(
  command: ScheduledPlaybackCommand
): readonly PluginScheduledEvent[] {
  if (!command.ref) return [];

  switch (command.kind) {
    case "noteOn":
      return [
        Object.freeze({
          kind: "noteOn" as const,
          timeSeconds: command.timeSeconds,
          pitch: pitchToMidi(command.pitch),
          velocity: command.velocity,
        }),
      ];
    case "noteOff":
      return [
        Object.freeze({
          kind: "noteOff" as const,
          timeSeconds: command.timeSeconds,
          pitch: pitchToMidi(command.pitch),
        }),
      ];
    case "expressionPoint":
      if (
        command.controllerIntent &&
        command.controllerIntent.kind === "controlChange" &&
        command.controllerIntent.controller !== undefined
      ) {
        return [
          Object.freeze({
            kind: "controlChange" as const,
            timeSeconds: command.timeSeconds,
            controller: command.controllerIntent.controller,
            value: Math.round(command.expression * 127),
          }),
        ];
      }
      return [];
    case "articulationChange":
      if (command.activation.kind === "controlChange") {
        return [
          Object.freeze({
            kind: "controlChange" as const,
            timeSeconds: command.timeSeconds,
            controller: command.activation.controller,
            value: command.activation.value,
            channel: command.activation.channel,
          }),
        ];
      }
      return [];
    case "pedalChange":
      return [
        Object.freeze({
          kind: "controlChange" as const,
          timeSeconds: command.timeSeconds,
          controller: command.pedal.kind === "sustain" ? 64 : 66,
          value: command.pedal.engaged ? 127 : 0,
        }),
      ];
    default:
      return [];
  }
}

export type Vst3PlaybackBackendBridge = PlaybackAudioBackend & {
  readonly instanceId: PluginInstanceId;
  readonly available: boolean;
  readonly reportedLatencySamples: number;
  readonly scheduledEventCount: number;
  readonly cancelAfterTimes: readonly number[];
  readonly stopAllCalls: readonly StopAllPlaybackOptions[];
};

export function createVst3PlaybackBackendBridge(input: {
  hostService: PluginHostService;
  instanceId: PluginInstanceId;
  sampleRate?: number;
  clock?: MonotonicPlaybackClock;
  latency?: PlaybackBackendLatency;
}): Vst3PlaybackBackendBridge {
  const clock = input.clock ?? createFakeMonotonicClock(0);
  const sampleRate = input.sampleRate ?? 48000;
  let latency: PlaybackBackendLatency = Object.freeze({
    outputLatencySeconds: 0,
    processingLatencySeconds: 0,
    totalCompensationSeconds: 0,
  });
  let reportedLatencySamples = 0;
  let prepared = false;
  const cancelAfterTimes: number[] = [];
  const stopAllCalls: StopAllPlaybackOptions[] = [];
  let scheduledCount = 0;

  return Object.freeze({
    instanceId: input.instanceId,
    get available() {
      return input.hostService.getRuntimeState().available;
    },
    get reportedLatencySamples() {
      return reportedLatencySamples;
    },
    async prepare(configuration: ResolvedPlaybackBackendConfiguration) {
      if (!input.hostService.getRuntimeState().available) {
        return;
      }

      const latencyResult = await input.hostService.send({
        kind: "queryPluginLatency",
        instanceId: input.instanceId,
      });

      if (latencyResult.response.response.kind === "pluginLatencyResult") {
        reportedLatencySamples =
          latencyResult.response.response.latencySamples;
        const converted = pluginLatencySamplesToBackendLatency({
          latencySamples: reportedLatencySamples,
          sampleRate,
          outputLatencySeconds: configuration.latency.outputLatencySeconds,
        });
        if (converted.ok) {
          latency = converted.latency;
        } else {
          latency = configuration.latency;
        }
      } else {
        latency = configuration.latency;
      }

      prepared = true;
    },
    schedule(commands: readonly ScheduledPlaybackCommand[]) {
      if (!prepared || !input.hostService.getRuntimeState().available) {
        return;
      }
      const events = commands.flatMap((c) => commandToPluginEvents(c));
      scheduledCount += events.length;
      void input.hostService.send({
        kind: "schedulePluginEvents",
        instanceId: input.instanceId,
        events,
      });
    },
    cancelAfter(timeSeconds: number) {
      cancelAfterTimes.push(timeSeconds);
    },
    stopAll(options: StopAllPlaybackOptions) {
      stopAllCalls.push(Object.freeze({ ...options }));
      if (!input.hostService.getRuntimeState().available) {
        return;
      }
      void input.hostService.send({
        kind: "resetPlugin",
        instanceId: input.instanceId,
      });
    },
    getClock() {
      return clock;
    },
    getLatency() {
      return latency;
    },
    async dispose() {
      prepared = false;
      if (!input.hostService.getRuntimeState().available) {
        return;
      }
      await input.hostService.send({
        kind: "destroyPluginInstance",
        instanceId: input.instanceId,
      });
    },
    get scheduledEventCount() {
      return scheduledCount;
    },
    get cancelAfterTimes() {
      return Object.freeze([...cancelAfterTimes]);
    },
    get stopAllCalls() {
      return Object.freeze([...stopAllCalls]);
    },
  }) as Vst3PlaybackBackendBridge;
}

export { PLUGIN_HOST_DIAGNOSTIC_CODES };
