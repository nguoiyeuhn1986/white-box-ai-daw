/**
 * Phase 6.4 — Default deterministic orchestral routing graph factory.
 *
 * Family routing uses canonical InstrumentFamily IDs — not display-name parsing.
 */

import type {
  InstrumentDefinition,
  InstrumentFamily,
  InstrumentId,
} from "@/types/orchestralScore";
import {
  asPlaybackInstrumentAssignmentId,
  asPlaybackRoutingGraphId,
  DEFAULT_MASTER_NODE_ID,
  DEFAULT_REVERB_RETURN_NODE_ID,
  defaultFamilyBusNodeId,
  defaultInstrumentNodeId,
  type PlaybackRoutingGraphId,
} from "./identity";
import { defaultRoutingTargetForInstrument } from "./routingProjection";
import type {
  AudioBusNode,
  InstrumentPlaybackNode,
  MasterBusNode,
  PlaybackRoutingEdge,
  PlaybackRoutingGraph,
  PlaybackRoutingNode,
  PlaybackSend,
  ReturnBusNode,
} from "./routingGraphTypes";
import { normalizeRoutingGraph } from "./normalizeRoutingGraph";

const ORCHESTRAL_FAMILY_BUS_KINDS = Object.freeze([
  "strings",
  "woodwinds",
  "brass",
  "percussion",
  "keyboards",
  "harp",
  "choir",
] as const);

export type OrchestralFamilyBusKind = (typeof ORCHESTRAL_FAMILY_BUS_KINDS)[number];

const FAMILY_BUS_LABELS: Readonly<Record<OrchestralFamilyBusKind, string>> =
  Object.freeze({
    strings: "Strings",
    woodwinds: "Woodwinds",
    brass: "Brass",
    percussion: "Percussion",
    keyboards: "Keyboards",
    harp: "Harp",
    choir: "Choir",
  });

/** Canonical instrument id for harp — routed to dedicated harp bus, not strings. */
export const HARP_INSTRUMENT_ID = "harp";

export function resolveOrchestralBusKindForInstrument(
  instrument: Pick<InstrumentDefinition, "id" | "family">
): OrchestralFamilyBusKind | "direct" {
  if (String(instrument.id) === HARP_INSTRUMENT_ID) {
    return "harp";
  }
  switch (instrument.family as InstrumentFamily) {
    case "strings":
      return "strings";
    case "woodwinds":
      return "woodwinds";
    case "brass":
      return "brass";
    case "percussion":
      return "percussion";
    case "keyboard":
      return "keyboards";
    case "choir":
      return "choir";
    default:
      return "direct";
  }
}

function createMasterNode(): MasterBusNode {
  return Object.freeze({
    kind: "master",
    id: DEFAULT_MASTER_NODE_ID,
    gainDb: 0,
    mute: false,
    latency: Object.freeze({
      processingLatencySamples: 0,
      reportedPluginLatencySamples: 0,
    }),
  });
}

function createFamilyBusNode(busKind: OrchestralFamilyBusKind): AudioBusNode {
  return Object.freeze({
    kind: "bus",
    id: defaultFamilyBusNodeId(busKind),
    busKind,
    name: FAMILY_BUS_LABELS[busKind],
    gainDb: 0,
    pan: 0,
    mute: false,
    solo: false,
    outputNodeId: DEFAULT_MASTER_NODE_ID,
    sends: Object.freeze([]),
  });
}

function createReverbReturnNode(): ReturnBusNode {
  return Object.freeze({
    kind: "return",
    id: DEFAULT_REVERB_RETURN_NODE_ID,
    returnKind: "reverb",
    name: "Reverb",
    gainDb: 0,
    pan: 0,
    mute: false,
    soloSafe: true,
    outputNodeId: DEFAULT_MASTER_NODE_ID,
    latency: Object.freeze({
      processingLatencySamples: 128,
      reportedPluginLatencySamples: 0,
    }),
  });
}

function createInstrumentNode(input: {
  instrumentId: InstrumentId;
  outputNodeId: import("./identity").PlaybackRoutingNodeId;
  sends?: readonly PlaybackSend[];
}): InstrumentPlaybackNode {
  return Object.freeze({
    kind: "instrument",
    id: defaultInstrumentNodeId(input.instrumentId),
    instrumentId: input.instrumentId,
    assignmentId: asPlaybackInstrumentAssignmentId(
      `pa-${String(input.instrumentId)}`
    ),
    gainDb: 0,
    pan: 0,
    mute: false,
    solo: false,
    outputNodeId: input.outputNodeId,
    sends: Object.freeze(input.sends ?? []),
    latency: Object.freeze({
      processingLatencySamples: 0,
      reportedPluginLatencySamples: 0,
    }),
  });
}

function routingEdge(
  from: import("./identity").PlaybackRoutingNodeId,
  to: import("./identity").PlaybackRoutingNodeId
): PlaybackRoutingEdge {
  return Object.freeze({ fromNodeId: from, toNodeId: to });
}

export type BuildDefaultOrchestralGraphOptions = {
  id: PlaybackRoutingGraphId;
  instruments: readonly InstrumentDefinition[];
  /** Route instruments directly to master instead of family buses. */
  directToMaster?: boolean;
  /** Include default reverb return bus and instrument sends. */
  includeReverbSend?: boolean;
  revision?: number;
};

export function buildDefaultOrchestralRoutingGraph(
  options: BuildDefaultOrchestralGraphOptions
): PlaybackRoutingGraph {
  const nodes: PlaybackRoutingNode[] = [createMasterNode()];
  const edges: PlaybackRoutingEdge[] = [];
  const sortedInstruments = [...options.instruments].sort((a, b) =>
    String(a.id).localeCompare(String(b.id))
  );

  const busKindsNeeded = new Set<OrchestralFamilyBusKind>();
  if (!options.directToMaster) {
    for (const instrument of sortedInstruments) {
      const busKind = resolveOrchestralBusKindForInstrument(instrument);
      if (busKind !== "direct") {
        busKindsNeeded.add(busKind);
      }
    }
    for (const busKind of ORCHESTRAL_FAMILY_BUS_KINDS) {
      if (!busKindsNeeded.has(busKind)) continue;
      const busNode = createFamilyBusNode(busKind);
      nodes.push(busNode);
      edges.push(routingEdge(busNode.id, DEFAULT_MASTER_NODE_ID));
    }
  }

  let reverbReturn: ReturnBusNode | undefined;
  if (options.includeReverbSend) {
    reverbReturn = createReverbReturnNode();
    nodes.push(reverbReturn);
    edges.push(routingEdge(reverbReturn.id, DEFAULT_MASTER_NODE_ID));
  }

  for (const instrument of sortedInstruments) {
    const busKind = options.directToMaster
      ? "direct"
      : resolveOrchestralBusKindForInstrument(instrument);
    const outputNodeId =
      busKind === "direct"
        ? DEFAULT_MASTER_NODE_ID
        : defaultFamilyBusNodeId(busKind);

    const sends: PlaybackSend[] = [];
    if (options.includeReverbSend && reverbReturn) {
      sends.push(
        Object.freeze({
          sendId: "send-reverb",
          targetNodeId: reverbReturn.id,
          levelDb: -12,
          mute: false,
        })
      );
    }

    const instNode = createInstrumentNode({
      instrumentId: instrument.id,
      outputNodeId,
      sends,
    });
    nodes.push(instNode);
    edges.push(routingEdge(instNode.id, outputNodeId));
  }

  const graph: PlaybackRoutingGraph = Object.freeze({
    id: options.id,
    masterNodeId: DEFAULT_MASTER_NODE_ID,
    revision: options.revision ?? 1,
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
  });

  return normalizeRoutingGraph(graph);
}

export function routingTargetForInstrumentNode(
  instrumentId: InstrumentId
): import("./identity").PlaybackRoutingTargetId {
  return defaultRoutingTargetForInstrument(instrumentId);
}

export function createDefaultOrchestralGraphId(
  suffix = "default"
): PlaybackRoutingGraphId {
  return asPlaybackRoutingGraphId(`rg-orchestral-${suffix}`);
}
