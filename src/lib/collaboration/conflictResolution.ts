/**
 * Phase 8.6 — Deterministic concurrent-operation conflict policy.
 *
 * Causally ordered operations are never treated as conflicts. Disjoint scopes
 * commute. Concurrent destructive/structural overlap is explicit; the layer
 * never silently merges score topology.
 */

import { compareVectorClocks } from "./clock";
import type {
  CollaborationDiagnostic,
  CollaborationOperation,
  CollaborationOperationId,
  CollaborationScope,
} from "./types";

export type CollaborationConflictResolution = Readonly<{
  relation: "ordered" | "commute" | "winner" | "manual";
  applyOrder: readonly CollaborationOperationId[];
  winnerId?: CollaborationOperationId;
  loserId?: CollaborationOperationId;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

function intersects(left: readonly string[], right: readonly string[]): boolean {
  if (left.length === 0 || right.length === 0) return false;
  const values = new Set(left);
  return right.some((value) => values.has(value));
}

export function collaborationScopesOverlap(
  left: CollaborationScope,
  right: CollaborationScope
): boolean {
  if (left.kind === "project" || right.kind === "project") return true;
  return (
    intersects(left.entityIds, right.entityIds) ||
    intersects(left.measureIds, right.measureIds)
  );
}

export function compareOperationPriority(
  left: CollaborationOperation,
  right: CollaborationOperation
): number {
  if (left.lamport !== right.lamport) return left.lamport - right.lamport;
  const actor = String(left.actorId).localeCompare(String(right.actorId));
  if (actor !== 0) return actor;
  return String(left.id).localeCompare(String(right.id));
}

function ordered(
  first: CollaborationOperation,
  second: CollaborationOperation
): CollaborationConflictResolution {
  return {
    relation: "ordered",
    applyOrder: [first.id, second.id],
    diagnostics: [],
  };
}

function conflictDiagnostic(
  code: string,
  operation: CollaborationOperation,
  other: CollaborationOperation,
  severity: "info" | "warning" | "error",
  message: string
): CollaborationDiagnostic {
  return {
    code,
    severity,
    message,
    operationId: operation.id,
    entityIds: [
      ...new Set([
        ...operation.scope.entityIds,
        ...other.scope.entityIds,
        ...operation.scope.measureIds,
        ...other.scope.measureIds,
      ]),
    ].sort(),
  };
}

export function resolveCollaborationConflict(
  left: CollaborationOperation,
  right: CollaborationOperation
): CollaborationConflictResolution {
  const causal = compareVectorClocks(left.vectorClock, right.vectorClock);
  if (causal === "before") return ordered(left, right);
  if (causal === "after") return ordered(right, left);
  if (causal === "equal") {
    if (left.id === right.id) {
      return {
        relation: "ordered",
        applyOrder: [left.id],
        diagnostics: [],
      };
    }
    return compareOperationPriority(left, right) <= 0
      ? ordered(left, right)
      : ordered(right, left);
  }

  if (!collaborationScopesOverlap(left.scope, right.scope)) {
    const applyOrder =
      compareOperationPriority(left, right) <= 0
        ? [left.id, right.id]
        : [right.id, left.id];
    return {
      relation: "commute",
      applyOrder,
      diagnostics: [
        conflictDiagnostic(
          "COLLAB_CONCURRENT_DISJOINT_COMMUTE",
          left,
          right,
          "info",
          "Concurrent operations have disjoint scopes and may commute"
        ),
      ],
    };
  }

  const manual =
    left.scope.mutation === "structural" ||
    right.scope.mutation === "structural" ||
    left.scope.kind === "topology" ||
    right.scope.kind === "topology";
  if (manual) {
    return {
      relation: "manual",
      applyOrder: [],
      diagnostics: [
        conflictDiagnostic(
          "COLLAB_STRUCTURAL_CONFLICT_REQUIRES_REVIEW",
          left,
          right,
          "error",
          "Concurrent structural/topology edits require explicit review"
        ),
      ],
    };
  }

  let winner: CollaborationOperation;
  let loser: CollaborationOperation;
  if (left.scope.mutation === "delete" && right.scope.mutation !== "delete") {
    winner = left;
    loser = right;
  } else if (
    right.scope.mutation === "delete" &&
    left.scope.mutation !== "delete"
  ) {
    winner = right;
    loser = left;
  } else if (compareOperationPriority(left, right) >= 0) {
    winner = left;
    loser = right;
  } else {
    winner = right;
    loser = left;
  }

  return {
    relation: "winner",
    applyOrder: [winner.id],
    winnerId: winner.id,
    loserId: loser.id,
    diagnostics: [
      conflictDiagnostic(
        winner.scope.mutation === "delete"
          ? "COLLAB_DELETE_DOMINATES_CONCURRENT_UPDATE"
          : "COLLAB_CONCURRENT_LAST_WRITER_WINS",
        winner,
        loser,
        "warning",
        `Concurrent overlap resolved in favor of ${String(winner.id)}`
      ),
    ],
  };
}
