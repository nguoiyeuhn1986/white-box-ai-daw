/**
 * Phase 6.8 — Deterministic mock offline render backend (no audio device).
 */

import { canonicalPitchToMidi } from "@/lib/fullScoreGeneration/registerPitchMath";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import type { PlaybackRoutingTargetId } from "./identity";
import type {
  OfflineRenderBackend,
  OfflineRenderBackendCapabilities,
  OfflineRenderBackendConfiguration,
  OfflineRenderBlockRequest,
  OfflineRenderBlockResult,
} from "./offlineRenderBackendTypes";
import type { PlaybackBackendLatency } from "./playbackBackendTypes";
import type { ScheduledNoteOn, ScheduledPlaybackCommand } from "./playbackBackendTypes";
import type { OfflineRenderPluginReference } from "./offlineRenderTypes";
import { PCM_CLIP_THRESHOLD } from "./pcmBufferTypes";

type ActiveVoice = {
  readonly midi: number;
  readonly velocity: number;
  readonly startSeconds: number;
  readonly endSeconds: number;
};

function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function envelopeAt(timeInVoiceSeconds: number, gateSeconds: number): number {
  const attack = Math.min(0.005, gateSeconds * 0.1);
  if (timeInVoiceSeconds < attack && attack > 0) {
    return timeInVoiceSeconds / attack;
  }
  const releaseStart = Math.max(attack, gateSeconds - 0.05);
  if (timeInVoiceSeconds > releaseStart) {
    const releaseT =
      (timeInVoiceSeconds - releaseStart) /
      Math.max(0.001, gateSeconds - releaseStart);
    return Math.max(0, 1 - releaseT);
  }
  return 1;
}

function buildActiveVoices(
  commands: readonly ScheduledPlaybackCommand[],
  routingTargetId: PlaybackRoutingTargetId
): ActiveVoice[] {
  const noteOns: ScheduledNoteOn[] = [];
  for (const command of commands) {
    if (!command.ref) continue;
    if (String(command.ref.routingTargetId) !== String(routingTargetId)) continue;
    if (command.kind === "noteOn") noteOns.push(command);
  }
  return noteOns
    .map((noteOn) =>
      Object.freeze({
        midi: canonicalPitchToMidi(noteOn.pitch),
        velocity: noteOn.velocity,
        startSeconds: noteOn.timeSeconds,
        endSeconds: noteOn.timeSeconds + Math.max(0, noteOn.gateDurationSeconds),
      })
    )
    .sort((a, b) => a.startSeconds - b.startSeconds);
}

function renderVoiceSample(voice: ActiveVoice, absoluteSeconds: number): number {
  if (absoluteSeconds < voice.startSeconds || absoluteSeconds > voice.endSeconds) {
    return 0;
  }
  const timeInVoice = absoluteSeconds - voice.startSeconds;
  const gateSeconds = voice.endSeconds - voice.startSeconds;
  const amp = (voice.velocity / 127) * 0.2;
  const env = envelopeAt(timeInVoice, gateSeconds);
  const phase = 2 * Math.PI * midiToFrequency(voice.midi) * absoluteSeconds;
  return amp * env * Math.sin(phase);
}

export type MockOfflineRenderBackend = OfflineRenderBackend & {
  readonly prepared: boolean;
  readonly stopped: boolean;
  reset(): void;
};

export function createMockOfflineRenderBackend(input?: {
  supportsStems?: boolean;
  supportedStemPolicies?: OfflineRenderBackendCapabilities["supportedStemPolicies"];
  maxBlockSize?: number;
  latency?: PlaybackBackendLatency;
  pluginDescriptors?: readonly OfflineRenderPluginReference[];
  unavailable?: boolean;
}): MockOfflineRenderBackend {
  let prepared = false;
  let stopped = false;
  let sampleRate = 44100;
  let blockSize = 4096;
  let deterministicRandomSeed: number | undefined;
  const supportsStems = input?.supportsStems ?? true;
  const supportedStemPolicies =
    input?.supportedStemPolicies ??
    (["masterOnly", "familyStems", "instrumentStems"] as const);
  const maxBlockSize = input?.maxBlockSize ?? 8192;
  const latency: PlaybackBackendLatency = Object.freeze(
    input?.latency ?? {
      outputLatencySeconds: 0,
      processingLatencySeconds: 0,
      totalCompensationSeconds: 0,
    }
  );
  const pluginDescriptors = Object.freeze(
    input?.pluginDescriptors ?? [
      Object.freeze({
        descriptorId: "mock-offline-sine-backend",
        version: "1.0.0",
      }),
    ]
  );
  const unavailable = input?.unavailable ?? false;

  const backend: MockOfflineRenderBackend = {
    get prepared() {
      return prepared;
    },
    get stopped() {
      return stopped;
    },
    getDescriptor() {
      return unavailable
        ? "mock-offline-backend-unavailable"
        : "mock-offline-sine-backend@1.0.0";
    },
    getLatency() {
      return latency;
    },
    getPluginDescriptors() {
      return pluginDescriptors;
    },
    async prepare(configuration: OfflineRenderBackendConfiguration) {
      if (unavailable) {
        prepared = false;
        return;
      }
      sampleRate = configuration.sampleRate;
      blockSize = configuration.blockSize;
      deterministicRandomSeed = configuration.deterministicRandomSeed;
      prepared = true;
      stopped = false;
    },
    getCapabilities(): OfflineRenderBackendCapabilities {
      return Object.freeze({
        supportsStems,
        supportedStemPolicies: Object.freeze([...supportedStemPolicies]),
        maxBlockSize,
        supportedFormats: Object.freeze(["wav"]),
      });
    },
    renderBlock(request: OfflineRenderBlockRequest): OfflineRenderBlockResult {
      const left = new Float32Array(request.blockFrameCount);
      const right = new Float32Array(request.blockFrameCount);
      const voices = buildActiveVoices(request.commands, request.routingTargetId);
      let peakLeft = 0;
      let peakRight = 0;
      let clippingCount = 0;
      void deterministicRandomSeed;

      for (let frame = 0; frame < request.blockFrameCount; frame++) {
        const absoluteFrame = request.blockStartFrame + frame;
        const absoluteSeconds = absoluteFrame / request.sampleRate;
        let sample = 0;
        for (const voice of voices) {
          sample += renderVoiceSample(voice, absoluteSeconds);
        }
        left[frame] = sample;
        right[frame] = sample;
        const absL = Math.abs(sample);
        const absR = Math.abs(sample);
        if (absL > peakLeft) peakLeft = absL;
        if (absR > peakRight) peakRight = absR;
        if (absL >= PCM_CLIP_THRESHOLD || absR >= PCM_CLIP_THRESHOLD) clippingCount += 1;
      }

      return Object.freeze({ left, right, peakLeft, peakRight, clippingCount });
    },
    async stop() {
      stopped = true;
      prepared = false;
    },
    async dispose() {
      prepared = false;
      stopped = true;
    },
    reset() {
      prepared = false;
      stopped = false;
      sampleRate = 44100;
      blockSize = 4096;
    },
  };

  void blockSize;
  return backend;
}

export function pitchHashForTest(pitch: CanonicalPitch): number {
  return canonicalPitchToMidi(pitch);
}
