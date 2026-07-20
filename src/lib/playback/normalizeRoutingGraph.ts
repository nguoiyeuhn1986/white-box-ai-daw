/**
 * Phase 6.4 — Deterministic routing graph normalization.
 */

import type { PlaybackRoutingGraph, PlaybackRoutingNode } from "./routingGraphTypes";

function compareNodeId(a: PlaybackRoutingNode, b: PlaybackRoutingNode): number {
  const kindOrder = (node: PlaybackRoutingNode): number => {
    switch (node.kind) {
      case "master":
        return 0;
      case "bus":
        return 1;
      case "return":
        return 2;
      case "instrument":
        return 3;
      default:
        return 4;
    }
  };
  const kindCmp = kindOrder(a) - kindOrder(b);
  if (kindCmp !== 0) return kindCmp;
  return String(a.id).localeCompare(String(b.id));
}

function normalizeSends<T extends { sends?: readonly unknown[] }>(
  node: T
): T {
  if (!("sends" in node) || !node.sends) return node;
  const sorted = [...node.sends].sort((a, b) => {
    const left = a as { sendId: string };
    const right = b as { sendId: string };
    return left.sendId.localeCompare(right.sendId);
  });
  return Object.freeze({ ...node, sends: Object.freeze(sorted) }) as T;
}

export function normalizeRoutingGraph(
  graph: PlaybackRoutingGraph
): PlaybackRoutingGraph {
  const nodes = [...graph.nodes]
    .map((node) => {
      if (node.kind === "instrument" || node.kind === "bus") {
        return normalizeSends(node);
      }
      return node;
    })
    .sort(compareNodeId);

  const edges = [...graph.edges].sort((a, b) => {
    const fromCmp = String(a.fromNodeId).localeCompare(String(b.fromNodeId));
    if (fromCmp !== 0) return fromCmp;
    return String(a.toNodeId).localeCompare(String(b.toNodeId));
  });

  return Object.freeze({
    id: graph.id,
    masterNodeId: graph.masterNodeId,
    revision: graph.revision,
    allowDuplicateInstrumentNodes: graph.allowDuplicateInstrumentNodes,
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
  });
}

export function routingGraphsAreDeterministicallyEqual(
  a: PlaybackRoutingGraph,
  b: PlaybackRoutingGraph
): boolean {
  return JSON.stringify(normalizeRoutingGraph(a)) === JSON.stringify(normalizeRoutingGraph(b));
}
