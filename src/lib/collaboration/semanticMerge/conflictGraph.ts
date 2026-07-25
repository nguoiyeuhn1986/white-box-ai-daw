/**
 * Phase 12.1 — Semantic merge conflict graph normalization and validation.
 */

import { deepFreezeCanonical } from "../canonicalJson";
import {
  asSemanticMergeConflictId,
} from "./identity";
import type {
  SemanticMergeConflictGraph,
  SemanticMergeConflictNode,
  SemanticMergeDependencyEdge,
  SemanticMergePolicy,
} from "./types";
import { DEFAULT_SEMANTIC_MERGE_POLICY } from "./types";

function uniqueSorted(values: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(values.filter((value) => value.length > 0))].sort()
  );
}

function edgeKey(edge: SemanticMergeDependencyEdge): string {
  return `${String(edge.fromConflictId)}->${String(edge.toConflictId)}`;
}

function compareConflictNodes(
  left: SemanticMergeConflictNode,
  right: SemanticMergeConflictNode
): number {
  return String(left.id).localeCompare(String(right.id));
}

function compareDependencyEdges(
  left: SemanticMergeDependencyEdge,
  right: SemanticMergeDependencyEdge
): number {
  const from = String(left.fromConflictId).localeCompare(
    String(right.fromConflictId)
  );
  if (from !== 0) return from;
  return String(left.toConflictId).localeCompare(String(right.toConflictId));
}

export function normalizeSemanticMergeConflictNode(
  node: SemanticMergeConflictNode
): SemanticMergeConflictNode {
  return deepFreezeCanonical({
    id: asSemanticMergeConflictId(String(node.id)),
    relation: node.relation,
    disposition: node.disposition,
    headOperationFingerprint: node.headOperationFingerprint,
    incomingOperationFingerprint: node.incomingOperationFingerprint,
    affectedEntityIds: uniqueSorted(node.affectedEntityIds),
    affectedMeasureIds: uniqueSorted(node.affectedMeasureIds),
    scopeKinds: Object.freeze(
      [...new Set(node.scopeKinds)].sort() as SemanticMergeConflictNode["scopeKinds"]
    ),
  });
}

export function normalizeSemanticMergeDependencyEdge(
  edge: SemanticMergeDependencyEdge
): SemanticMergeDependencyEdge {
  return deepFreezeCanonical({
    fromConflictId: asSemanticMergeConflictId(String(edge.fromConflictId)),
    toConflictId: asSemanticMergeConflictId(String(edge.toConflictId)),
  });
}

export function normalizeSemanticMergeConflictGraph(
  graph: SemanticMergeConflictGraph
): SemanticMergeConflictGraph {
  const nodes = Object.freeze(
    [...graph.nodes]
      .map((node) => normalizeSemanticMergeConflictNode(node))
      .sort(compareConflictNodes)
  );
  const edges = Object.freeze(
    [...graph.edges]
      .map((edge) => normalizeSemanticMergeDependencyEdge(edge))
      .sort(compareDependencyEdges)
  );
  return deepFreezeCanonical({ nodes, edges });
}

export function detectSemanticMergeGraphCycle(
  edges: readonly SemanticMergeDependencyEdge[],
  nodeIds: readonly string[]
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const id of nodeIds) {
    adjacency.set(id, []);
  }
  for (const edge of edges) {
    const from = String(edge.fromConflictId);
    const to = String(edge.toConflictId);
    if (!adjacency.has(from) || !adjacency.has(to)) continue;
    adjacency.get(from)!.push(to);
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

export function validateSemanticMergeConflictGraph(
  graph: SemanticMergeConflictGraph,
  policy: SemanticMergePolicy = DEFAULT_SEMANTIC_MERGE_POLICY
): void {
  if (graph.nodes.length > policy.maxConflictNodes) {
    throw new TypeError(
      `Conflict graph exceeds maxConflictNodes (${policy.maxConflictNodes})`
    );
  }
  if (graph.edges.length > policy.maxConflictEdges) {
    throw new TypeError(
      `Conflict graph exceeds maxConflictEdges (${policy.maxConflictEdges})`
    );
  }

  const nodeIds = new Set<string>();
  for (const node of graph.nodes) {
    const id = String(node.id);
    if (nodeIds.has(id)) {
      throw new TypeError(`Duplicate conflict graph node: ${id}`);
    }
    nodeIds.add(id);
  }

  const edgeKeys = new Set<string>();
  for (const edge of graph.edges) {
    const from = String(edge.fromConflictId);
    const to = String(edge.toConflictId);
    if (from === to) {
      throw new TypeError("Conflict graph self-loop edges are forbidden");
    }
    if (!nodeIds.has(from) || !nodeIds.has(to)) {
      throw new TypeError("Conflict graph edge references unknown node");
    }
    const key = edgeKey(edge);
    if (edgeKeys.has(key)) {
      throw new TypeError(`Duplicate conflict graph edge: ${key}`);
    }
    edgeKeys.add(key);
  }

  if (detectSemanticMergeGraphCycle(graph.edges, [...nodeIds])) {
    throw new TypeError("Conflict graph contains a dependency cycle");
  }
}
