/**
 * Phase 6.8 — Offline routing/mixer graph summing into master and stem buffers.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import {
  defaultInstrumentNodeId,
  type PlaybackRoutingTargetId,
} from "./identity";
import {
  resolveOrchestralBusKindForInstrument,
  type OrchestralFamilyBusKind,
} from "./buildDefaultOrchestralGraph";
import { resolveEffectiveRoutingState } from "./resolveEffectiveMuteState";
import type { PlaybackRoutingGraph } from "./routingGraphTypes";
import {
  accumulateStereoBuffer,
  createSilentStereoBuffer,
  measureStereoPeaks,
  mergeStereoPeaks,
  type StereoPcmBuffer,
} from "./pcmBufferTypes";
import type { OfflineAudioOutputSpecification } from "./offlineRenderTypes";

export type OfflineMixerStemMap = {
  readonly master: StereoPcmBuffer;
  readonly familyStems: Readonly<Record<string, StereoPcmBuffer>>;
  readonly instrumentStems: Readonly<Record<string, StereoPcmBuffer>>;
};

function equalPowerPan(pan: number): { left: number; right: number } {
  const t = (Math.max(-1, Math.min(1, pan)) + 1) / 2;
  return Object.freeze({
    left: Math.cos((t * Math.PI) / 2),
    right: Math.sin((t * Math.PI) / 2),
  });
}

function instrumentNodeForTarget(
  graph: PlaybackRoutingGraph,
  routingTargetId: PlaybackRoutingTargetId
) {
  return graph.nodes.find(
    (node) =>
      node.kind === "instrument" && String(node.id) === String(routingTargetId)
  );
}

export function mixOfflineTargetBuffers(input: {
  graph: PlaybackRoutingGraph;
  masterGainDb?: number;
  targetBuffers: Readonly<
    Record<
      string,
      {
        buffer: StereoPcmBuffer;
        instrumentId: InstrumentId;
        instrumentFamily: import("@/types/orchestralScore").InstrumentFamily;
      }
    >
  >;
  stemPolicy: OfflineAudioOutputSpecification["stemPolicy"];
}): OfflineMixerStemMap {
  const effective = resolveEffectiveRoutingState({
    graph: input.graph,
    masterGainDb: input.masterGainDb,
  });
  const frameCount = Object.values(input.targetBuffers)[0]?.buffer.frameCount ?? 0;
  const sampleRate =
    Object.values(input.targetBuffers)[0]?.buffer.sampleRate ?? 44100;

  const master = createSilentStereoBuffer({ frameCount, sampleRate });
  const familyStems: Record<string, StereoPcmBuffer> = {};
  const instrumentStems: Record<string, StereoPcmBuffer> = {};

  for (const [targetId, entry] of Object.entries(input.targetBuffers)) {
    const node =
      instrumentNodeForTarget(input.graph, targetId as PlaybackRoutingTargetId) ??
      input.graph.nodes.find(
        (n) =>
          n.kind === "instrument" &&
          String(n.instrumentId) === String(entry.instrumentId)
      );
    if (node?.kind !== "instrument") continue;

    const effectiveNode = effective.nodes[String(node.id)];
    if (!effectiveNode || effectiveNode.audiblyMuted) continue;

    const pan = equalPowerPan(effectiveNode.effectivePan);
    const gain = effectiveNode.effectiveGainLinear;
    const leftGain = gain * pan.left;
    const rightGain = gain * pan.right;

    accumulateStereoBuffer(master, entry.buffer, leftGain, rightGain);

    const instrumentStemId = String(entry.instrumentId);
    if (!instrumentStems[instrumentStemId]) {
      instrumentStems[instrumentStemId] = createSilentStereoBuffer({
        frameCount,
        sampleRate,
      });
    }
    accumulateStereoBuffer(
      instrumentStems[instrumentStemId]!,
      entry.buffer,
      leftGain,
      rightGain
    );

    const familyKind = resolveOrchestralBusKindForInstrument({
      id: entry.instrumentId,
      family: entry.instrumentFamily,
    });
    if (familyKind === "direct") continue;
    const family = familyKind;
    if (!familyStems[family]) {
      familyStems[family] = createSilentStereoBuffer({ frameCount, sampleRate });
    }
    accumulateStereoBuffer(
      familyStems[family]!,
      entry.buffer,
      leftGain,
      rightGain
    );
  }

  return Object.freeze({
    master,
    familyStems: Object.freeze({ ...familyStems }),
    instrumentStems: Object.freeze({ ...instrumentStems }),
  });
}

export function collectStemPeaks(stems: OfflineMixerStemMap): {
  master: { left: number; right: number };
  stemPeaks: Record<string, { left: number; right: number }>;
} {
  const stemPeaks: Record<string, { left: number; right: number }> = {};
  const master = measureStereoPeaks(stems.master);

  for (const [id, buffer] of Object.entries(stems.familyStems)) {
    stemPeaks[`family:${id}`] = measureStereoPeaks(buffer);
  }
  for (const [id, buffer] of Object.entries(stems.instrumentStems)) {
    stemPeaks[`instrument:${id}`] = measureStereoPeaks(buffer);
  }

  return { master, stemPeaks };
}

export function mergeCollectedPeaks(
  current: { left: number; right: number },
  next: { left: number; right: number }
): { left: number; right: number } {
  return mergeStereoPeaks(current, next);
}

export function routingTargetForInstrument(
  instrumentId: InstrumentId
): PlaybackRoutingTargetId {
  return defaultInstrumentNodeId(instrumentId) as unknown as PlaybackRoutingTargetId;
}

export type FamilyStemKey = OrchestralFamilyBusKind;
