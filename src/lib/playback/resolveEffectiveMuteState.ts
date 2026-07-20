/**
 * Phase 6.4 — Pure effective mute/solo resolution.
 *
 * Does not mutate the underlying routing graph.
 */

import { dbToLinearGain } from "./gainStaging";
import type {
  EffectiveRoutingGraphState,
  EffectiveRoutingNodeState,
  PlaybackRoutingGraph,
  PlaybackRoutingNode,
} from "./routingGraphTypes";

function nodeMap(graph: PlaybackRoutingGraph): Map<string, PlaybackRoutingNode> {
  return new Map(graph.nodes.map((node) => [String(node.id), node]));
}

function isSoloCapable(node: PlaybackRoutingNode): boolean {
  return node.kind === "instrument" || node.kind === "bus";
}

function nodeSelfSolo(node: PlaybackRoutingNode): boolean {
  if (node.kind === "instrument" || node.kind === "bus") return node.solo;
  return false;
}

function nodeSelfMute(node: PlaybackRoutingNode): boolean {
  if (node.kind === "master") return node.mute;
  return node.mute;
}

function parentOutputChain(
  startId: string,
  nodes: Map<string, PlaybackRoutingNode>
): string[] {
  const chain: string[] = [];
  let current = startId;
  const visited = new Set<string>();
  while (current && !visited.has(current)) {
    visited.add(current);
    chain.push(current);
    const node = nodes.get(current);
    if (!node || node.kind === "master") break;
    if ("outputNodeId" in node) {
      current = String(node.outputNodeId);
    } else {
      break;
    }
  }
  return chain;
}

function anySoloActive(graph: PlaybackRoutingGraph): boolean {
  return graph.nodes.some((node) => isSoloCapable(node) && nodeSelfSolo(node));
}

function soloedNodeIds(graph: PlaybackRoutingGraph): Set<string> {
  const soloed = new Set<string>();
  for (const node of graph.nodes) {
    if (isSoloCapable(node) && nodeSelfSolo(node)) {
      soloed.add(String(node.id));
    }
  }
  return soloed;
}

function isAudibleUnderSolo(
  node: PlaybackRoutingNode,
  nodes: Map<string, PlaybackRoutingNode>,
  soloed: Set<string>,
  anySolo: boolean
): boolean {
  if (!anySolo) return true;
  if (node.kind === "return" && node.soloSafe) return true;
  if (node.kind === "master") return true;
  if (isSoloCapable(node) && soloed.has(String(node.id))) return true;

  if (node.kind === "instrument") {
    const outputId = String(node.outputNodeId);
    if (soloed.has(outputId)) return true;
  }

  if (node.kind === "bus") {
    const chain = parentOutputChain(String(node.id), nodes);
    for (const chainId of chain) {
      if (soloed.has(chainId)) return true;
    }
  }

  return false;
}

export function resolveEffectiveRoutingState(input: {
  graph: PlaybackRoutingGraph;
  masterGainDb?: number;
}): EffectiveRoutingGraphState {
  const nodesById = nodeMap(input.graph);
  const anySolo = anySoloActive(input.graph);
  const soloed = soloedNodeIds(input.graph);
  const masterNode = nodesById.get(String(input.graph.masterNodeId));
  const masterMuted = masterNode?.kind === "master" ? masterNode.mute : false;
  const masterGainLinear = dbToLinearGain(
    (masterNode?.kind === "master" ? masterNode.gainDb : 0) +
      (input.masterGainDb ?? 0)
  );

  const effectiveNodes: Record<string, EffectiveRoutingNodeState> = {};

  for (const node of input.graph.nodes) {
    const selfMuted = nodeSelfMute(node);
    const soloActive = isSoloCapable(node) && nodeSelfSolo(node);
    let audiblyMuted =
      masterMuted || selfMuted || !isAudibleUnderSolo(node, nodesById, soloed, anySolo);

    if (node.kind === "instrument" || node.kind === "bus") {
      const outputNode = nodesById.get(String(node.outputNodeId));
      if (outputNode && outputNode.kind !== "master" && nodeSelfMute(outputNode)) {
        audiblyMuted = true;
      }
    }

    const gainDb =
      node.kind === "master"
        ? node.gainDb + (input.masterGainDb ?? 0)
        : node.gainDb;
    const effectiveGainLinear = audiblyMuted ? 0 : dbToLinearGain(gainDb) * masterGainLinear;

    const effectivePan =
      node.kind === "instrument" || node.kind === "bus" || node.kind === "return"
        ? node.pan
        : 0;

    effectiveNodes[String(node.id)] = Object.freeze({
      nodeId: node.id,
      selfMuted,
      soloActive,
      audiblyMuted,
      effectiveGainLinear,
      effectivePan,
    });
  }

  return Object.freeze({
    masterMuted,
    anySoloActive: anySolo,
    nodes: Object.freeze(effectiveNodes),
  });
}

export function isNodeAudible(
  state: EffectiveRoutingGraphState,
  nodeId: string
): boolean {
  const node = state.nodes[nodeId];
  return node ? !node.audiblyMuted : false;
}
