/**
 * Phase 12.3 — Anchor lineage graph and deterministic remap helpers.
 */

import { collaborationFingerprint, deepFreezeCanonical } from "../canonicalJson";

export type AnchorLineageNode = Readonly<{
  anchorId: string;
  lineageKey: string;
  parentAnchorId?: string;
  successorAnchorId?: string;
}>;

export type AnchorLineageEdge = Readonly<{
  fromAnchorId: string;
  toAnchorId: string;
}>;

export type AnchorLineageGraph = Readonly<{
  nodes: readonly AnchorLineageNode[];
  edges: readonly AnchorLineageEdge[];
}>;

function uniqueSorted(values: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(values.filter((value) => value.length > 0))].sort()
  );
}

function compareNodes(left: AnchorLineageNode, right: AnchorLineageNode): number {
  return left.anchorId.localeCompare(right.anchorId);
}

function compareEdges(left: AnchorLineageEdge, right: AnchorLineageEdge): number {
  const from = left.fromAnchorId.localeCompare(right.fromAnchorId);
  if (from !== 0) return from;
  return left.toAnchorId.localeCompare(right.toAnchorId);
}

export function normalizeAnchorLineageGraph(
  graph: AnchorLineageGraph
): AnchorLineageGraph {
  const nodes = Object.freeze(
    [...graph.nodes]
      .map((node) =>
        deepFreezeCanonical({
          anchorId: node.anchorId,
          lineageKey: node.lineageKey,
          ...(node.parentAnchorId !== undefined
            ? { parentAnchorId: node.parentAnchorId }
            : {}),
          ...(node.successorAnchorId !== undefined
            ? { successorAnchorId: node.successorAnchorId }
            : {}),
        })
      )
      .sort(compareNodes)
  );
  const edges = Object.freeze(
    [...graph.edges]
      .map((edge) =>
        deepFreezeCanonical({
          fromAnchorId: edge.fromAnchorId,
          toAnchorId: edge.toAnchorId,
        })
      )
      .sort(compareEdges)
  );
  return deepFreezeCanonical({ nodes, edges });
}

export function detectAmbiguousAnchorLineage(
  graph: AnchorLineageGraph
): readonly string[] {
  const successors = new Map<string, Set<string>>();
  for (const node of graph.nodes) {
    if (!node.successorAnchorId) continue;
    const values = successors.get(node.anchorId) ?? new Set<string>();
    values.add(node.successorAnchorId);
    successors.set(node.anchorId, values);
    if (values.size > 1) {
      return Object.freeze([node.anchorId]);
    }
  }
  const lineageKeys = new Map<string, string>();
  const ambiguous: string[] = [];
  for (const node of graph.nodes) {
    const existing = lineageKeys.get(node.lineageKey);
    if (existing && existing !== node.anchorId) {
      ambiguous.push(node.lineageKey);
    } else {
      lineageKeys.set(node.lineageKey, node.anchorId);
    }
  }
  return Object.freeze(uniqueSorted(ambiguous));
}

export function detectCyclicTopologyDependency(
  edges: readonly AnchorLineageEdge[],
  nodeIds: readonly string[]
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const id of nodeIds) adjacency.set(id, []);
  for (const edge of edges) {
    if (!adjacency.has(edge.fromAnchorId) || !adjacency.has(edge.toAnchorId)) {
      continue;
    }
    adjacency.get(edge.fromAnchorId)!.push(edge.toAnchorId);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function dfs(nodeId: string): boolean {
    if (visiting.has(nodeId)) return true;
    if (visited.has(nodeId)) return false;
    visiting.add(nodeId);
    for (const next of adjacency.get(nodeId) ?? []) {
      if (dfs(next)) return true;
    }
    visiting.delete(nodeId);
    visited.add(nodeId);
    return false;
  }
  for (const nodeId of nodeIds) {
    if (dfs(nodeId)) return true;
  }
  return false;
}

export type AnchorRemapResult = Readonly<{
  ok: boolean;
  targetAnchorId?: string;
  reason: string;
}>;

export function remapAnchorId(input: {
  graph: AnchorLineageGraph;
  sourceAnchorId: string;
}): AnchorRemapResult {
  const normalized = normalizeAnchorLineageGraph(input.graph);
  const ambiguous = detectAmbiguousAnchorLineage(normalized);
  if (ambiguous.length > 0) {
    return Object.freeze({
      ok: false,
      reason: "Ambiguous anchor lineage",
    });
  }
  const node = normalized.nodes.find(
    (candidate) => candidate.anchorId === input.sourceAnchorId
  );
  if (!node) {
    return Object.freeze({
      ok: false,
      reason: "Unknown anchor id",
    });
  }
  if (!node.successorAnchorId) {
    return Object.freeze({
      ok: false,
      reason: "Anchor has no known successor lineage",
    });
  }
  return Object.freeze({
    ok: true,
    targetAnchorId: node.successorAnchorId,
    reason: "Anchor remapped through known lineage",
  });
}

export function anchorLineageGraphFingerprint(
  graph: AnchorLineageGraph
): string {
  return collaborationFingerprint(normalizeAnchorLineageGraph(graph), "colal");
}
