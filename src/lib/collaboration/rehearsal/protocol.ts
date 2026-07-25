/**
 * Phase 11.5 — Rehearsal protocol extension frames.
 *
 * Rehearsal traffic is carried inside a collaboration wrapper frame scoped by
 * project and session. The rehearsal extension has its own protocol version.
 */

import {
  cloneCanonicalJson,
  deepFreezeCanonical,
  stableJsonStringify,
  utf8ByteLength,
} from "../canonicalJson";
import type {
  CollaborationDiagnostic,
  CollaborationProjectId,
  CollaborationSessionId,
} from "../types";
import { COLLABORATION_PROTOCOL_VERSION } from "../types";
import { asRehearsalSessionId } from "./identity";
import type { RehearsalSessionId, RehearsalTransportState } from "./types";

export type CollaborationProtocolExtension = Readonly<{
  name: string;
  version: number;
}>;

export const REHEARSAL_PROTOCOL_EXTENSION_NAME = "rehearsal" as const;
export const REHEARSAL_PROTOCOL_VERSION = 1 as const;
export const DEFAULT_REHEARSAL_PROTOCOL_MAX_FRAME_BYTES = 64 * 1024;

export const REHEARSAL_PROTOCOL_FRAME_TYPES = [
  "clockPing",
  "clockPong",
  "join",
  "leave",
  "readiness",
  "controlRequest",
  "controlConfirmed",
  "epochAnchor",
  "transportState",
  "synchronizationError",
] as const;

export type RehearsalProtocolFrameType =
  (typeof REHEARSAL_PROTOCOL_FRAME_TYPES)[number];

const FORBIDDEN_REHEARSAL_FRAME_TOKENS = [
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
] as const;

export type RehearsalClockPingFrame = Readonly<{
  type: "clockPing";
  rehearsalSessionId: RehearsalSessionId;
  clientOriginatedAtMs: number;
}>;

export type RehearsalClockPongFrame = Readonly<{
  type: "clockPong";
  rehearsalSessionId: RehearsalSessionId;
  clientOriginatedAtMs: number;
  serverReceivedAtMs: number;
  serverRepliedAtMs: number;
  clientReceivedAtMs: number;
  serverSequence: number;
}>;

export type RehearsalJoinFrame = Readonly<{
  type: "join";
  rehearsalSessionId: RehearsalSessionId;
  participantId: string;
}>;

export type RehearsalLeaveFrame = Readonly<{
  type: "leave";
  rehearsalSessionId: RehearsalSessionId;
  participantId: string;
}>;

export type RehearsalReadinessFrame = Readonly<{
  type: "readiness";
  rehearsalSessionId: RehearsalSessionId;
  ready: boolean;
  deviceLatencyMs?: number;
}>;

export type RehearsalControlRequestFrame = Readonly<{
  type: "controlRequest";
  rehearsalSessionId: RehearsalSessionId;
  commandId: string;
  controlSequence: number;
  leaseGeneration: number;
  kind: string;
}>;

export type RehearsalControlConfirmedFrame = Readonly<{
  type: "controlConfirmed";
  rehearsalSessionId: RehearsalSessionId;
  commandId: string;
  controlSequence: number;
  leaseGeneration: number;
  transportGeneration: number;
  serverSequence: number;
  duplicate?: boolean;
}>;

export type RehearsalEpochAnchorFrame = Readonly<{
  type: "epochAnchor";
  rehearsalSessionId: RehearsalSessionId;
  epochId: string;
  transportGeneration: number;
  schedulingGeneration: number;
  serverSequence: number;
}>;

export type RehearsalTransportStateFrame = Readonly<{
  type: "transportState";
  rehearsalSessionId: RehearsalSessionId;
  transportState: RehearsalTransportState;
  transportGeneration: number;
  serverCommandSequence: number;
  serverSequence: number;
}>;

export type RehearsalSynchronizationErrorFrame = Readonly<{
  type: "synchronizationError";
  rehearsalSessionId: RehearsalSessionId;
  code: string;
  message: string;
  retryable: boolean;
}>;

export type RehearsalProtocolInnerFrame =
  | RehearsalClockPingFrame
  | RehearsalClockPongFrame
  | RehearsalJoinFrame
  | RehearsalLeaveFrame
  | RehearsalReadinessFrame
  | RehearsalControlRequestFrame
  | RehearsalControlConfirmedFrame
  | RehearsalEpochAnchorFrame
  | RehearsalTransportStateFrame
  | RehearsalSynchronizationErrorFrame;

export type CollaborationRehearsalWrapperFrame = Readonly<{
  type: "rehearsal";
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  rehearsalProtocolVersion: typeof REHEARSAL_PROTOCOL_VERSION;
  frame: RehearsalProtocolInnerFrame;
}>;

export type ParseRehearsalProtocolResult =
  | Readonly<{
      ok: true;
      frame: RehearsalProtocolInnerFrame;
      diagnostics: readonly [];
    }>
  | Readonly<{
      ok: false;
      diagnostics: readonly CollaborationDiagnostic[];
    }>;

function invalidRehearsal(
  code: string,
  message: string
): ParseRehearsalProtocolResult {
  return {
    ok: false,
    diagnostics: [{ code, severity: "error", message }],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function assertNonNegativeMs(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

function assertPositiveSequence(value: unknown): number | null {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    return null;
  }
  return value as number;
}

function assertRehearsalSessionId(value: unknown): RehearsalSessionId | null {
  if (typeof value !== "string" || value.length === 0) return null;
  try {
    return asRehearsalSessionId(value);
  } catch {
    return null;
  }
}

export function rehearsalProtocolFrameContainsCredentials(
  serialized: string
): boolean {
  const lower = serialized.toLowerCase();
  return FORBIDDEN_REHEARSAL_FRAME_TOKENS.some((token) =>
    lower.includes(token)
  );
}

export function negotiateRehearsalProtocolExtension(
  extensions?: readonly CollaborationProtocolExtension[]
): Readonly<{ ok: true; version: typeof REHEARSAL_PROTOCOL_VERSION }> | Readonly<{
  ok: false;
  code: string;
  message: string;
}> {
  if (!extensions || extensions.length === 0) {
    return {
      ok: false,
      code: "REHEARSAL_EXTENSION_NOT_REQUESTED",
      message: "Rehearsal extension was not requested",
    };
  }
  const rehearsal = extensions.find(
    (item) => item.name === REHEARSAL_PROTOCOL_EXTENSION_NAME
  );
  if (!rehearsal) {
    return {
      ok: false,
      code: "REHEARSAL_EXTENSION_NOT_REQUESTED",
      message: "Rehearsal extension was not requested",
    };
  }
  if (rehearsal.version !== REHEARSAL_PROTOCOL_VERSION) {
    return {
      ok: false,
      code: "REHEARSAL_PROTOCOL_VERSION_UNSUPPORTED",
      message: "Unsupported rehearsal protocol version",
    };
  }
  return { ok: true, version: REHEARSAL_PROTOCOL_VERSION };
}

export function rehearsalExtensionAdvertised(
  extensions?: readonly CollaborationProtocolExtension[]
): boolean {
  return negotiateRehearsalProtocolExtension(extensions).ok;
}

export function parseRehearsalProtocolInnerFrame(
  value: unknown,
  maxBytes = DEFAULT_REHEARSAL_PROTOCOL_MAX_FRAME_BYTES
): ParseRehearsalProtocolResult {
  const serialized = stableJsonStringify(value);
  if (utf8ByteLength(serialized) > maxBytes) {
    return invalidRehearsal(
      "REHEARSAL_FRAME_TOO_LARGE",
      "Rehearsal frame exceeds configured size"
    );
  }
  if (rehearsalProtocolFrameContainsCredentials(serialized)) {
    return invalidRehearsal(
      "REHEARSAL_FRAME_FORBIDDEN_CONTENT",
      "Rehearsal frame contains forbidden credential content"
    );
  }
  if (!isRecord(value)) {
    return invalidRehearsal(
      "REHEARSAL_FRAME_SHAPE_INVALID",
      "Rehearsal frame must be an object"
    );
  }
  if (
    typeof value.type !== "string" ||
    !REHEARSAL_PROTOCOL_FRAME_TYPES.includes(
      value.type as RehearsalProtocolFrameType
    )
  ) {
    return invalidRehearsal(
      "REHEARSAL_FRAME_TYPE_UNKNOWN",
      "Unknown rehearsal frame type"
    );
  }
  const rehearsalSessionId = assertRehearsalSessionId(value.rehearsalSessionId);
  if (!rehearsalSessionId) {
    return invalidRehearsal(
      "REHEARSAL_SESSION_INVALID",
      "Rehearsal session id is invalid"
    );
  }

  switch (value.type as RehearsalProtocolFrameType) {
    case "clockPing": {
      const clientOriginatedAtMs = assertNonNegativeMs(
        value.clientOriginatedAtMs
      );
      if (clientOriginatedAtMs === null) {
        return invalidRehearsal(
          "REHEARSAL_CLOCK_INVALID",
          "clockPing requires a valid clientOriginatedAtMs"
        );
      }
      return {
        ok: true,
        frame: deepFreezeCanonical({
          type: "clockPing",
          rehearsalSessionId,
          clientOriginatedAtMs,
        }),
        diagnostics: [],
      };
    }
    case "clockPong": {
      const clientOriginatedAtMs = assertNonNegativeMs(
        value.clientOriginatedAtMs
      );
      const serverReceivedAtMs = assertNonNegativeMs(
        value.serverReceivedAtMs
      );
      const serverRepliedAtMs = assertNonNegativeMs(
        value.serverRepliedAtMs
      );
      const clientReceivedAtMs = assertNonNegativeMs(
        value.clientReceivedAtMs
      );
      const serverSequence = assertPositiveSequence(value.serverSequence);
      if (
        clientOriginatedAtMs === null ||
        serverReceivedAtMs === null ||
        serverRepliedAtMs === null ||
        clientReceivedAtMs === null ||
        serverSequence === null
      ) {
        return invalidRehearsal(
          "REHEARSAL_CLOCK_INVALID",
          "clockPong requires valid timing and serverSequence"
        );
      }
      return {
        ok: true,
        frame: deepFreezeCanonical({
          type: "clockPong",
          rehearsalSessionId,
          clientOriginatedAtMs,
          serverReceivedAtMs,
          serverRepliedAtMs,
          clientReceivedAtMs,
          serverSequence,
        }),
        diagnostics: [],
      };
    }
    case "join":
    case "leave": {
      if (typeof value.participantId !== "string" || !value.participantId) {
        return invalidRehearsal(
          "REHEARSAL_PARTICIPANT_INVALID",
          `${value.type} requires participantId`
        );
      }
      return {
        ok: true,
        frame: deepFreezeCanonical({
          type: value.type as "join" | "leave",
          rehearsalSessionId,
          participantId: value.participantId,
        }),
        diagnostics: [],
      };
    }
    case "readiness": {
      if (typeof value.ready !== "boolean") {
        return invalidRehearsal(
          "REHEARSAL_READINESS_INVALID",
          "readiness requires ready boolean"
        );
      }
      const frame: RehearsalReadinessFrame = {
        type: "readiness",
        rehearsalSessionId,
        ready: value.ready,
      };
      if (value.deviceLatencyMs !== undefined) {
        const deviceLatencyMs = assertNonNegativeMs(
          value.deviceLatencyMs
        );
        if (deviceLatencyMs === null) {
          return invalidRehearsal(
            "REHEARSAL_READINESS_INVALID",
            "deviceLatencyMs must be non-negative"
          );
        }
        return {
          ok: true,
          frame: deepFreezeCanonical({ ...frame, deviceLatencyMs }),
          diagnostics: [],
        };
      }
      return { ok: true, frame: deepFreezeCanonical(frame), diagnostics: [] };
    }
    case "controlRequest": {
      const controlSequence = assertPositiveSequence(value.controlSequence);
      const leaseGeneration = assertPositiveSequence(value.leaseGeneration);
      if (
        typeof value.commandId !== "string" ||
        !value.commandId ||
        typeof value.kind !== "string" ||
        !value.kind ||
        controlSequence === null ||
        leaseGeneration === null
      ) {
        return invalidRehearsal(
          "REHEARSAL_CONTROL_INVALID",
          "controlRequest is invalid"
        );
      }
      return {
        ok: true,
        frame: deepFreezeCanonical({
          type: "controlRequest",
          rehearsalSessionId,
          commandId: value.commandId,
          controlSequence,
          leaseGeneration,
          kind: value.kind,
        }),
        diagnostics: [],
      };
    }
    case "controlConfirmed": {
      const controlSequence = assertPositiveSequence(value.controlSequence);
      const leaseGeneration = assertPositiveSequence(value.leaseGeneration);
      const transportGeneration = assertPositiveSequence(
        value.transportGeneration
      );
      const serverSequence = assertPositiveSequence(value.serverSequence);
      if (
        typeof value.commandId !== "string" ||
        !value.commandId ||
        controlSequence === null ||
        leaseGeneration === null ||
        transportGeneration === null ||
        serverSequence === null
      ) {
        return invalidRehearsal(
          "REHEARSAL_CONTROL_INVALID",
          "controlConfirmed is invalid"
        );
      }
      return {
        ok: true,
        frame: deepFreezeCanonical({
          type: "controlConfirmed",
          rehearsalSessionId,
          commandId: value.commandId,
          controlSequence,
          leaseGeneration,
          transportGeneration,
          serverSequence,
          ...(value.duplicate === true ? { duplicate: true } : {}),
        }),
        diagnostics: [],
      };
    }
    case "epochAnchor": {
      const transportGeneration = assertPositiveSequence(
        value.transportGeneration
      );
      const schedulingGeneration =
        typeof value.schedulingGeneration === "number" &&
        Number.isSafeInteger(value.schedulingGeneration) &&
        value.schedulingGeneration >= 0
          ? value.schedulingGeneration
          : null;
      const serverSequence = assertPositiveSequence(value.serverSequence);
      if (
        typeof value.epochId !== "string" ||
        !value.epochId ||
        transportGeneration === null ||
        schedulingGeneration === null ||
        serverSequence === null
      ) {
        return invalidRehearsal(
          "REHEARSAL_EPOCH_INVALID",
          "epochAnchor is invalid"
        );
      }
      return {
        ok: true,
        frame: deepFreezeCanonical({
          type: "epochAnchor",
          rehearsalSessionId,
          epochId: value.epochId,
          transportGeneration,
          schedulingGeneration,
          serverSequence,
        }),
        diagnostics: [],
      };
    }
    case "transportState": {
      const transportGeneration = assertPositiveSequence(
        value.transportGeneration
      );
      const serverCommandSequence = assertNonNegativeMs(
        value.serverCommandSequence
      );
      const serverSequence = assertPositiveSequence(value.serverSequence);
      if (
        typeof value.transportState !== "string" ||
        !value.transportState ||
        transportGeneration === null ||
        serverCommandSequence === null ||
        serverSequence === null
      ) {
        return invalidRehearsal(
          "REHEARSAL_TRANSPORT_INVALID",
          "transportState is invalid"
        );
      }
      return {
        ok: true,
        frame: deepFreezeCanonical({
          type: "transportState",
          rehearsalSessionId,
          transportState: value.transportState as RehearsalTransportState,
          transportGeneration,
          serverCommandSequence,
          serverSequence,
        }),
        diagnostics: [],
      };
    }
    case "synchronizationError": {
      if (
        typeof value.code !== "string" ||
        !value.code ||
        typeof value.message !== "string" ||
        typeof value.retryable !== "boolean"
      ) {
        return invalidRehearsal(
          "REHEARSAL_SYNC_ERROR_INVALID",
          "synchronizationError is invalid"
        );
      }
      return {
        ok: true,
        frame: deepFreezeCanonical({
          type: "synchronizationError",
          rehearsalSessionId,
          code: value.code,
          message: value.message.slice(0, 500),
          retryable: value.retryable,
        }),
        diagnostics: [],
      };
    }
    default:
      return invalidRehearsal(
        "REHEARSAL_FRAME_TYPE_UNKNOWN",
        "Unknown rehearsal frame type"
      );
  }
}

export function validateCollaborationRehearsalWrapperFrame(
  frame: CollaborationRehearsalWrapperFrame,
  input: {
    projectId: CollaborationProjectId;
    sessionId: CollaborationSessionId;
    maxBytes?: number;
  }
): ParseRehearsalProtocolResult {
  if (frame.projectId !== input.projectId) {
    return invalidRehearsal(
      "REHEARSAL_PROJECT_MISMATCH",
      "Rehearsal wrapper project scope mismatch"
    );
  }
  if (frame.sessionId !== input.sessionId) {
    return invalidRehearsal(
      "REHEARSAL_SESSION_MISMATCH",
      "Rehearsal wrapper session scope mismatch"
    );
  }
  if (frame.rehearsalProtocolVersion !== REHEARSAL_PROTOCOL_VERSION) {
    return invalidRehearsal(
      "REHEARSAL_PROTOCOL_VERSION_UNSUPPORTED",
      "Unsupported rehearsal protocol version"
    );
  }
  return parseRehearsalProtocolInnerFrame(
    frame.frame,
    input.maxBytes ?? DEFAULT_REHEARSAL_PROTOCOL_MAX_FRAME_BYTES
  );
}

export function createCollaborationRehearsalWrapperFrame(input: {
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  frame: RehearsalProtocolInnerFrame;
}): CollaborationRehearsalWrapperFrame {
  return deepFreezeCanonical({
    type: "rehearsal",
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: input.projectId,
    sessionId: input.sessionId,
    rehearsalProtocolVersion: REHEARSAL_PROTOCOL_VERSION,
    frame: input.frame,
  });
}

export function serializeCollaborationRehearsalWrapperFrame(
  frame: CollaborationRehearsalWrapperFrame
): string {
  return stableJsonStringify(frame);
}

export function parseCollaborationRehearsalWrapperFrame(
  serialized: string,
  maxBytes = DEFAULT_REHEARSAL_PROTOCOL_MAX_FRAME_BYTES
): Readonly<
  | { ok: true; frame: CollaborationRehearsalWrapperFrame }
  | { ok: false; diagnostics: readonly CollaborationDiagnostic[] }
> {
  if (utf8ByteLength(serialized) > maxBytes) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "REHEARSAL_FRAME_TOO_LARGE",
          severity: "error",
          message: "Rehearsal wrapper exceeds configured size",
        },
      ],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return {
      ok: false,
      diagnostics: [
        {
          code: "REHEARSAL_FRAME_JSON_INVALID",
          severity: "error",
          message: "Rehearsal wrapper is not valid JSON",
        },
      ],
    };
  }
  if (!isRecord(parsed)) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "REHEARSAL_FRAME_SHAPE_INVALID",
          severity: "error",
          message: "Rehearsal wrapper must be an object",
        },
      ],
    };
  }
  if (parsed.type !== "rehearsal") {
    return {
      ok: false,
      diagnostics: [
        {
          code: "REHEARSAL_FRAME_TYPE_UNKNOWN",
          severity: "error",
          message: "Expected rehearsal wrapper frame",
        },
      ],
    };
  }
  const wrapper = cloneCanonicalJson(parsed) as CollaborationRehearsalWrapperFrame;
  const inner = parseRehearsalProtocolInnerFrame(
    wrapper.frame,
    maxBytes
  );
  if (!inner.ok) return inner;
  return {
    ok: true,
    frame: deepFreezeCanonical({
      ...wrapper,
      frame: inner.frame,
    }),
  };
}

export function rehearsalProtocolFrameIsConfirmedBroadcast(
  frame: RehearsalProtocolInnerFrame
): boolean {
  return (
    frame.type === "controlConfirmed" ||
    frame.type === "transportState" ||
    frame.type === "epochAnchor" ||
    frame.type === "clockPong"
  );
}

export function rehearsalProtocolFrameIsClientRequest(
  frame: RehearsalProtocolInnerFrame
): boolean {
  return (
    frame.type === "clockPing" ||
    frame.type === "join" ||
    frame.type === "leave" ||
    frame.type === "readiness" ||
    frame.type === "controlRequest"
  );
}
