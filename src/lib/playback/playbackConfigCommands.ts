/**
 * Phase 6.4 — Playback-configuration command boundary.
 *
 * Separate from canonical EditTransaction / EditRevision / score history.
 * Mixer changes do not mutate notation dynamics or musical edit revision.
 */

import type { PlaybackRoutingNodeId } from "./identity";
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
  AudioBusNode,
  InstrumentPlaybackNode,
  OrchestralBusKind,
  PlaybackRoutingGraph,
  PlaybackRoutingNode,
  ReturnBusNode,
} from "./routingGraphTypes";
import { normalizeRoutingGraph } from "./normalizeRoutingGraph";
import {
  DEFAULT_MASTER_NODE_ID,
} from "./identity";

export const PLAYBACK_CONFIG_COMMAND_TYPES = Object.freeze([
  "SET_CHANNEL_GAIN",
  "SET_CHANNEL_PAN",
  "SET_CHANNEL_MUTE",
  "SET_CHANNEL_SOLO",
  "SET_CHANNEL_OUTPUT",
  "SET_SEND_LEVEL",
  "CREATE_BUS",
  "REMOVE_BUS",
] as const);

export type PlaybackConfigCommandType =
  (typeof PLAYBACK_CONFIG_COMMAND_TYPES)[number];

export type PlaybackConfigCommand =
  | { type: "SET_CHANNEL_GAIN"; nodeId: PlaybackRoutingNodeId; gainDb: number }
  | { type: "SET_CHANNEL_PAN"; nodeId: PlaybackRoutingNodeId; pan: number }
  | { type: "SET_CHANNEL_MUTE"; nodeId: PlaybackRoutingNodeId; mute: boolean }
  | { type: "SET_CHANNEL_SOLO"; nodeId: PlaybackRoutingNodeId; solo: boolean }
  | {
      type: "SET_CHANNEL_OUTPUT";
      nodeId: PlaybackRoutingNodeId;
      outputNodeId: PlaybackRoutingNodeId;
    }
  | {
      type: "SET_SEND_LEVEL";
      nodeId: PlaybackRoutingNodeId;
      sendId: string;
      levelDb: number;
    }
  | {
      type: "CREATE_BUS";
      nodeId: PlaybackRoutingNodeId;
      busKind: Exclude<OrchestralBusKind, "reverb" | "master">;
      name: string;
    }
  | { type: "REMOVE_BUS"; nodeId: PlaybackRoutingNodeId };

export type PlaybackConfigCommandResult = {
  graph: PlaybackRoutingGraph;
  diagnostics: readonly PlaybackDiagnostic[];
};

function findNodeIndex(
  nodes: PlaybackRoutingNode[],
  nodeId: PlaybackRoutingNodeId
): number {
  return nodes.findIndex((n) => String(n.id) === String(nodeId));
}

function bumpRevision(graph: PlaybackRoutingGraph): PlaybackRoutingGraph {
  return Object.freeze({ ...graph, revision: graph.revision + 1 });
}

export function isPlaybackConfigCommandType(
  value: string
): value is PlaybackConfigCommandType {
  return (PLAYBACK_CONFIG_COMMAND_TYPES as readonly string[]).includes(value);
}

/** Config commands are intentionally excluded from all edit mutation allowlists. */
export function playbackConfigCommandExcludedFromEditAllowlist(
  editAllowlist: readonly string[]
): boolean {
  for (const cmd of PLAYBACK_CONFIG_COMMAND_TYPES) {
    if (editAllowlist.includes(cmd)) {
      return false;
    }
  }
  return true;
}

export function dispatchPlaybackConfigCommand(
  graph: PlaybackRoutingGraph,
  command: PlaybackConfigCommand
): PlaybackConfigCommandResult {
  const diagnostics: PlaybackDiagnostic[] = [];
  const nodes = [...graph.nodes];
  const edges = [...graph.edges];

  switch (command.type) {
    case "SET_CHANNEL_GAIN": {
      if (!isGainDbInRange(command.gainDb)) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_GAIN_OUT_OF_RANGE,
            "error",
            "gainDb out of range",
            [String(command.nodeId)]
          )
        );
        break;
      }
      const idx = findNodeIndex(nodes, command.nodeId);
      if (idx < 0) {
        diagnostics.push(missingNode(command.nodeId));
        break;
      }
      nodes[idx] = Object.freeze({ ...nodes[idx]!, gainDb: command.gainDb });
      break;
    }
    case "SET_CHANNEL_PAN": {
      if (!isPanInRange(command.pan)) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_PAN_OUT_OF_RANGE,
            "error",
            "pan out of range",
            [String(command.nodeId)]
          )
        );
        break;
      }
      const idx = findNodeIndex(nodes, command.nodeId);
      if (idx < 0) {
        diagnostics.push(missingNode(command.nodeId));
        break;
      }
      const node = nodes[idx]!;
      if (node.kind !== "instrument" && node.kind !== "bus" && node.kind !== "return") {
        diagnostics.push(invalidCommand("Pan only applies to instrument, bus, or return nodes"));
        break;
      }
      nodes[idx] = Object.freeze({ ...node, pan: command.pan });
      break;
    }
    case "SET_CHANNEL_MUTE": {
      const idx = findNodeIndex(nodes, command.nodeId);
      if (idx < 0) {
        diagnostics.push(missingNode(command.nodeId));
        break;
      }
      nodes[idx] = Object.freeze({ ...nodes[idx]!, mute: command.mute });
      break;
    }
    case "SET_CHANNEL_SOLO": {
      const idx = findNodeIndex(nodes, command.nodeId);
      if (idx < 0) {
        diagnostics.push(missingNode(command.nodeId));
        break;
      }
      const node = nodes[idx]!;
      if (node.kind !== "instrument" && node.kind !== "bus") {
        diagnostics.push(invalidCommand("Solo only applies to instrument or bus nodes"));
        break;
      }
      nodes[idx] = Object.freeze({ ...node, solo: command.solo });
      break;
    }
    case "SET_CHANNEL_OUTPUT": {
      const idx = findNodeIndex(nodes, command.nodeId);
      if (idx < 0) {
        diagnostics.push(missingNode(command.nodeId));
        break;
      }
      const node = nodes[idx]!;
      if (node.kind !== "instrument" && node.kind !== "bus" && node.kind !== "return") {
        diagnostics.push(invalidCommand("Output assignment unsupported for this node kind"));
        break;
      }
      if (!nodes.some((n) => String(n.id) === String(command.outputNodeId))) {
        diagnostics.push(missingNode(command.outputNodeId));
        break;
      }
      nodes[idx] = Object.freeze({ ...node, outputNodeId: command.outputNodeId });
      edges.push(
        Object.freeze({
          fromNodeId: node.id,
          toNodeId: command.outputNodeId,
        })
      );
      break;
    }
    case "SET_SEND_LEVEL": {
      if (!isSendLevelDbInRange(command.levelDb)) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_SEND_OUT_OF_RANGE,
            "error",
            "send level out of range",
            [String(command.nodeId), command.sendId]
          )
        );
        break;
      }
      const idx = findNodeIndex(nodes, command.nodeId);
      if (idx < 0) {
        diagnostics.push(missingNode(command.nodeId));
        break;
      }
      const node = nodes[idx]!;
      if (node.kind !== "instrument" && node.kind !== "bus") {
        diagnostics.push(invalidCommand("Sends only apply to instrument or bus nodes"));
        break;
      }
      const sends = node.sends.map((send) =>
        send.sendId === command.sendId
          ? Object.freeze({ ...send, levelDb: command.levelDb })
          : send
      );
      if (!sends.some((s) => s.sendId === command.sendId)) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_CONFIG_COMMAND_INVALID,
            "error",
            `Send "${command.sendId}" not found`,
            [String(command.nodeId), command.sendId]
          )
        );
        break;
      }
      nodes[idx] = Object.freeze({ ...node, sends: Object.freeze(sends) });
      break;
    }
    case "CREATE_BUS": {
      if (nodes.some((n) => String(n.id) === String(command.nodeId))) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_NODE_DUPLICATE,
            "error",
            `Bus node "${String(command.nodeId)}" already exists`,
            [String(command.nodeId)]
          )
        );
        break;
      }
      const busNode: AudioBusNode = Object.freeze({
        kind: "bus",
        id: command.nodeId,
        busKind: command.busKind,
        name: command.name,
        gainDb: 0,
        pan: 0,
        mute: false,
        solo: false,
        outputNodeId: DEFAULT_MASTER_NODE_ID,
        sends: Object.freeze([]),
      });
      nodes.push(busNode);
      edges.push(
        Object.freeze({
          fromNodeId: command.nodeId,
          toNodeId: DEFAULT_MASTER_NODE_ID,
        })
      );
      break;
    }
    case "REMOVE_BUS": {
      const idx = findNodeIndex(nodes, command.nodeId);
      if (idx < 0) {
        diagnostics.push(missingNode(command.nodeId));
        break;
      }
      const node = nodes[idx]!;
      if (node.kind !== "bus" && node.kind !== "return") {
        diagnostics.push(invalidCommand("REMOVE_BUS only applies to bus or return nodes"));
        break;
      }
      if (String(node.id) === String(graph.masterNodeId)) {
        diagnostics.push(invalidCommand("Cannot remove master bus"));
        break;
      }
      nodes.splice(idx, 1);
      const fallbackOutput = DEFAULT_MASTER_NODE_ID;
      for (let i = 0; i < nodes.length; i += 1) {
        const current = nodes[i]!;
        if (
          "outputNodeId" in current &&
          String(current.outputNodeId) === String(command.nodeId)
        ) {
          nodes[i] = Object.freeze({
            ...current,
            outputNodeId: fallbackOutput,
          }) as InstrumentPlaybackNode | AudioBusNode | ReturnBusNode;
        }
        if ("sends" in current) {
          const filtered = current.sends.filter(
            (s) => String(s.targetNodeId) !== String(command.nodeId)
          );
          if (filtered.length !== current.sends.length) {
            nodes[i] = Object.freeze({ ...current, sends: Object.freeze(filtered) });
          }
        }
      }
      break;
    }
    default: {
      const _exhaustive: never = command;
      return { graph, diagnostics: [invalidCommand(`Unknown command ${_exhaustive}`)] };
    }
  }

  const nextGraph = normalizeRoutingGraph(
    bumpRevision(
      Object.freeze({
        ...graph,
        nodes: Object.freeze(nodes),
        edges: Object.freeze(edges),
      })
    )
  );

  return Object.freeze({
    graph: nextGraph,
    diagnostics: Object.freeze(diagnostics),
  });
}

function missingNode(nodeId: PlaybackRoutingNodeId): PlaybackDiagnostic {
  return playbackDiagnostic(
    PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_NODE_MISSING,
    "error",
    `Node "${String(nodeId)}" not found`,
    [String(nodeId)]
  );
}

function invalidCommand(message: string): PlaybackDiagnostic {
  return playbackDiagnostic(
    PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_CONFIG_COMMAND_INVALID,
    "error",
    message,
    []
  );
}
