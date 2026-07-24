/**
 * Phase 8.5 — Bounded, idempotent, server-sequenced operation log.
 */

import { deepFreezeCanonical } from "./canonicalJson";
import type {
  CollaborationDiagnostic,
  CollaborationOperation,
  ConfirmedCollaborationOperation,
} from "./types";

export type CollaborationOperationLog = Readonly<{
  entries: readonly ConfirmedCollaborationOperation[];
  lastServerSequence: number;
  compactedThroughServerSequence: number;
}>;

export type IngestConfirmedOperationResult = Readonly<{
  status: "applied" | "duplicate" | "rejected";
  log: CollaborationOperationLog;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

export function createCollaborationOperationLog(
  compactedThroughServerSequence = 0
): CollaborationOperationLog {
  if (
    !Number.isSafeInteger(compactedThroughServerSequence) ||
    compactedThroughServerSequence < 0
  ) {
    throw new TypeError(
      "compactedThroughServerSequence must be a non-negative safe integer"
    );
  }
  return deepFreezeCanonical({
    entries: [],
    lastServerSequence: compactedThroughServerSequence,
    compactedThroughServerSequence,
  });
}
function result(
  status: IngestConfirmedOperationResult["status"],
  log: CollaborationOperationLog,
  diagnostics: readonly CollaborationDiagnostic[]
): IngestConfirmedOperationResult {
  return deepFreezeCanonical({ status, log, diagnostics: [...diagnostics] });
}

export function ingestConfirmedCollaborationOperation(input: {
  log: CollaborationOperationLog;
  serverSequence: number;
  operation: CollaborationOperation;
  maxEntries: number;
}): IngestConfirmedOperationResult {
  const { log, operation, serverSequence } = input;
  const existingById = log.entries.find(
    (entry) => entry.operation.id === operation.id
  );
  if (existingById) {
    if (
      existingById.operation.contentFingerprint ===
        operation.contentFingerprint &&
      existingById.serverSequence === serverSequence
    ) {
      return result("duplicate", log, []);
    }
    return result("rejected", log, [
      {
        code: "COLLAB_OPERATION_ID_FORK",
        severity: "error",
        message: "Operation id was replayed with divergent content or sequence",
        operationId: operation.id,
      },
    ]);
  }

  const existingBySequence = log.entries.find(
    (entry) => entry.serverSequence === serverSequence
  );
  if (existingBySequence) {
    return result("rejected", log, [
      {
        code: "COLLAB_SERVER_SEQUENCE_FORK",
        severity: "error",
        message: "Server sequence already belongs to another operation",
        operationId: operation.id,
      },
    ]);
  }

  const expected = log.lastServerSequence + 1;
  if (serverSequence !== expected) {
    return result("rejected", log, [
      {
        code:
          serverSequence > expected
            ? "COLLAB_SERVER_SEQUENCE_GAP"
            : "COLLAB_SERVER_SEQUENCE_STALE",
        severity: "error",
        message: `Expected server sequence ${String(expected)}, received ${String(
          serverSequence
        )}`,
        operationId: operation.id,
      },
    ]);
  }
  if (!Number.isSafeInteger(input.maxEntries) || input.maxEntries < 1) {
    throw new TypeError("maxEntries must be a positive safe integer");
  }

  const nextEntries = [
    ...log.entries,
    deepFreezeCanonical({ serverSequence, operation }),
  ];
  const overflow = Math.max(0, nextEntries.length - input.maxEntries);
  const retained = overflow > 0 ? nextEntries.slice(overflow) : nextEntries;
  const compactedThroughServerSequence =
    overflow > 0
      ? nextEntries[overflow - 1]!.serverSequence
      : log.compactedThroughServerSequence;
  return result(
    "applied",
    deepFreezeCanonical({
      entries: retained,
      lastServerSequence: serverSequence,
      compactedThroughServerSequence,
    }),
    overflow > 0
      ? [
          {
            code: "COLLAB_OPERATION_LOG_COMPACTED",
            severity: "info",
            message: `Compacted through server sequence ${String(
              compactedThroughServerSequence
            )}`,
          },
        ]
      : []
  );
}

export function findConfirmedCollaborationOperation(
  log: CollaborationOperationLog,
  operationId: string
): ConfirmedCollaborationOperation | undefined {
  return log.entries.find(
    (entry) => String(entry.operation.id) === operationId
  );
}
