/**
 * Phase 6.4 — Remove instrument references from routing graph after score changes.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import { DEFAULT_MASTER_NODE_ID } from "./identity";
import type {
  AudioBusNode,
  InstrumentPlaybackNode,
  PlaybackRoutingEdge,
  PlaybackRoutingGraph,
  PlaybackRoutingNode,
} from "./routingGraphTypes";
import { normalizeRoutingGraph } from "./normalizeRoutingGraph";

export function cleanupRoutingGraphForRemovedInstruments(input: {
  graph: PlaybackRoutingGraph;
  activeInstrumentIds: readonly InstrumentId[];
}): PlaybackRoutingGraph {
  const active = new Set(input.activeInstrumentIds.map(String));
  const removedNodeIds = new Set<string>();

  for (const node of input.graph.nodes) {
    if (node.kind === "instrument" && !active.has(String(node.instrumentId))) {
      removedNodeIds.add(String(node.id));
    }
  }

  const nodes: PlaybackRoutingNode[] = [];
  for (const node of input.graph.nodes) {
    if (removedNodeIds.has(String(node.id))) continue;

    if (node.kind === "instrument" || node.kind === "bus") {
      const filteredSends = node.sends.filter(
        (send) => !removedNodeIds.has(String(send.targetNodeId))
      );
      const updated = Object.freeze({
        ...node,
        sends: Object.freeze(filteredSends),
      });
      nodes.push(updated as InstrumentPlaybackNode | AudioBusNode);
      continue;
    }
    nodes.push(node);
  }

  const nodeIds = new Set(nodes.map((n) => String(n.id)));
  const edges: PlaybackRoutingEdge[] = input.graph.edges.filter(
    (edge) =>
      nodeIds.has(String(edge.fromNodeId)) &&
      nodeIds.has(String(edge.toNodeId)) &&
      !removedNodeIds.has(String(edge.fromNodeId))
  );

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    if (
      "outputNodeId" in node &&
      removedNodeIds.has(String(node.outputNodeId))
    ) {
      nodes[i] = Object.freeze({
        ...node,
        outputNodeId: DEFAULT_MASTER_NODE_ID,
      }) as typeof node;
    }
  }

  return normalizeRoutingGraph(
    Object.freeze({
      ...input.graph,
      revision: input.graph.revision + 1,
      nodes: Object.freeze(nodes),
      edges: Object.freeze(edges),
    })
  );
}
