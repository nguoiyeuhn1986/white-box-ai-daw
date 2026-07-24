/**
 * Phase 8.3 / 8.4 — Canonical operation creation and validation.
 */

import type { EditTransaction } from "@/lib/editing/commandBus";
import {
  cloneCanonicalJson,
  collaborationFingerprint,
  deepFreezeCanonical,
  stableJsonStringify,
  utf8ByteLength,
} from "./canonicalJson";
import { collaborationOperationId } from "./identity";
import type {
  CollaborationActorId,
  CollaborationDiagnostic,
  CollaborationOperation,
  CollaborationOperationKind,
  CollaborationProjectId,
  CollaborationScope,
  CollaborationScopeKind,
  CollaborationSessionId,
  CollaborationSessionPolicy,
  CollaborationVectorClock,
} from "./types";
import {
  COLLABORATION_PROTOCOL_VERSION,
  DEFAULT_COLLABORATION_SESSION_POLICY,
} from "./types";

function uniqueSorted(values: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(values.filter((value) => value.length > 0))].sort()
  );
}

export function normalizeCollaborationScope(
  scope: CollaborationScope
): CollaborationScope {
  return deepFreezeCanonical({
    kind: scope.kind,
    entityIds: uniqueSorted(scope.entityIds),
    measureIds: uniqueSorted(scope.measureIds),
    mutation: scope.mutation,
  });
}

export function collaborationOperationFingerprintInput(
  operation: Omit<CollaborationOperation, "contentFingerprint">
) {
  return {
    protocolVersion: operation.protocolVersion,
    id: operation.id,
    projectId: operation.projectId,
    sessionId: operation.sessionId,
    actorId: operation.actorId,
    clientSequence: operation.clientSequence,
    baseRevision: operation.baseRevision,
    lamport: operation.lamport,
    vectorClock: operation.vectorClock,
    kind: operation.kind,
    scope: operation.scope,
    transaction: operation.transaction,
    payload: operation.payload,
    createdAtUnixMs: operation.createdAtUnixMs,
  };
}

export type CreateCollaborationOperationInput = Readonly<{
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  actorId: CollaborationActorId;
  clientSequence: number;
  baseRevision: number;
  lamport: number;
  vectorClock: CollaborationVectorClock;
  kind: CollaborationOperationKind;
  scope: CollaborationScope;
  transaction?: EditTransaction;
  payload?: Readonly<Record<string, unknown>>;
  createdAtUnixMs: number;
}>;

export function createCollaborationOperation(
  input: CreateCollaborationOperationInput
): CollaborationOperation {
  const withoutFingerprint: Omit<CollaborationOperation, "contentFingerprint"> = {
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    id: collaborationOperationId(input.actorId, input.clientSequence),
    projectId: input.projectId,
    sessionId: input.sessionId,
    actorId: input.actorId,
    clientSequence: input.clientSequence,
    baseRevision: input.baseRevision,
    lamport: input.lamport,
    vectorClock: cloneCanonicalJson(input.vectorClock),
    kind: input.kind,
    scope: normalizeCollaborationScope(input.scope),
    ...(input.transaction !== undefined
      ? { transaction: cloneCanonicalJson(input.transaction) }
      : {}),
    ...(input.payload !== undefined
      ? { payload: cloneCanonicalJson(input.payload) }
      : {}),
    createdAtUnixMs: input.createdAtUnixMs,
  };
  const contentFingerprint = collaborationFingerprint(
    collaborationOperationFingerprintInput(withoutFingerprint),
    "colo"
  );
  return deepFreezeCanonical({
    ...withoutFingerprint,
    contentFingerprint,
  });
}

const SCOPE_KINDS = new Set<CollaborationScopeKind>([
  "note",
  "relation",
  "measure",
  "staff",
  "instrument",
  "scoreEvent",
  "layout",
  "topology",
  "comment",
  "project",
]);

export function validateCollaborationOperation(
  operation: CollaborationOperation,
  policy: CollaborationSessionPolicy = DEFAULT_COLLABORATION_SESSION_POLICY
): CollaborationDiagnostic[] {
  const diagnostics: CollaborationDiagnostic[] = [];
  const fail = (code: string, message: string): void => {
    diagnostics.push({
      code,
      severity: "error",
      message,
      operationId: operation.id,
    });
  };

  if (operation.protocolVersion !== COLLABORATION_PROTOCOL_VERSION) {
    fail("COLLAB_PROTOCOL_VERSION_UNSUPPORTED", "Unsupported protocol version");
  }
  if (
    Number.isSafeInteger(operation.clientSequence) &&
    operation.clientSequence >= 1 &&
    operation.id !==
      collaborationOperationId(operation.actorId, operation.clientSequence)
  ) {
    fail(
      "COLLAB_OPERATION_IDENTITY_MISMATCH",
      "Operation id must derive from actor id and client sequence"
    );
  }
  for (const [label, value, minimum] of [
    ["clientSequence", operation.clientSequence, 1],
    ["baseRevision", operation.baseRevision, 0],
    ["lamport", operation.lamport, 1],
    ["createdAtUnixMs", operation.createdAtUnixMs, 0],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < minimum) {
      fail(
        "COLLAB_OPERATION_COUNTER_INVALID",
        `${label} must be a safe integer >= ${String(minimum)}`
      );
    }
  }
  if (!SCOPE_KINDS.has(operation.scope.kind)) {
    fail("COLLAB_SCOPE_INVALID", "Unknown collaboration scope");
  }
  if (operation.kind === "edit" && !operation.transaction) {
    fail("COLLAB_EDIT_TRANSACTION_MISSING", "Edit operation requires transaction");
  }
  if (operation.kind !== "edit" && operation.transaction) {
    fail(
      "COLLAB_NON_EDIT_TRANSACTION_FORBIDDEN",
      "Only edit operations may contain command transactions"
    );
  }
  const vectorCounter = operation.vectorClock[String(operation.actorId)] ?? 0;
  if (vectorCounter !== operation.clientSequence) {
    fail(
      "COLLAB_VECTOR_SEQUENCE_MISMATCH",
      "Actor vector counter must equal client sequence"
    );
  }

  let serialized = "";
  try {
    serialized = stableJsonStringify(operation);
  } catch (error) {
    fail(
      "COLLAB_OPERATION_NOT_SERIALIZABLE",
      error instanceof Error ? error.message : "Operation is not serializable"
    );
  }
  if (utf8ByteLength(serialized) > policy.maxOperationBytes) {
    fail("COLLAB_OPERATION_TOO_LARGE", "Operation exceeds configured size limit");
  }

  const expected = collaborationFingerprint(
    collaborationOperationFingerprintInput(operation),
    "colo"
  );
  if (operation.contentFingerprint !== expected) {
    fail(
      "COLLAB_OPERATION_FINGERPRINT_MISMATCH",
      "Operation content fingerprint mismatch"
    );
  }
  return diagnostics;
}
