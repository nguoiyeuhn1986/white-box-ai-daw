/**
 * Phase 8.3 — Versioned wire frames.
 *
 * The protocol defines bytes and validation only. Network authentication,
 * encryption, retry timing, and provider URLs belong to a transport adapter.
 */

import {
  cloneCanonicalJson,
  deepFreezeCanonical,
  stableJsonStringify,
  utf8ByteLength,
} from "./canonicalJson";
import type { CollaborationBootstrapSnapshot } from "./snapshot";
import { validateCollaborationBootstrapSnapshot } from "./snapshot";
import type {
  CollaborationCheckpointId,
  CollaborationDiagnostic,
  CollaborationOperation,
  CollaborationPresence,
  CollaborationProjectId,
  CollaborationSessionId,
} from "./types";
import { COLLABORATION_PROTOCOL_VERSION } from "./types";
import { validateCollaborationOperation } from "./operation";
import {
  parseRehearsalProtocolInnerFrame,
  REHEARSAL_PROTOCOL_VERSION,
  type CollaborationProtocolExtension,
  type CollaborationRehearsalWrapperFrame,
} from "./rehearsal/protocol";
import {
  SEMANTIC_MERGE_PROTOCOL_VERSION,
  validateSemanticMergeProtocolInnerFrame,
  type CollaborationSemanticMergeWrapperFrame,
} from "./semanticMerge/protocol";

export type { CollaborationProtocolExtension } from "./rehearsal/protocol";

export type CollaborationHelloFrame = Readonly<{
  type: "hello";
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  lastServerSequence: number;
  extensions?: readonly CollaborationProtocolExtension[];
}>;

export type CollaborationWelcomeFrame = Readonly<{
  type: "welcome";
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  acceptedExtensions?: readonly CollaborationProtocolExtension[];
}>;

export type CollaborationOperationFrame = Readonly<{
  type: "operation";
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  operation: CollaborationOperation;
  serverSequence?: number;
}>;

export type CollaborationAckFrame = Readonly<{
  type: "ack";
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  operationId: string;
  serverSequence: number;
}>;

export type CollaborationPresenceFrame = Readonly<{
  type: "presence";
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  presence: CollaborationPresence;
}>;

export type CollaborationSnapshotFrame = Readonly<{
  type: "snapshot";
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  snapshot: CollaborationBootstrapSnapshot;
  serverSequence: number;
  checkpointId?: CollaborationCheckpointId;
}>;

export type CollaborationErrorFrame = Readonly<{
  type: "error";
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  code: string;
  message: string;
  retryable: boolean;
  operationId?: string;
}>;

export type CollaborationFrame =
  | CollaborationHelloFrame
  | CollaborationWelcomeFrame
  | CollaborationOperationFrame
  | CollaborationAckFrame
  | CollaborationPresenceFrame
  | CollaborationSnapshotFrame
  | CollaborationErrorFrame
  | CollaborationRehearsalWrapperFrame
  | CollaborationSemanticMergeWrapperFrame;

export type ParseCollaborationFrameResult =
  | Readonly<{
      ok: true;
      frame: CollaborationFrame;
      diagnostics: readonly [];
    }>
  | Readonly<{
      ok: false;
      diagnostics: readonly CollaborationDiagnostic[];
    }>;

export function serializeCollaborationFrame(frame: CollaborationFrame): string {
  return stableJsonStringify(frame);
}

function invalidFrame(
  code: string,
  message: string
): ParseCollaborationFrameResult {
  return {
    ok: false,
    diagnostics: [{ code, severity: "error", message }],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validateHelloExtensions(
  extensions: unknown
): ParseCollaborationFrameResult | null {
  if (extensions === undefined) return null;
  if (!Array.isArray(extensions)) {
    return invalidFrame(
      "COLLAB_HELLO_EXTENSIONS_INVALID",
      "Hello extensions must be an array"
    );
  }
  for (const item of extensions) {
    if (!isRecord(item)) {
      return invalidFrame(
        "COLLAB_HELLO_EXTENSIONS_INVALID",
        "Hello extension entries must be objects"
      );
    }
    if (typeof item.name !== "string" || !item.name) {
      return invalidFrame(
        "COLLAB_HELLO_EXTENSIONS_INVALID",
        "Hello extension name is required"
      );
    }
    if (
      typeof item.version !== "number" ||
      !Number.isSafeInteger(item.version) ||
      item.version < 1
    ) {
      return invalidFrame(
        "COLLAB_HELLO_EXTENSIONS_INVALID",
        "Hello extension version must be a positive safe integer"
      );
    }
  }
  return null;
}

export function parseCollaborationFrame(
  serialized: string,
  maxBytes = 1024 * 1024
): ParseCollaborationFrameResult {
  if (utf8ByteLength(serialized) > maxBytes) {
    return invalidFrame(
      "COLLAB_FRAME_TOO_LARGE",
      "Collaboration frame exceeds configured size"
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return invalidFrame("COLLAB_FRAME_JSON_INVALID", "Frame is not valid JSON");
  }
  if (!isRecord(parsed)) {
    return invalidFrame("COLLAB_FRAME_SHAPE_INVALID", "Frame must be an object");
  }
  if (parsed.protocolVersion !== COLLABORATION_PROTOCOL_VERSION) {
    return invalidFrame(
      "COLLAB_PROTOCOL_VERSION_UNSUPPORTED",
      "Unsupported collaboration protocol version"
    );
  }
  if (typeof parsed.type !== "string") {
    return invalidFrame("COLLAB_FRAME_TYPE_MISSING", "Frame type is required");
  }
  if (
    ![
      "hello",
      "welcome",
      "operation",
      "ack",
      "presence",
      "snapshot",
      "error",
      "rehearsal",
      "semanticMerge",
    ].includes(parsed.type)
  ) {
    return invalidFrame("COLLAB_FRAME_TYPE_UNKNOWN", "Unknown frame type");
  }

  const frame = cloneCanonicalJson(parsed) as CollaborationFrame;
  if (frame.type === "hello") {
    const extensionIssue = validateHelloExtensions(
      (parsed as Record<string, unknown>).extensions
    );
    if (extensionIssue) return extensionIssue;
  }
  if (frame.type === "welcome") {
    const extensionIssue = validateHelloExtensions(
      (parsed as Record<string, unknown>).acceptedExtensions
    );
    if (extensionIssue) return extensionIssue;
  }
  if (frame.type === "rehearsal") {
    if (frame.rehearsalProtocolVersion !== REHEARSAL_PROTOCOL_VERSION) {
      return invalidFrame(
        "REHEARSAL_PROTOCOL_VERSION_UNSUPPORTED",
        "Unsupported rehearsal protocol version"
      );
    }
    const inner = parseRehearsalProtocolInnerFrame(frame.frame);
    if (!inner.ok) {
      return { ok: false, diagnostics: inner.diagnostics };
    }
    return deepFreezeCanonical({
      ok: true,
      frame: {
        ...frame,
        frame: inner.frame,
      },
      diagnostics: [],
    });
  }
  if (frame.type === "semanticMerge") {
    if (frame.protocolVersion !== COLLABORATION_PROTOCOL_VERSION) {
      return invalidFrame(
        "SEMANTIC_MERGE_PROTOCOL_VERSION_UNSUPPORTED",
        "Unsupported collaboration protocol version for semantic merge wrapper"
      );
    }
    const diagnostics = validateSemanticMergeProtocolInnerFrame(frame.frame);
    if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
      return { ok: false, diagnostics };
    }
    return deepFreezeCanonical({
      ok: true,
      frame,
      diagnostics: [],
    });
  }
  if (frame.type === "operation") {
    const diagnostics = validateCollaborationOperation(frame.operation);
    if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
      return { ok: false, diagnostics };
    }
  }
  if (frame.type === "snapshot") {
    const diagnostics = validateCollaborationBootstrapSnapshot(frame.snapshot);
    if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
      return { ok: false, diagnostics };
    }
  }
  if (
    (frame.type === "ack" ||
      frame.type === "snapshot" ||
      frame.type === "operation") &&
    "serverSequence" in frame &&
    frame.serverSequence !== undefined &&
    (!Number.isSafeInteger(frame.serverSequence) || frame.serverSequence < 1)
  ) {
    return invalidFrame(
      "COLLAB_SERVER_SEQUENCE_INVALID",
      "Server sequence must be a positive safe integer"
    );
  }
  return deepFreezeCanonical({ ok: true, frame, diagnostics: [] });
}
