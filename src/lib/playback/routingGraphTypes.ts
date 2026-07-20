/**
 * Phase 6.4 — Serializable backend-independent audio routing graph types.
 *
 * No live audio objects may be stored in this graph.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import type {
  PlaybackInstrumentAssignmentId,
  PlaybackRoutingGraphId,
  PlaybackRoutingNodeId,
} from "./identity";

export type OrchestralBusKind =
  | "woodwinds"
  | "brass"
  | "percussion"
  | "keyboards"
  | "harp"
  | "strings"
  | "choir"
  | "reverb"
  | "master";

export type PlaybackLatencyDescriptor = {
  readonly processingLatencySamples: number;
  readonly reportedPluginLatencySamples: number;
};

export type PlaybackSend = {
  readonly sendId: string;
  readonly targetNodeId: PlaybackRoutingNodeId;
  readonly levelDb: number;
  readonly mute: boolean;
};

export type InstrumentPlaybackNode = {
  readonly kind: "instrument";
  readonly id: PlaybackRoutingNodeId;
  readonly instrumentId: InstrumentId;
  readonly assignmentId?: PlaybackInstrumentAssignmentId;
  readonly gainDb: number;
  readonly pan: number;
  readonly mute: boolean;
  readonly solo: boolean;
  readonly outputNodeId: PlaybackRoutingNodeId;
  readonly sends: readonly PlaybackSend[];
  readonly latency?: PlaybackLatencyDescriptor;
  /** Future plugin chain slot — metadata only, no live nodes. */
  readonly pluginChainRevision?: number;
};

export type AudioBusNode = {
  readonly kind: "bus";
  readonly id: PlaybackRoutingNodeId;
  readonly busKind: Exclude<OrchestralBusKind, "reverb" | "master">;
  readonly name: string;
  readonly gainDb: number;
  readonly pan: number;
  readonly mute: boolean;
  readonly solo: boolean;
  readonly outputNodeId: PlaybackRoutingNodeId;
  readonly sends: readonly PlaybackSend[];
  readonly latency?: PlaybackLatencyDescriptor;
  readonly pluginChainRevision?: number;
};

export type ReturnBusNode = {
  readonly kind: "return";
  readonly id: PlaybackRoutingNodeId;
  readonly returnKind: "reverb";
  readonly name: string;
  readonly gainDb: number;
  readonly pan: number;
  readonly mute: boolean;
  readonly soloSafe: boolean;
  readonly outputNodeId: PlaybackRoutingNodeId;
  readonly latency?: PlaybackLatencyDescriptor;
  readonly pluginChainRevision?: number;
};

export type MasterBusNode = {
  readonly kind: "master";
  readonly id: PlaybackRoutingNodeId;
  readonly gainDb: number;
  readonly mute: boolean;
  readonly latency?: PlaybackLatencyDescriptor;
  readonly pluginChainRevision?: number;
};

export type PlaybackRoutingNode =
  | InstrumentPlaybackNode
  | AudioBusNode
  | ReturnBusNode
  | MasterBusNode;

export type PlaybackRoutingEdge = {
  readonly fromNodeId: PlaybackRoutingNodeId;
  readonly toNodeId: PlaybackRoutingNodeId;
};

export type PlaybackRoutingGraph = {
  readonly id: PlaybackRoutingGraphId;
  readonly nodes: readonly PlaybackRoutingNode[];
  readonly edges: readonly PlaybackRoutingEdge[];
  readonly masterNodeId: PlaybackRoutingNodeId;
  readonly revision: number;
  /** When false (default), duplicate instrument nodes are rejected. */
  readonly allowDuplicateInstrumentNodes?: boolean;
};

export type EffectiveRoutingNodeState = {
  readonly nodeId: PlaybackRoutingNodeId;
  readonly selfMuted: boolean;
  readonly soloActive: boolean;
  readonly audiblyMuted: boolean;
  readonly effectiveGainLinear: number;
  readonly effectivePan: number;
};

export type EffectiveRoutingGraphState = {
  readonly masterMuted: boolean;
  readonly anySoloActive: boolean;
  readonly nodes: Readonly<Record<string, EffectiveRoutingNodeState>>;
};
