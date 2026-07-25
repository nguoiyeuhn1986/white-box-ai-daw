/**
 * Phase 12.4 — Semantic merge protocol extension frames.
 */

import { deepFreezeCanonical } from "../canonicalJson";
import type {
  CollaborationDiagnostic,
  CollaborationProjectId,
  CollaborationSessionId,
} from "../types";
import { COLLABORATION_PROTOCOL_VERSION } from "../types";
import type { ManualMergeResolutionKind } from "./manualResolution";

export const SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME = "semanticMerge" as const;
export const SEMANTIC_MERGE_PROTOCOL_VERSION = 1 as const;

export type CollaborationProtocolExtension = Readonly<{
  name: string;
  version: number;
}>;

export const SEMANTIC_MERGE_PROTOCOL_FRAME_TYPES = [
  "reviewRequired",
  "reviewSurface",
  "resolutionSubmit",
  "resolutionAck",
] as const;

export type SemanticMergeProtocolFrameType =
  (typeof SEMANTIC_MERGE_PROTOCOL_FRAME_TYPES)[number];

const FORBIDDEN_SURFACE_TOKENS = [
  "password",
  "secret",
  "privatekey",
  "private_key",
  "access_token",
  "refresh_token",
  "authorization",
  "bearer ",
  "credential",
  "authcontext",
  "operation_json",
  "payload",
  "token_digest",
] as const;

export type MergeReviewConflictSurface = Readonly<{
  conflictId: string;
  scopeLabel: string;
  entityLabel: string;
  classification: string;
  relation: string;
  disposition: string;
  candidateDispositions: readonly string[];
  resolutionState: "pending" | "resolved" | "aborted";
  submitterDisplayName: string;
  submitterActorId: string;
}>;

export type MergeReviewSurfacePayload = Readonly<{
  mergeSessionId: string;
  projectVersion: number;
  headRevision: number;
  headFingerprint: string;
  planFingerprint: string;
  requestFingerprint: string;
  classification: string;
  conflicts: readonly MergeReviewConflictSurface[];
}>;

export type SemanticMergeReviewRequiredFrame = Readonly<{
  type: "reviewRequired";
  mergeSessionId: string;
  incomingOperationId: string;
  classification: string;
}>;

export type SemanticMergeReviewSurfaceFrame = Readonly<{
  type: "reviewSurface";
  surface: MergeReviewSurfacePayload;
}>;

export type SemanticMergeResolutionSubmitFrame = Readonly<{
  type: "resolutionSubmit";
  mergeSessionId: string;
  conflictId: string;
  kind: ManualMergeResolutionKind;
  expectedProjectVersion: number;
  expectedHeadFingerprint: string;
  explicitReplacementFingerprint?: string;
  remapTargetAnchorId?: string;
}>;

export type SemanticMergeResolutionAckFrame = Readonly<{
  type: "resolutionAck";
  mergeSessionId: string;
  conflictId: string;
  serverSequence?: number;
  resultingRevision?: number;
  resultingFingerprint?: string;
  duplicate?: boolean;
}>;

export type SemanticMergeProtocolInnerFrame =
  | SemanticMergeReviewRequiredFrame
  | SemanticMergeReviewSurfaceFrame
  | SemanticMergeResolutionSubmitFrame
  | SemanticMergeResolutionAckFrame;

export type CollaborationSemanticMergeWrapperFrame = Readonly<{
  type: "semanticMerge";
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  frame: SemanticMergeProtocolInnerFrame;
}>;

export function negotiateSemanticMergeProtocolExtension(
  extensions: readonly CollaborationProtocolExtension[] | undefined
):
  | Readonly<{ ok: true; version: typeof SEMANTIC_MERGE_PROTOCOL_VERSION }>
  | Readonly<{ ok: false; diagnostics: readonly CollaborationDiagnostic[] }> {
  const candidate = extensions?.find(
    (extension) => extension.name === SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME
  );
  if (!candidate) {
    return {
      ok: false,
      diagnostics: Object.freeze([
        {
          code: "SEMANTIC_MERGE_EXTENSION_ABSENT",
          severity: "info",
          message: "Client did not advertise semantic merge extension",
        },
      ]),
    };
  }
  if (candidate.version !== SEMANTIC_MERGE_PROTOCOL_VERSION) {
    return {
      ok: false,
      diagnostics: Object.freeze([
        {
          code: "SEMANTIC_MERGE_EXTENSION_VERSION",
          severity: "error",
          message: "Unsupported semantic merge protocol version",
        },
      ]),
    };
  }
  return { ok: true, version: SEMANTIC_MERGE_PROTOCOL_VERSION };
}

export function createCollaborationSemanticMergeWrapperFrame(input: {
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  frame: SemanticMergeProtocolInnerFrame;
}): CollaborationSemanticMergeWrapperFrame {
  return deepFreezeCanonical({
    type: "semanticMerge",
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: input.projectId,
    sessionId: input.sessionId,
    frame: input.frame,
  });
}

export function validateMergeReviewSurfacePayload(
  surface: MergeReviewSurfacePayload
): void {
  const serialized = JSON.stringify(surface).toLowerCase();
  for (const token of FORBIDDEN_SURFACE_TOKENS) {
    if (serialized.includes(token)) {
      throw new TypeError(
        `Merge review surface must not contain forbidden token: ${token}`
      );
    }
  }
}

export function validateSemanticMergeProtocolInnerFrame(
  frame: SemanticMergeProtocolInnerFrame
): readonly CollaborationDiagnostic[] {
  if (!SEMANTIC_MERGE_PROTOCOL_FRAME_TYPES.includes(frame.type)) {
    return Object.freeze([
      {
        code: "SEMANTIC_MERGE_FRAME_INVALID",
        severity: "error",
        message: "Unknown semantic merge frame type",
      },
    ]);
  }
  if (frame.type === "reviewSurface") {
    try {
      validateMergeReviewSurfacePayload(frame.surface);
    } catch (error) {
      return Object.freeze([
        {
          code: "SEMANTIC_MERGE_SURFACE_FORBIDDEN",
          severity: "error",
          message:
            error instanceof Error ? error.message : "Review surface is unsafe",
        },
      ]);
    }
  }
  return Object.freeze([]);
}
