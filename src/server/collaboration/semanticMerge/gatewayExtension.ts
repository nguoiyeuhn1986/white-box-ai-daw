/**
 * Phase 12.4 — Semantic merge gateway extension wiring.
 */

import {
  createCollaborationSemanticMergeWrapperFrame,
  negotiateSemanticMergeProtocolExtension,
  SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME,
  SEMANTIC_MERGE_PROTOCOL_VERSION,
  type CollaborationSemanticMergeWrapperFrame,
  type SemanticMergeProtocolInnerFrame,
  validateSemanticMergeProtocolInnerFrame,
} from "@/lib/collaboration/semanticMerge/protocol";
import type {
  CollaborationHelloFrame,
  CollaborationProjectId,
  CollaborationProtocolExtension,
  CollaborationSessionId,
} from "@/lib/collaboration";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  CollaborationServerResult,
} from "../types";
import {
  asCollaborationMergeSessionId,
  type CollaborationMergeSessionId,
} from "./repository";
import type { ServerSemanticMergeService } from "./service";

export type SemanticMergeGatewayConnectionState = Readonly<{
  semanticMergeEnabled: boolean;
  semanticMergeProtocolVersion?: typeof SEMANTIC_MERGE_PROTOCOL_VERSION;
}>;

export type SemanticMergeGatewayReceiveResult = Readonly<{
  directReplies: readonly CollaborationSemanticMergeWrapperFrame[];
  connectionState: SemanticMergeGatewayConnectionState;
}>;

export type SemanticMergeGatewayExtension = Readonly<{
  negotiateHello: (
    hello: CollaborationHelloFrame
  ) => SemanticMergeGatewayConnectionState;
  buildWelcomeExtensions: (
    state: SemanticMergeGatewayConnectionState
  ) => readonly CollaborationProtocolExtension[] | undefined;
  shouldReceiveSemanticMergeFrames: (
    state: SemanticMergeGatewayConnectionState
  ) => boolean;
  handleReceive: (input: {
    wrapper: CollaborationSemanticMergeWrapperFrame;
    projectId: CollaborationProjectId;
    sessionId: CollaborationSessionId;
    principal: AuthenticatedCollaborationPrincipal;
    connectionState: SemanticMergeGatewayConnectionState;
    nowUnixMs: number;
    auditEventId: CollaborationAuditEventId;
    incomingOperation?: import("@/lib/collaboration").CollaborationOperation;
    headSnapshot?: import("@/lib/collaboration").SemanticMergeBranchSnapshot;
    baseSnapshot?: import("@/lib/collaboration").SemanticMergeBranchSnapshot;
    resolutionAuditEventId?: CollaborationAuditEventId;
    resolvedAuditEventId?: CollaborationAuditEventId;
  }) => Promise<CollaborationServerResult<SemanticMergeGatewayReceiveResult>>;
}>;

function initialConnectionState(): SemanticMergeGatewayConnectionState {
  return Object.freeze({ semanticMergeEnabled: false });
}

export function createSemanticMergeGatewayExtension(input: {
  service: ServerSemanticMergeService;
}): SemanticMergeGatewayExtension {
  return {
    negotiateHello(hello) {
      const negotiated = negotiateSemanticMergeProtocolExtension(hello.extensions);
      if (!negotiated.ok) return initialConnectionState();
      return Object.freeze({
        semanticMergeEnabled: true,
        semanticMergeProtocolVersion: negotiated.version,
      });
    },

    buildWelcomeExtensions(state) {
      if (!state.semanticMergeEnabled || !state.semanticMergeProtocolVersion) {
        return undefined;
      }
      return Object.freeze([
        {
          name: SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME,
          version: state.semanticMergeProtocolVersion,
        },
      ]);
    },

    shouldReceiveSemanticMergeFrames(state) {
      return state.semanticMergeEnabled;
    },

    async handleReceive(request) {
      if (!request.connectionState.semanticMergeEnabled) {
        return {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            retryable: false,
            message: "Semantic merge extension is not enabled for this connection",
          },
        };
      }
      const diagnostics = validateSemanticMergeProtocolInnerFrame(
        request.wrapper.frame
      );
      if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
        return {
          ok: false,
          error: {
            code: "OPERATION_INVALID",
            retryable: false,
            message: diagnostics[0]?.message ?? "Semantic merge frame is invalid",
          },
        };
      }

      const replies: CollaborationSemanticMergeWrapperFrame[] = [];
      const frame = request.wrapper.frame;

      if (frame.type === "reviewSurface") {
        const surface = await input.service.getReviewSurface({
          principal: request.principal,
          projectId: request.projectId,
          mergeSessionId: asCollaborationMergeSessionId(
            frame.surface.mergeSessionId
          ),
          nowUnixMs: request.nowUnixMs,
        });
        if (!surface.ok) return surface;
        replies.push(
          createCollaborationSemanticMergeWrapperFrame({
            projectId: request.projectId,
            sessionId: request.sessionId,
            frame: { type: "reviewSurface", surface: surface.value },
          })
        );
      }

      if (frame.type === "resolutionSubmit") {
        if (
          !request.incomingOperation ||
          !request.headSnapshot ||
          !request.baseSnapshot ||
          !request.resolutionAuditEventId ||
          !request.resolvedAuditEventId
        ) {
          return {
            ok: false,
            error: {
              code: "MERGE_PLAN_INVALID",
              retryable: false,
              message: "Resolution submit requires merge planning context",
            },
          };
        }
        const resolved = await input.service.submitResolution({
          principal: request.principal,
          projectId: request.projectId,
          mergeSessionId: asCollaborationMergeSessionId(frame.mergeSessionId),
          conflictId: frame.conflictId,
          kind: frame.kind,
          expectedProjectVersion: frame.expectedProjectVersion,
          expectedHeadFingerprint: frame.expectedHeadFingerprint,
          ...(frame.explicitReplacementFingerprint !== undefined
            ? {
                explicitReplacementFingerprint:
                  frame.explicitReplacementFingerprint,
              }
            : {}),
          ...(frame.remapTargetAnchorId !== undefined
            ? { remapTargetAnchorId: frame.remapTargetAnchorId }
            : {}),
          incomingOperation: request.incomingOperation,
          headSnapshot: request.headSnapshot,
          baseSnapshot: request.baseSnapshot,
          nowUnixMs: request.nowUnixMs,
          auditEventId: request.auditEventId,
          resolutionAuditEventId: request.resolutionAuditEventId,
          resolvedAuditEventId: request.resolvedAuditEventId,
        });
        if (!resolved.ok) return resolved;
        replies.push(
          createCollaborationSemanticMergeWrapperFrame({
            projectId: request.projectId,
            sessionId: request.sessionId,
            frame: {
              type: "resolutionAck",
              mergeSessionId: frame.mergeSessionId,
              conflictId: frame.conflictId,
              serverSequence: resolved.value.operation?.serverSequence,
              resultingRevision: resolved.value.resultingRevision,
              resultingFingerprint: resolved.value.resultingFingerprint,
              duplicate: resolved.value.duplicate,
            },
          })
        );
      }

      return {
        ok: true,
        value: {
          directReplies: Object.freeze(replies),
          connectionState: request.connectionState,
        },
      };
    },
  };
}
