/**
 * Phase 11.5 — Rehearsal gateway extension wiring.
 */

import {
  createCollaborationRehearsalWrapperFrame,
  type CollaborationProtocolExtension,
  type CollaborationRehearsalWrapperFrame,
  negotiateRehearsalProtocolExtension,
  REHEARSAL_PROTOCOL_EXTENSION_NAME,
  REHEARSAL_PROTOCOL_VERSION,
  rehearsalProtocolFrameIsConfirmedBroadcast,
  validateCollaborationRehearsalWrapperFrame,
  type RehearsalControlRequestFrame,
  type RehearsalProtocolInnerFrame,
} from "@/lib/collaboration/rehearsal/protocol";
import { asRehearsalSessionId } from "@/lib/collaboration/rehearsal";
import type {
  CollaborationHelloFrame,
  CollaborationProjectId,
  CollaborationSessionId,
} from "@/lib/collaboration";
import {
  asRehearsalTransportCommandId,
  type RehearsalSessionService,
  type RehearsalTransportControlCommand,
  type RehearsalTransportControlKind,
} from "./sessionService";
import type { CollaborationMonotonicClock } from "./transportEpoch";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  CollaborationServerResult,
} from "../types";

export type RehearsalGatewayConnectionState = Readonly<{
  rehearsalEnabled: boolean;
  rehearsalProtocolVersion?: typeof REHEARSAL_PROTOCOL_VERSION;
  rehearsalSessionId?: string;
  joined: boolean;
  nextServerSequence: number;
}>;

export type RehearsalGatewayReceiveResult = Readonly<{
  directReplies: readonly CollaborationRehearsalWrapperFrame[];
  confirmedBroadcasts: readonly CollaborationRehearsalWrapperFrame[];
  connectionState: RehearsalGatewayConnectionState;
}>;

export type RehearsalGatewayExtension = Readonly<{
  negotiateHello: (
    hello: CollaborationHelloFrame
  ) => RehearsalGatewayConnectionState;
  buildWelcomeExtensions: (
    state: RehearsalGatewayConnectionState
  ) => readonly CollaborationProtocolExtension[] | undefined;
  shouldReceiveRehearsalFrames: (
    state: RehearsalGatewayConnectionState
  ) => boolean;
  handleReceive: (input: {
    wrapper: CollaborationRehearsalWrapperFrame;
    projectId: CollaborationProjectId;
    sessionId: CollaborationSessionId;
    principal: AuthenticatedCollaborationPrincipal;
    connectionState: RehearsalGatewayConnectionState;
    nowUnixMs: number;
    auditEventId: CollaborationAuditEventId;
  }) => Promise<CollaborationServerResult<RehearsalGatewayReceiveResult>>;
}>;

function initialConnectionState(): RehearsalGatewayConnectionState {
  return Object.freeze({
    rehearsalEnabled: false,
    joined: false,
    nextServerSequence: 1,
  });
}

function nextSequence(
  state: RehearsalGatewayConnectionState
): Readonly<{ sequence: number; state: RehearsalGatewayConnectionState }> {
  const sequence = state.nextServerSequence;
  return {
    sequence,
    state: Object.freeze({
      ...state,
      nextServerSequence: sequence + 1,
    }),
  };
}

function wrapFrame(
  input: {
    projectId: CollaborationProjectId;
    sessionId: CollaborationSessionId;
  },
  frame: RehearsalProtocolInnerFrame
): CollaborationRehearsalWrapperFrame {
  return createCollaborationRehearsalWrapperFrame({
    projectId: input.projectId,
    sessionId: input.sessionId,
    frame,
  });
}

function syncError(
  rehearsalSessionId: string,
  code: string,
  message: string,
  retryable: boolean
): RehearsalProtocolInnerFrame {
  return {
    type: "synchronizationError",
    rehearsalSessionId: asRehearsalSessionId(rehearsalSessionId),
    code,
    message,
    retryable,
  };
}

function buildControlCommand(
  inner: RehearsalControlRequestFrame
): RehearsalTransportControlCommand {
  const base = {
    commandId: asRehearsalTransportCommandId(inner.commandId),
    controlSequence: inner.controlSequence,
    leaseGeneration: inner.leaseGeneration,
  };
  const kind = inner.kind as RehearsalTransportControlKind;
  switch (kind) {
    case "arm":
    case "pause":
    case "resume":
    case "stop":
    case "clearLoop":
    case "endSession":
      return { ...base, kind };
    case "start":
      return { ...base, kind: "start" };
    default:
      return { ...base, kind: "arm" };
  }
}

export function createRehearsalGatewayExtension(input: {
  sessionService: RehearsalSessionService;
  monotonicClock: CollaborationMonotonicClock;
}): RehearsalGatewayExtension {
  const extension: RehearsalGatewayExtension = {
    negotiateHello(hello) {
      const negotiated = negotiateRehearsalProtocolExtension(hello.extensions);
      if (!negotiated.ok) {
        return initialConnectionState();
      }
      return Object.freeze({
        rehearsalEnabled: true,
        rehearsalProtocolVersion: negotiated.version,
        joined: false,
        nextServerSequence: 1,
      });
    },

    buildWelcomeExtensions(state) {
      if (!state.rehearsalEnabled || !state.rehearsalProtocolVersion) {
        return undefined;
      }
      return Object.freeze([
        {
          name: REHEARSAL_PROTOCOL_EXTENSION_NAME,
          version: state.rehearsalProtocolVersion,
        },
      ]);
    },

    shouldReceiveRehearsalFrames(state) {
      return state.rehearsalEnabled;
    },

    async handleReceive(request) {
      if (!request.connectionState.rehearsalEnabled) {
        return {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            retryable: false,
            message: "Rehearsal extension is not enabled for this connection",
          },
        };
      }
      const validated = validateCollaborationRehearsalWrapperFrame(
        request.wrapper,
        {
          projectId: request.projectId,
          sessionId: request.sessionId,
        }
      );
      if (!validated.ok) {
        const code = validated.diagnostics[0]?.code ?? "REHEARSAL_FRAME_INVALID";
        const message =
          validated.diagnostics[0]?.message ?? "Rehearsal frame is invalid";
        const rehearsalSessionId = String(
          request.wrapper.frame.rehearsalSessionId ?? "unknown"
        );
        const { state } = nextSequence(request.connectionState);
        return {
          ok: true,
          value: {
            directReplies: [
              wrapFrame(request, {
                ...syncError(rehearsalSessionId, code, message, false),
              }),
            ],
            confirmedBroadcasts: [],
            connectionState: state,
          },
        };
      }

      const inner = validated.frame;
      let state = request.connectionState;
      const scope = {
        projectId: request.projectId,
        sessionId: request.sessionId,
      };

      if (inner.type === "clockPing") {
        const receivedAt = input.monotonicClock.nowMs();
        const repliedAt = receivedAt + 1;
        const { sequence, state: nextState } = nextSequence(state);
        return {
          ok: true,
          value: {
            directReplies: [
              wrapFrame(scope, {
                type: "clockPong",
                rehearsalSessionId: inner.rehearsalSessionId,
                clientOriginatedAtMs: inner.clientOriginatedAtMs,
                serverReceivedAtMs: receivedAt,
                serverRepliedAtMs: repliedAt,
                clientReceivedAtMs: inner.clientOriginatedAtMs + (repliedAt - receivedAt),
                serverSequence: sequence,
              }),
            ],
            confirmedBroadcasts: [],
            connectionState: Object.freeze({
              ...nextState,
              rehearsalSessionId: String(inner.rehearsalSessionId),
            }),
          },
        };
      }

      if (inner.type === "join") {
        state = Object.freeze({
          ...state,
          joined: true,
          rehearsalSessionId: String(inner.rehearsalSessionId),
        });
        return {
          ok: true,
          value: {
            directReplies: [],
            confirmedBroadcasts: [],
            connectionState: state,
          },
        };
      }

      if (inner.type === "leave") {
        return {
          ok: true,
          value: {
            directReplies: [],
            confirmedBroadcasts: [],
            connectionState: Object.freeze({
              ...state,
              joined: false,
            }),
          },
        };
      }

      if (inner.type === "readiness") {
        const readiness = await input.sessionService.reportReadiness({
          principal: request.principal,
          projectId: request.projectId,
          sessionId: String(inner.rehearsalSessionId),
          ready: inner.ready,
          nowUnixMs: request.nowUnixMs,
          deviceLatencyMs: inner.deviceLatencyMs,
        });
        if (!readiness.ok) {
          const { state: nextState } = nextSequence(state);
          return {
            ok: true,
            value: {
              directReplies: [
                wrapFrame(scope, {
                  ...syncError(
                    String(inner.rehearsalSessionId),
                    readiness.error.code,
                    readiness.error.message,
                    readiness.error.retryable
                  ),
                }),
              ],
              confirmedBroadcasts: [],
              connectionState: nextState,
            },
          };
        }
        return {
          ok: true,
          value: {
            directReplies: [],
            confirmedBroadcasts: [],
            connectionState: Object.freeze({
              ...state,
              rehearsalSessionId: String(inner.rehearsalSessionId),
            }),
          },
        };
      }

      if (inner.type === "controlRequest") {
        const applied = await input.sessionService.applyControlCommand({
          principal: request.principal,
          projectId: request.projectId,
          sessionId: String(inner.rehearsalSessionId),
          command: buildControlCommand(inner),
          nowUnixMs: request.nowUnixMs,
        });
        if (!applied.ok) {
          const { state: nextState } = nextSequence(state);
          return {
            ok: true,
            value: {
              directReplies: [
                wrapFrame(scope, {
                  ...syncError(
                    String(inner.rehearsalSessionId),
                    applied.error.code,
                    applied.error.message,
                    applied.error.retryable
                  ),
                }),
              ],
              confirmedBroadcasts: [],
              connectionState: nextState,
            },
          };
        }
        const { sequence: confirmedSequence, state: confirmedState } =
          nextSequence(state);
        const { sequence: transportSequence, state: transportState } =
          nextSequence(confirmedState);
        const { sequence: epochSequence, state: finalState } =
          nextSequence(transportState);
        const confirmedFrame = wrapFrame(scope, {
          type: "controlConfirmed",
          rehearsalSessionId: inner.rehearsalSessionId,
          commandId: inner.commandId,
          controlSequence: inner.controlSequence,
          leaseGeneration: inner.leaseGeneration,
          transportGeneration: applied.value.session.transportGeneration,
          serverSequence: confirmedSequence,
          ...(applied.value.duplicate ? { duplicate: true } : {}),
        });
        const transportFrame = wrapFrame(scope, {
          type: "transportState",
          rehearsalSessionId: inner.rehearsalSessionId,
          transportState: applied.value.session.transportState,
          transportGeneration: applied.value.session.transportGeneration,
          serverCommandSequence: applied.value.session.serverCommandSequence,
          serverSequence: transportSequence,
        });
        const epochFrame = wrapFrame(scope, {
          type: "epochAnchor",
          rehearsalSessionId: inner.rehearsalSessionId,
          epochId: String(applied.value.session.epochId),
          transportGeneration: applied.value.session.transportGeneration,
          schedulingGeneration: applied.value.session.transportGeneration,
          serverSequence: epochSequence,
        });
        const confirmedBroadcasts = [confirmedFrame, transportFrame, epochFrame];
        for (const frame of confirmedBroadcasts) {
          if (!rehearsalProtocolFrameIsConfirmedBroadcast(frame.frame)) {
            return {
              ok: false,
              error: {
                code: "INTERNAL_ERROR",
                retryable: false,
                message: "Rehearsal broadcast frame was not confirmed",
              },
            };
          }
        }
        return {
          ok: true,
          value: {
            directReplies: confirmedBroadcasts,
            confirmedBroadcasts,
            connectionState: Object.freeze({
              ...finalState,
              rehearsalSessionId: String(inner.rehearsalSessionId),
            }),
          },
        };
      }

      return {
        ok: false,
        error: {
          code: "OPERATION_INVALID",
          retryable: false,
          message: "Rehearsal frame type is not accepted from client",
        },
      };
    },
  };

  return Object.freeze(extension);
}

export function rehearsalGatewayFrameIsFanoutEligible(
  frame: CollaborationRehearsalWrapperFrame
): boolean {
  return rehearsalProtocolFrameIsConfirmedBroadcast(frame.frame);
}
