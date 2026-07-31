/**
 * Phase 9.6 — Provider-neutral long-lived realtime gateway.
 *
 * A concrete Node/WebSocket process adapts sockets to `CollaborationGatewayPeer`.
 * The core owns authentication, resume, authorization, sequencing, broadcast,
 * presence TTL, rate limits, and safe close behavior.
 */

import {
  COLLABORATION_PROTOCOL_VERSION,
  deepFreezeCanonical,
  normalizeCollaborationPresence,
  parseCollaborationFrame,
  serializeCollaborationFrame,
  type CollaborationErrorFrame,
  type CollaborationFrame,
  type CollaborationHelloFrame,
  type CollaborationPresence,
  type CollaborationProjectId,
  type CollaborationSessionId,
} from "@/lib/collaboration";
import type { SignedClientOperation } from "@/lib/collaboration/deviceTrust";
import {
  canonicalEncryptedEnvelopeSignaturePayload,
  ciphertextFromBase64Url,
  computeCiphertextFingerprint,
  type EncryptedOperationEnvelope,
} from "@/lib/collaboration/e2ee/encryptedOperationPipeline";
import { authorizeCollaborationProjectAccess } from "./access";
import type {
  CollaborationAuthenticationProvider,
  CollaborationCredential,
} from "./auth";
import { buildCollaborationRecoveryPlan } from "./checkpoints";
import {
  createCollaborationFanoutDeliveryCoordinator,
  type CollaborationFanoutBus,
  type CollaborationFanoutEvent,
  type CollaborationFanoutHealth,
} from "./fanout";
import type { CollaborationHealthController } from "./health";
import type { CollaborationDurableRepository } from "./repository";
import {
  createCollaborationFixedWindowRateLimiter,
  sanitizeCollaborationCloseReason,
  type CollaborationRateLimiter,
} from "./security";
import type {
  AuthoritativeCollaborationSequencer,
  BlindEncryptedCollaborationSequencer,
} from "./sequencer";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  CollaborationServerConnection,
  CollaborationServerPolicy,
  CollaborationServerResult,
  DurableCollaborationAuditEvent,
} from "./types";
import { DEFAULT_COLLABORATION_SERVER_POLICY } from "./types";
import type {
  RehearsalGatewayConnectionState,
  RehearsalGatewayExtension,
} from "./rehearsal/gatewayExtension";
import type {
  SemanticMergeGatewayConnectionState,
  SemanticMergeGatewayExtension,
} from "./semanticMerge/gatewayExtension";
import { createCollaborationSemanticMergeWrapperFrame } from "@/lib/collaboration/semanticMerge/protocol";
import {
  createDeviceTrustRejectionAudit,
  verifyDeviceTrustedOperation,
  type DeviceTrustRegistryService,
  type VerifiedDeviceOperation,
} from "./deviceTrust";

export async function validateBlindEncryptedEnvelope(input: {
  envelope: EncryptedOperationEnvelope;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  maxCiphertextBytes: number;
  verifyDeviceSignature(input: {
    envelope: EncryptedOperationEnvelope;
    canonicalPayload: Uint8Array;
    principal: AuthenticatedCollaborationPrincipal;
  }): Promise<boolean>;
}): Promise<CollaborationServerResult<EncryptedOperationEnvelope>> {
  const { envelope, principal } = input;
  const routing = envelope?.routing;
  if (
    !routing ||
    routing.encryptionMode !== "mls-e2ee" ||
    routing.protocolVersion !== 1 ||
    routing.cipherSuiteId !== 0x0001 ||
    routing.contentType !== "operation" ||
    String(routing.projectId) !== String(input.projectId) ||
    String(routing.sessionId) !== String(input.sessionId) ||
    routing.actorId !== String(principal.actorId) ||
    routing.accountId !== String(principal.accountId) ||
    !routing.groupId ||
    !routing.operationId ||
    !routing.deviceKeyId ||
    !Number.isSafeInteger(routing.clientSequence) ||
    routing.clientSequence < 1 ||
    !Number.isSafeInteger(routing.epoch) ||
    routing.epoch < 0 ||
    envelope.signatureVersion !== 1
  ) {
    return {
      ok: false,
      error: {
        code: "OPERATION_INVALID",
        retryable: false,
        operationId: routing?.operationId,
        message: "Encrypted envelope routing is invalid",
      },
    };
  }
  let ciphertext: Uint8Array;
  try {
    ciphertext = ciphertextFromBase64Url(envelope.ciphertext);
  } catch {
    return {
      ok: false,
      error: {
        code: "OPERATION_INVALID",
        retryable: false,
        operationId: routing.operationId,
        message: "Encrypted envelope ciphertext encoding is invalid",
      },
    };
  }
  if (
    ciphertext.byteLength === 0 ||
    ciphertext.byteLength !== envelope.ciphertextByteLength ||
    ciphertext.byteLength > input.maxCiphertextBytes
  ) {
    return {
      ok: false,
      error: {
        code: "OPERATION_INVALID",
        retryable: false,
        operationId: routing.operationId,
        message: "Encrypted envelope ciphertext size is invalid",
      },
    };
  }
  if (
    (await computeCiphertextFingerprint(ciphertext)) !==
    envelope.ciphertextFingerprint
  ) {
    return {
      ok: false,
      error: {
        code: "OPERATION_INVALID",
        retryable: false,
        operationId: routing.operationId,
        message: "Encrypted envelope fingerprint is invalid",
      },
    };
  }
  const unsigned = {
    routing: envelope.routing,
    ciphertext: envelope.ciphertext,
    ciphertextByteLength: envelope.ciphertextByteLength,
    ciphertextFingerprint: envelope.ciphertextFingerprint,
    signatureVersion: envelope.signatureVersion,
  };
  if (
    !(await input.verifyDeviceSignature({
      envelope,
      canonicalPayload:
        canonicalEncryptedEnvelopeSignaturePayload(unsigned),
      principal,
    }))
  ) {
    return {
      ok: false,
      error: {
        code: "DEVICE_SIGNATURE_INVALID",
        retryable: false,
        operationId: routing.operationId,
        message: "Encrypted envelope device signature is invalid",
      },
    };
  }
  return { ok: true, value: envelope };
}

export interface CollaborationGatewayPeer {
  readonly id: string;
  send(serializedFrame: string): Promise<void>;
  close(code: number, reason: string): Promise<void>;
  bufferedBytes?(): number;
}

export type OpenCollaborationGatewayConnectionResult = Readonly<{
  connection: CollaborationServerConnection;
  replayedFrames: number;
}>;

type RuntimeConnection = {
  connection: CollaborationServerConnection;
  peer: CollaborationGatewayPeer;
  rehearsal: RehearsalGatewayConnectionState;
  semanticMerge: SemanticMergeGatewayConnectionState;
};

const SERVER_CLOSE_POLICY = 4003;
const SERVER_CLOSE_CAPACITY = 4008;
const SERVER_CLOSE_PROTOCOL = 4400;
const MAX_PEER_BUFFER_BYTES = 4 * 1024 * 1024;

function serverErrorFrame(
  code: string,
  message: string,
  retryable: boolean,
  operationId?: string
): CollaborationErrorFrame {
  return {
    type: "error",
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    code,
    message: message.slice(0, 500),
    retryable,
    ...(operationId ? { operationId } : {}),
  };
}

function connectionKey(projectId: CollaborationProjectId, sessionId: string) {
  return `${String(projectId)}\u0000${sessionId}`;
}

async function safeSend(
  runtime: RuntimeConnection,
  frame: CollaborationFrame
): Promise<boolean> {
  if (
    runtime.peer.bufferedBytes &&
    runtime.peer.bufferedBytes() > MAX_PEER_BUFFER_BYTES
  ) {
    await runtime.peer.close(
      SERVER_CLOSE_CAPACITY,
      "Collaboration peer is too slow"
    );
    return false;
  }
  try {
    await runtime.peer.send(serializeCollaborationFrame(frame));
    return true;
  } catch {
    try {
      await runtime.peer.close(
        1011,
        "Collaboration transport delivery failed"
      );
    } catch {
      // The peer is already unavailable; connection cleanup is caller-owned.
    }
    return false;
  }
}

export function createCollaborationRealtimeGateway(input: {
  authentication: CollaborationAuthenticationProvider;
  repository: CollaborationDurableRepository;
  sequencer: AuthoritativeCollaborationSequencer;
  deviceTrustRegistry?: DeviceTrustRegistryService;
  policy?: CollaborationServerPolicy;
  rateLimiter?: CollaborationRateLimiter;
  fanout?: CollaborationFanoutBus;
  healthController?: CollaborationHealthController;
  rehearsalExtension?: RehearsalGatewayExtension;
  semanticMergeExtension?: SemanticMergeGatewayExtension;
  encryptedSequencer?: BlindEncryptedCollaborationSequencer;
  verifyEncryptedDeviceSignature?(input: {
    envelope: EncryptedOperationEnvelope;
    canonicalPayload: Uint8Array;
    principal: AuthenticatedCollaborationPrincipal;
  }): Promise<boolean>;
}) {
  const policy = input.policy ?? DEFAULT_COLLABORATION_SERVER_POLICY;
  const limiter =
    input.rateLimiter ?? createCollaborationFixedWindowRateLimiter();
  const connections = new Map<string, RuntimeConnection>();
  const presence = new Map<string, CollaborationPresence>();

  const broadcastLocal = async (
    projectId: CollaborationProjectId,
    frame: CollaborationFrame,
    exceptPeerId?: string
  ) => {
    let sent = 0;
    for (const runtime of connections.values()) {
      if (
        runtime.connection.projectId === projectId &&
        runtime.peer.id !== exceptPeerId
      ) {
        if (
          frame.type === "rehearsal" &&
          input.rehearsalExtension &&
          !input.rehearsalExtension.shouldReceiveRehearsalFrames(
            runtime.rehearsal
          )
        ) {
          continue;
        }
        if (
          frame.type === "semanticMerge" &&
          input.semanticMergeExtension &&
          !input.semanticMergeExtension.shouldReceiveSemanticMergeFrames(
            runtime.semanticMerge
          )
        ) {
          continue;
        }
        if (await safeSend(runtime, frame)) {
          sent += 1;
        } else {
          const key = connectionKey(
            runtime.connection.projectId,
            runtime.connection.sessionId
          );
          connections.delete(key);
          presence.delete(key);
        }
      }
    }
    return sent;
  };

  const fanoutCoordinator = input.fanout
    ? createCollaborationFanoutDeliveryCoordinator({
        originNodeId: input.fanout.originNodeId,
        repository: input.repository,
        maxFrameBytes: policy.maxFrameBytes,
        deliverSerializedFrame: async (delivery) => {
          const parsed = parseCollaborationFrame(
            delivery.serializedFrame,
            policy.maxFrameBytes
          );
          if (!parsed.ok) return;
          await broadcastLocal(delivery.projectId, parsed.frame);
        },
      })
    : undefined;

  const unsubscribeFanout = input.fanout?.subscribe((event) => {
    void fanoutCoordinator?.handleRemoteEvent(event);
  });

  const publishFanout = (publishInput: {
    projectId: CollaborationProjectId;
    kind: "operation" | "presence";
    timestampUnixMs: number;
    serverSequence?: number;
    serializedFrame: string;
  }) => {
    if (!input.fanout) return;
    void input.fanout.publish(publishInput).catch(() => {
      input.healthController?.upsertCheck(
        "runtime.fanout.redis",
        "warn",
        "Collaboration fan-out publish failed"
      );
      input.healthController?.setState("degraded");
    });
  };

  return {
    async broadcastFrame(request: {
      projectId: CollaborationProjectId;
      frame: CollaborationFrame;
      exceptPeerId?: string;
      republish?: boolean;
      timestampUnixMs: number;
      serverSequence?: number;
    }): Promise<number> {
      const sent = await broadcastLocal(
        request.projectId,
        request.frame,
        request.exceptPeerId
      );
      if (request.republish === false || !input.fanout) {
        return sent;
      }
      if (request.frame.type === "operation") {
        const serverSequence =
          request.serverSequence ?? request.frame.serverSequence;
        if (
          typeof serverSequence === "number" &&
          Number.isSafeInteger(serverSequence)
        ) {
          fanoutCoordinator?.notifyLocalOperationDelivered(
            request.projectId,
            serverSequence
          );
          publishFanout({
            projectId: request.projectId,
            kind: "operation",
            timestampUnixMs: request.timestampUnixMs,
            serverSequence,
            serializedFrame: serializeCollaborationFrame(request.frame),
          });
        }
      } else if (request.frame.type === "presence") {
        publishFanout({
          projectId: request.projectId,
          kind: "presence",
          timestampUnixMs: request.timestampUnixMs,
          serializedFrame: serializeCollaborationFrame(request.frame),
        });
      }
      return sent;
    },

    async deliverRemoteFanout(
      event: CollaborationFanoutEvent
    ): Promise<void> {
      await fanoutCoordinator?.handleRemoteEvent(event);
    },

    fanoutHealth(): CollaborationFanoutHealth | undefined {
      return input.fanout?.health();
    },
    async open(request: {
      peer: CollaborationGatewayPeer;
      credential: CollaborationCredential;
      hello: CollaborationHelloFrame;
      nowUnixMs: number;
      auditEventId: CollaborationAuditEventId;
    }): Promise<
      CollaborationServerResult<OpenCollaborationGatewayConnectionResult>
    > {
      if (
        request.hello.protocolVersion !== COLLABORATION_PROTOCOL_VERSION ||
        !Number.isSafeInteger(request.hello.lastServerSequence) ||
        request.hello.lastServerSequence < 0
      ) {
        await request.peer.close(
          SERVER_CLOSE_PROTOCOL,
          "Invalid collaboration hello"
        );
        return {
          ok: false,
          error: {
            code: "OPERATION_INVALID",
            retryable: false,
            message: "Collaboration hello frame is invalid",
          },
        };
      }
      const authenticated = await input.authentication.verify({
        credential: request.credential,
        nowUnixMs: request.nowUnixMs,
      });
      if (!authenticated.ok) {
        await request.peer.close(
          SERVER_CLOSE_POLICY,
          sanitizeCollaborationCloseReason(authenticated.error.message)
        );
        return authenticated;
      }
      const access = await authorizeCollaborationProjectAccess({
        repository: input.repository,
        principal: authenticated.value,
        projectId: request.hello.projectId,
        capability: "read",
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) {
        await request.peer.close(
          SERVER_CLOSE_POLICY,
          sanitizeCollaborationCloseReason(access.error.message)
        );
        return access;
      }
      const key = connectionKey(
        request.hello.projectId,
        request.hello.sessionId
      );
      const previous = connections.get(key);
      const projectConnections = [...connections.values()].filter(
        (runtime) =>
          runtime.connection.projectId === request.hello.projectId &&
          runtime !== previous
      );
      const accountConnections = projectConnections.filter(
        (runtime) =>
          runtime.connection.principal.accountId ===
          authenticated.value.accountId
      );
      if (
        projectConnections.length >= policy.maxConnectionsPerProject ||
        accountConnections.length >= policy.maxConnectionsPerAccount
      ) {
        await request.peer.close(
          SERVER_CLOSE_CAPACITY,
          "Collaboration connection capacity reached"
        );
        return {
          ok: false,
          error: {
            code: "CAPACITY_EXCEEDED",
            retryable: true,
            message: "Collaboration connection capacity reached",
          },
        };
      }
      if (previous) {
        await previous.peer.close(4001, "Session replaced by reconnect");
        connections.delete(key);
      }
      const connection: CollaborationServerConnection =
        deepFreezeCanonical({
          projectId: request.hello.projectId,
          sessionId: request.hello.sessionId,
          principal: authenticated.value,
          connectedAtUnixMs: request.nowUnixMs,
          lastSeenAtUnixMs: request.nowUnixMs,
          lastAcknowledgedServerSequence:
            request.hello.lastServerSequence,
        });
      const rehearsalState =
        input.rehearsalExtension?.negotiateHello(request.hello) ?? {
          rehearsalEnabled: false,
          joined: false,
          nextServerSequence: 1,
        };
      const semanticMergeState =
        input.semanticMergeExtension?.negotiateHello(request.hello) ?? {
          semanticMergeEnabled: false,
        };
      const runtime = {
        connection,
        peer: request.peer,
        rehearsal: rehearsalState,
        semanticMerge: semanticMergeState,
      };
      connections.set(key, runtime);
      let replayedFrames = 0;

      const acceptedExtensions = [
        ...(input.rehearsalExtension?.buildWelcomeExtensions(rehearsalState) ??
          []),
        ...(input.semanticMergeExtension?.buildWelcomeExtensions(
          semanticMergeState
        ) ?? []),
      ];
      if (acceptedExtensions.length > 0) {
        const delivered = await safeSend(runtime, {
          type: "welcome",
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          acceptedExtensions,
        });
        if (!delivered) {
          connections.delete(key);
          return {
            ok: false,
            error: {
              code: "INTERNAL_ERROR",
              retryable: true,
              message: "Welcome frame delivery failed",
            },
          };
        }
        replayedFrames += 1;
      }

      const recovery = await buildCollaborationRecoveryPlan({
        repository: input.repository,
        principal: authenticated.value,
        projectId: request.hello.projectId,
        afterServerSequence: request.hello.lastServerSequence,
        nowUnixMs: request.nowUnixMs,
        policy,
      });
      if (!recovery.ok) {
        connections.delete(key);
        await request.peer.close(
          SERVER_CLOSE_PROTOCOL,
          sanitizeCollaborationCloseReason(recovery.error.message)
        );
        return recovery;
      }
      if (recovery.value.checkpoint) {
        const delivered = await safeSend(runtime, {
          type: "snapshot",
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          snapshot: recovery.value.checkpoint.checkpoint.snapshot,
          serverSequence: recovery.value.checkpoint.serverSequence,
          checkpointId: recovery.value.checkpoint.checkpoint.id,
        });
        if (!delivered) {
          connections.delete(key);
          return {
            ok: false,
            error: {
              code: "INTERNAL_ERROR",
              retryable: true,
              message: "Checkpoint replay delivery failed",
            },
          };
        }
        replayedFrames += 1;
      }
      for (const record of recovery.value.operations) {
        const delivered = await safeSend(runtime, {
          type: "operation",
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          operation: record.operation,
          serverSequence: record.serverSequence,
        });
        if (!delivered) {
          connections.delete(key);
          return {
            ok: false,
            error: {
              code: "INTERNAL_ERROR",
              retryable: true,
              message: "Operation replay delivery failed",
            },
          };
        }
        replayedFrames += 1;
      }
      const audit: DurableCollaborationAuditEvent =
        deepFreezeCanonical({
          id: request.auditEventId,
          projectId: request.hello.projectId,
          actorAccountId: authenticated.value.accountId,
          action: "session.connected",
          occurredAtUnixMs: request.nowUnixMs,
          targetId: String(request.hello.sessionId),
          metadata: {
            resumedAfter: request.hello.lastServerSequence,
            replayedFrames,
          },
        });
      await input.repository.appendAuditEvent(audit);
      return {
        ok: true,
        value: { connection, replayedFrames },
      };
    },

    async receive(request: {
      projectId: CollaborationProjectId;
      sessionId: CollaborationSessionId;
      serializedFrame: string;
      signedOperation?: SignedClientOperation;
      nowUnixMs: number;
      auditEventId: CollaborationAuditEventId;
    }): Promise<CollaborationServerResult<CollaborationFrame | undefined>> {
      const key = connectionKey(request.projectId, request.sessionId);
      const runtime = connections.get(key);
      if (!runtime) {
        return {
          ok: false,
          error: {
            code: "AUTH_REQUIRED",
            retryable: false,
            message: "Realtime collaboration session is not connected",
          },
        };
      }
      if (
        runtime.connection.principal.expiresAtUnixMs <= request.nowUnixMs
      ) {
        await runtime.peer.close(
          SERVER_CLOSE_POLICY,
          "Authentication session expired"
        );
        connections.delete(key);
        return {
          ok: false,
          error: {
            code: "AUTH_EXPIRED",
            retryable: false,
            message: "Authentication session has expired",
          },
        };
      }
      const parsed = parseCollaborationFrame(
        request.serializedFrame,
        policy.maxFrameBytes
      );
      if (!parsed.ok) {
        const error = serverErrorFrame(
          parsed.diagnostics[0]?.code ?? "FRAME_INVALID",
          parsed.diagnostics[0]?.message ?? "Collaboration frame is invalid",
          false
        );
        await safeSend(runtime, error);
        return {
          ok: false,
          error: {
            code: "OPERATION_INVALID",
            retryable: false,
            message: error.message,
          },
        };
      }
      const frame = parsed.frame;
      if ("projectId" in frame && frame.projectId !== request.projectId) {
        await runtime.peer.close(
          SERVER_CLOSE_PROTOCOL,
          "Collaboration project scope mismatch"
        );
        connections.delete(key);
        return {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            retryable: false,
            message: "Collaboration frame project scope mismatch",
          },
        };
      }

      if (frame.type === "rehearsal") {
        if (!input.rehearsalExtension) {
          return {
            ok: false,
            error: {
              code: "OPERATION_INVALID",
              retryable: false,
              message: "Rehearsal extension is not enabled on this gateway",
            },
          };
        }
        if (
          frame.projectId !== request.projectId ||
          frame.sessionId !== request.sessionId
        ) {
          await runtime.peer.close(
            SERVER_CLOSE_PROTOCOL,
            "Rehearsal wrapper scope mismatch"
          );
          connections.delete(key);
          return {
            ok: false,
            error: {
              code: "PERMISSION_DENIED",
              retryable: false,
              message: "Rehearsal wrapper scope mismatch",
            },
          };
        }
        const handled = await input.rehearsalExtension.handleReceive({
          wrapper: frame,
          projectId: request.projectId,
          sessionId: request.sessionId,
          principal: runtime.connection.principal,
          connectionState: runtime.rehearsal,
          nowUnixMs: request.nowUnixMs,
          auditEventId: request.auditEventId,
        });
        if (!handled.ok) {
          return handled;
        }
        runtime.rehearsal = handled.value.connectionState;
        for (const reply of handled.value.directReplies) {
          await safeSend(runtime, reply);
        }
        for (const confirmed of handled.value.confirmedBroadcasts) {
          await broadcastLocal(request.projectId, confirmed, runtime.peer.id);
        }
        return { ok: true, value: frame };
      }

      if (frame.type === "semanticMerge") {
        if (!input.semanticMergeExtension) {
          return {
            ok: false,
            error: {
              code: "OPERATION_INVALID",
              retryable: false,
              message: "Semantic merge extension is not enabled on this gateway",
            },
          };
        }
        if (
          frame.projectId !== request.projectId ||
          frame.sessionId !== request.sessionId
        ) {
          await runtime.peer.close(
            SERVER_CLOSE_PROTOCOL,
            "Semantic merge wrapper scope mismatch"
          );
          connections.delete(key);
          return {
            ok: false,
            error: {
              code: "PERMISSION_DENIED",
              retryable: false,
              message: "Semantic merge wrapper scope mismatch",
            },
          };
        }
        const handled = await input.semanticMergeExtension.handleReceive({
          wrapper: frame,
          projectId: request.projectId,
          sessionId: request.sessionId,
          principal: runtime.connection.principal,
          connectionState: runtime.semanticMerge,
          nowUnixMs: request.nowUnixMs,
          auditEventId: request.auditEventId,
        });
        if (!handled.ok) {
          await safeSend(
            runtime,
            serverErrorFrame(
              handled.error.code,
              handled.error.message,
              handled.error.retryable,
              handled.error.operationId
            )
          );
          return handled;
        }
        runtime.semanticMerge = handled.value.connectionState;
        for (const reply of handled.value.directReplies) {
          await safeSend(runtime, reply);
        }
        return { ok: true, value: frame };
      }

      if (frame.type === "operation") {
        const rate = limiter.consume({
          key: `${String(request.projectId)}:${String(
            runtime.connection.principal.accountId
          )}`,
          nowUnixMs: request.nowUnixMs,
          limit: policy.maxOperationsPerWindow,
          windowMs: policy.operationRateWindowMs,
        });
        if (!rate.allowed) {
          const error = serverErrorFrame(
            "RATE_LIMITED",
            `Operation rate limit exceeded; retry after ${String(
              rate.retryAfterMs
            )}ms`,
            true,
            String(frame.operation.id)
          );
          await safeSend(runtime, error);
          return {
            ok: false,
            error: {
              code: "RATE_LIMITED",
              retryable: true,
              operationId: String(frame.operation.id),
              message: error.message,
            },
          };
        }
        if (
          frame.serverSequence !== undefined ||
          frame.operation.projectId !== request.projectId ||
          frame.operation.sessionId !== request.sessionId
        ) {
          return {
            ok: false,
            error: {
              code: "OPERATION_INVALID",
              retryable: false,
              operationId: String(frame.operation.id),
              message: "Client operation frame has invalid server/session scope",
            },
          };
        }
        let verifiedOperation: VerifiedDeviceOperation | undefined;
        if (input.deviceTrustRegistry) {
          const trusted = await verifyDeviceTrustedOperation({
            registry: input.deviceTrustRegistry,
            principal: runtime.connection.principal,
            projectId: request.projectId,
            sessionId: request.sessionId,
            operation: frame.operation,
            signedOperation: request.signedOperation,
          });
          if (!trusted.ok) {
            await input.repository.appendAuditEvent(
              createDeviceTrustRejectionAudit({
                id: request.auditEventId,
                principal: runtime.connection.principal,
                projectId: request.projectId,
                operation: frame.operation,
                code: trusted.error.code,
                nowUnixMs: request.nowUnixMs,
              })
            );
            await safeSend(
              runtime,
              serverErrorFrame(
                trusted.error.code,
                trusted.error.message,
                trusted.error.retryable,
                trusted.error.operationId
              )
            );
            return trusted;
          }
          verifiedOperation = trusted.value;
        }
        const sequenced = verifiedOperation
          ? await input.sequencer.sequenceVerified({
              principal: runtime.connection.principal,
              operation: frame.operation,
              verifiedOperation,
              nowUnixMs: request.nowUnixMs,
              auditEventId: request.auditEventId,
            })
          : await input.sequencer.sequence({
              principal: runtime.connection.principal,
              operation: frame.operation,
              nowUnixMs: request.nowUnixMs,
              auditEventId: request.auditEventId,
            });
        if (!sequenced.ok) {
          if (
            sequenced.error.code === "MERGE_REVIEW_REQUIRED" &&
            runtime.semanticMerge.semanticMergeEnabled &&
            sequenced.error.mergeSessionId
          ) {
            const reviewFrame = createCollaborationSemanticMergeWrapperFrame({
              projectId: request.projectId,
              sessionId: request.sessionId,
              frame: {
                type: "reviewRequired",
                mergeSessionId: sequenced.error.mergeSessionId,
                incomingOperationId: String(frame.operation.id),
                classification: "manual",
              },
            });
            await safeSend(runtime, reviewFrame);
          }
          await safeSend(
            runtime,
            serverErrorFrame(
              sequenced.error.code,
              sequenced.error.message,
              sequenced.error.retryable,
              sequenced.error.operationId
            )
          );
          return sequenced;
        }
        const confirmed: CollaborationFrame = {
          type: "operation",
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          operation: sequenced.value.record.operation,
          serverSequence: sequenced.value.record.serverSequence,
        };
        await broadcastLocal(request.projectId, confirmed);
        fanoutCoordinator?.notifyLocalOperationDelivered(
          request.projectId,
          sequenced.value.record.serverSequence
        );
        publishFanout({
          projectId: request.projectId,
          kind: "operation",
          timestampUnixMs: request.nowUnixMs,
          serverSequence: sequenced.value.record.serverSequence,
          serializedFrame: serializeCollaborationFrame(confirmed),
        });
        const ack: CollaborationFrame = {
          type: "ack",
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          operationId: String(frame.operation.id),
          serverSequence: sequenced.value.record.serverSequence,
        };
        await safeSend(runtime, ack);
        return { ok: true, value: confirmed };
      }

      if (frame.type === "presence") {
        if (
          frame.presence.actorId !== runtime.connection.principal.actorId ||
          frame.presence.sessionId !== request.sessionId
        ) {
          return {
            ok: false,
            error: {
              code: "PERMISSION_DENIED",
              retryable: false,
              message: "Presence identity does not match authenticated session",
            },
          };
        }
        let normalized: CollaborationPresence;
        try {
          normalized = normalizeCollaborationPresence(frame.presence);
        } catch {
          return {
            ok: false,
            error: {
              code: "OPERATION_INVALID",
              retryable: false,
              message: "Presence frame is invalid",
            },
          };
        }
        presence.set(key, normalized);
        await broadcastLocal(
          request.projectId,
          { ...frame, presence: normalized },
          runtime.peer.id
        );
        publishFanout({
          projectId: request.projectId,
          kind: "presence",
          timestampUnixMs: request.nowUnixMs,
          serializedFrame: serializeCollaborationFrame({
            ...frame,
            presence: normalized,
          }),
        });
        return { ok: true, value: { ...frame, presence: normalized } };
      }

      if (frame.type === "hello") {
        return {
          ok: false,
          error: {
            code: "OPERATION_INVALID",
            retryable: false,
            message: "Hello frames are accepted only during connection open",
          },
        };
      }
      if (frame.type === "welcome") {
        return {
          ok: false,
          error: {
            code: "OPERATION_INVALID",
            retryable: false,
            message: "Welcome frames are server-originated only",
          },
        };
      }
      return {
        ok: false,
        error: {
          code: "OPERATION_INVALID",
          retryable: false,
          message: "Client is not allowed to send this frame type",
        },
      };
    },

    async receiveEncrypted(request: {
      projectId: CollaborationProjectId;
      sessionId: CollaborationSessionId;
      envelope: EncryptedOperationEnvelope;
      nowUnixMs: number;
    }): Promise<
      CollaborationServerResult<{
        envelope: EncryptedOperationEnvelope;
        serverSequence: number;
        duplicate: boolean;
      }>
    > {
      const runtime = connections.get(
        connectionKey(request.projectId, request.sessionId)
      );
      if (!runtime) {
        return {
          ok: false,
          error: {
            code: "AUTH_REQUIRED",
            retryable: false,
            message: "Realtime collaboration session is not connected",
          },
        };
      }
      if (
        runtime.connection.principal.expiresAtUnixMs <= request.nowUnixMs
      ) {
        return {
          ok: false,
          error: {
            code: "AUTH_EXPIRED",
            retryable: false,
            message: "Authentication session expired",
          },
        };
      }
      if (!input.encryptedSequencer || !input.verifyEncryptedDeviceSignature) {
        return {
          ok: false,
          error: {
            code: "OPERATION_INVALID",
            retryable: false,
            operationId: request.envelope.routing.operationId,
            message: "Encrypted collaboration mode is not enabled",
          },
        };
      }
      const validated = await validateBlindEncryptedEnvelope({
        envelope: request.envelope,
        principal: runtime.connection.principal,
        projectId: request.projectId,
        sessionId: request.sessionId,
        maxCiphertextBytes: policy.maxFrameBytes,
        verifyDeviceSignature: input.verifyEncryptedDeviceSignature,
      });
      if (!validated.ok) return validated;
      const sequenced = await input.encryptedSequencer.sequence({
        envelope: validated.value,
        nowUnixMs: request.nowUnixMs,
      });
      if (!sequenced.ok) return sequenced;
      const serialized = JSON.stringify({
        type: "encryptedOperation",
        serverSequence: sequenced.value.record.serverSequence,
        envelope: sequenced.value.record.envelope,
      });
      for (const target of connections.values()) {
        if (
          target.connection.projectId === request.projectId &&
          (sequenced.value.duplicate ||
            target.peer.id !== runtime.peer.id)
        ) {
          await target.peer.send(serialized);
        }
      }
      return {
        ok: true,
        value: {
          envelope: sequenced.value.record.envelope,
          serverSequence: sequenced.value.record.serverSequence,
          duplicate: sequenced.value.duplicate,
        },
      };
    },

    async close(request: {
      projectId: CollaborationProjectId;
      sessionId: CollaborationSessionId;
      nowUnixMs: number;
      auditEventId: CollaborationAuditEventId;
      reason?: string;
    }): Promise<boolean> {
      const key = connectionKey(request.projectId, request.sessionId);
      const runtime = connections.get(key);
      if (!runtime) return false;
      connections.delete(key);
      presence.delete(key);
      await runtime.peer.close(
        1000,
        sanitizeCollaborationCloseReason(request.reason ?? "Session closed")
      );
      await input.repository.appendAuditEvent(
        deepFreezeCanonical({
          id: request.auditEventId,
          projectId: request.projectId,
          actorAccountId: runtime.connection.principal.accountId,
          action: "session.disconnected",
          occurredAtUnixMs: request.nowUnixMs,
          targetId: String(request.sessionId),
          metadata: {},
        })
      );
      return true;
    },

    async sweepExpiredPresence(nowUnixMs: number): Promise<number> {
      let removed = 0;
      for (const [key, item] of presence) {
        if (item.expiresAtUnixMs <= nowUnixMs) {
          presence.delete(key);
          removed += 1;
        }
      }
      return removed;
    },

    connections(): readonly CollaborationServerConnection[] {
      return [...connections.values()].map((runtime) =>
        deepFreezeCanonical({ ...runtime.connection })
      );
    },

    presence(): readonly CollaborationPresence[] {
      return [...presence.values()].map((item) =>
        deepFreezeCanonical({ ...item })
      );
    },

    async closeFanout(): Promise<void> {
      unsubscribeFanout?.();
      if (input.fanout) {
        await input.fanout.close();
      }
    },
  };
}

export type CollaborationRealtimeGateway = ReturnType<
  typeof createCollaborationRealtimeGateway
>;
