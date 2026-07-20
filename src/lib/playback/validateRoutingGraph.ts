/**
 * Phase 6.4 — Routing graph validation (cycles, master, bounds, reachability).
 */

import type { InstrumentId } from "@/types/orchestralScore";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import {
  isGainDbInRange,
  isPanInRange,
  isSendLevelDbInRange,
} from "./routingGraphBounds";
import type {
  PlaybackRoutingGraph,
  PlaybackRoutingNode,
} from "./routingGraphTypes";

function indexNodes(
  graph: PlaybackRoutingGraph
): Map<string, PlaybackRoutingNode> {
  return new Map(graph.nodes.map((node) => [String(node.id), node]));
}

function adjacencyFromOutputs(
  nodes: Map<string, PlaybackRoutingNode>
): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const node of nodes.values()) {
    const from = String(node.id);
    const targets: string[] = [];
    if ("outputNodeId" in node) {
      targets.push(String(node.outputNodeId));
    }
    if ("sends" in node && node.sends) {
      for (const send of node.sends) {
        if (!send.mute) {
          targets.push(String(send.targetNodeId));
        }
      }
    }
    adj.set(from, targets);
  }
  return adj;
}

function detectCycle(adj: Map<string, string[]>): string[] | null {
  const visited = new Set<string>();
  const stack = new Set<string>();

  function dfs(node: string, path: string[]): string[] | null {
    visited.add(node);
    stack.add(node);
    path.push(node);
    for (const next of adj.get(node) ?? []) {
      if (!visited.has(next)) {
        const cycle = dfs(next, path);
        if (cycle) return cycle;
      } else if (stack.has(next)) {
        return [...path.slice(path.indexOf(next)), next];
      }
    }
    stack.delete(node);
    path.pop();
    return null;
  }

  for (const node of adj.keys()) {
    if (!visited.has(node)) {
      const cycle = dfs(node, []);
      if (cycle) return cycle;
    }
  }
  return null;
}

function reachesMaster(
  startId: string,
  masterId: string,
  nodes: Map<string, PlaybackRoutingNode>
): boolean {
  const visited = new Set<string>();
  const queue = [startId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === masterId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const node = nodes.get(current);
    if (!node) continue;
    if ("outputNodeId" in node) {
      queue.push(String(node.outputNodeId));
    }
  }
  return false;
}

export function validateRoutingGraph(
  graph: PlaybackRoutingGraph,
  options?: {
    expectedInstrumentIds?: readonly InstrumentId[];
  }
): readonly PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];
  const nodes = indexNodes(graph);
  const masterNodes = graph.nodes.filter((n) => n.kind === "master");

  if (masterNodes.length === 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_MASTER_MISSING,
        "error",
        "Routing graph requires exactly one master bus node",
        [String(graph.id)]
      )
    );
  }
  if (masterNodes.length > 1) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_MASTER_DUPLICATE,
        "error",
        "Routing graph has multiple master bus nodes",
        masterNodes.map((n) => String(n.id))
      )
    );
  }

  const masterNode = nodes.get(String(graph.masterNodeId));
  if (!masterNode || masterNode.kind !== "master") {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_MASTER_MISSING,
        "error",
        "masterNodeId does not reference a master bus node",
        [String(graph.masterNodeId)]
      )
    );
  }

  const seenIds = new Set<string>();
  for (const node of graph.nodes) {
    const id = String(node.id);
    if (seenIds.has(id)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_NODE_DUPLICATE,
          "error",
          `Duplicate routing node id "${id}"`,
          [id]
        )
      );
    }
    seenIds.add(id);
  }

  const instrumentCounts = new Map<string, number>();
  for (const node of graph.nodes) {
    if (node.kind !== "instrument") continue;
    const key = String(node.instrumentId);
    instrumentCounts.set(key, (instrumentCounts.get(key) ?? 0) + 1);
  }
  if (!graph.allowDuplicateInstrumentNodes) {
    for (const [instrumentId, count] of instrumentCounts) {
      if (count > 1) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_NODE_DUPLICATE,
            "error",
            `Duplicate instrument node for "${instrumentId}"`,
            [instrumentId]
          )
        );
      }
    }
  }

  for (const node of graph.nodes) {
    validateNodeParams(node, nodes, diagnostics);
  }

  for (const edge of graph.edges) {
    if (!nodes.has(String(edge.fromNodeId))) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_NODE_MISSING,
          "error",
          `Edge from missing node "${String(edge.fromNodeId)}"`,
          [String(edge.fromNodeId)]
        )
      );
    }
    if (!nodes.has(String(edge.toNodeId))) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_NODE_MISSING,
          "error",
          `Edge to missing node "${String(edge.toNodeId)}"`,
          [String(edge.toNodeId)]
        )
      );
    }
  }

  const adj = adjacencyFromOutputs(nodes);
  const cycle = detectCycle(adj);
  if (cycle) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_CYCLE,
        "error",
        "Routing graph contains a cycle",
        cycle
      )
    );
  }

  if (masterNode) {
    const masterId = String(masterNode.id);
    for (const node of graph.nodes) {
      if (node.kind === "master") continue;
      if (!reachesMaster(String(node.id), masterId, nodes)) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_OUTPUT_UNREACHABLE,
            "warning",
            `Node "${String(node.id)}" output does not reach master`,
            [String(node.id), masterId]
          )
        );
      }
    }
  }

  if (options?.expectedInstrumentIds) {
    for (const instrumentId of options.expectedInstrumentIds) {
      const key = String(instrumentId);
      const hasNode = graph.nodes.some(
        (n) => n.kind === "instrument" && String(n.instrumentId) === key
      );
      if (!hasNode) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_ASSIGNMENT_INVALID,
            "warning",
            `No instrument node for "${key}"`,
            [key]
          )
        );
      }
    }
  }

  if (diagnostics.length === 0 && graph.nodes.length === 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_INVALID,
        "error",
        "Routing graph has no nodes",
        [String(graph.id)]
      )
    );
  }

  return diagnostics;
}

function validateNodeParams(
  node: PlaybackRoutingNode,
  nodes: Map<string, PlaybackRoutingNode>,
  diagnostics: PlaybackDiagnostic[]
): void {
  const gainDb = node.gainDb;
  if (!isGainDbInRange(gainDb)) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_GAIN_OUT_OF_RANGE,
        "error",
        `Node "${String(node.id)}" gainDb out of range`,
        [String(node.id), String(gainDb)]
      )
    );
  }

  if (node.kind === "instrument" || node.kind === "bus" || node.kind === "return") {
    if (!isPanInRange(node.pan)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_PAN_OUT_OF_RANGE,
          "error",
          `Node "${String(node.id)}" pan out of range`,
          [String(node.id), String(node.pan)]
        )
      );
    }
  }

  if ("outputNodeId" in node) {
    const outputId = String(node.outputNodeId);
    if (!nodes.has(outputId)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_NODE_MISSING,
          "error",
          `Node "${String(node.id)}" references missing output "${outputId}"`,
          [String(node.id), outputId]
        )
      );
    }
  }

  if ("sends" in node && node.sends) {
    for (const send of node.sends) {
      if (!isSendLevelDbInRange(send.levelDb)) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_SEND_OUT_OF_RANGE,
            "error",
            `Send "${send.sendId}" on node "${String(node.id)}" level out of range`,
            [String(node.id), send.sendId]
          )
        );
      }
      if (!nodes.has(String(send.targetNodeId))) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_NODE_MISSING,
            "error",
            `Send "${send.sendId}" references missing target "${String(send.targetNodeId)}"`,
            [String(node.id), String(send.targetNodeId)]
          )
        );
      }
    }
  }
}

export function routingGraphIsValid(
  graph: PlaybackRoutingGraph,
  options?: { expectedInstrumentIds?: readonly InstrumentId[] }
): boolean {
  return !validateRoutingGraph(graph, options).some((d) => d.severity === "error");
}
