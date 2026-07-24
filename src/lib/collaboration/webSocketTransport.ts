/**
 * Phase 9.7 — Browser WebSocket collaboration transport.
 *
 * Authentication is handled by the endpoint/factory (normally a secure
 * same-site cookie or short-lived handshake ticket). `authContext` is never
 * placed into protocol frames, diagnostics, or durable state.
 */

import {
  cloneCanonicalJson,
  deepFreezeCanonical,
} from "./canonicalJson";
import {
  parseCollaborationFrame,
  serializeCollaborationFrame,
} from "./protocol";
import { COLLABORATION_PROTOCOL_VERSION } from "./types";
import type {
  CollaborationConnectionStatus,
  CollaborationDiagnostic,
} from "./types";
import type {
  CollaborationTransportAdapter,
  CollaborationTransportConnectRequest,
  CollaborationTransportEvent,
} from "./transport";
import type { CollaborationFrame } from "./protocol";

export interface CollaborationWebSocketLike {
  readonly readyState: number;
  readonly bufferedAmount: number;
  binaryType: BinaryType;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: Event | MessageEvent | CloseEvent) => void
  ): void;
  removeEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: Event | MessageEvent | CloseEvent) => void
  ): void;
}

export type CollaborationWebSocketFactory = (input: {
  url: string;
  protocols?: readonly string[];
}) => CollaborationWebSocketLike;

export type CollaborationReconnectScheduler = Readonly<{
  set(delayMs: number, callback: () => void): unknown;
  clear(handle: unknown): void;
}>;

export type WebSocketCollaborationTransportOptions = Readonly<{
  endpoint(input: CollaborationTransportConnectRequest): string;
  protocols?: readonly string[];
  socketFactory?: CollaborationWebSocketFactory;
  reconnectScheduler?: CollaborationReconnectScheduler;
  random?: () => number;
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  maxFrameBytes?: number;
  maxBufferedBytes?: number;
}>;

const SOCKET_CONNECTING = 0;
const SOCKET_OPEN = 1;

function browserSocketFactory(input: {
  url: string;
  protocols?: readonly string[];
}): CollaborationWebSocketLike {
  if (typeof WebSocket === "undefined") {
    throw new Error("WebSocket is unavailable in this runtime");
  }
  return new WebSocket(input.url, [...(input.protocols ?? [])]);
}

function browserReconnectScheduler(): CollaborationReconnectScheduler {
  return {
    set: (delayMs, callback) => globalThis.setTimeout(callback, delayMs),
    clear: (handle) =>
      globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
}

function browserRandomUnit(): number {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("Web Crypto is unavailable in this runtime");
  }
  const value = new Uint32Array(1);
  globalThis.crypto.getRandomValues(value);
  return value[0]! / 0x1_0000_0000;
}

export function collaborationReconnectDelay(input: {
  attempt: number;
  baseDelayMs: number;
  maxDelayMs: number;
  randomUnit: number;
}): number {
  if (!Number.isSafeInteger(input.attempt) || input.attempt < 1) {
    throw new TypeError("Reconnect attempt must be positive");
  }
  const exponential = Math.min(
    input.maxDelayMs,
    input.baseDelayMs * 2 ** Math.min(20, input.attempt - 1)
  );
  const randomUnit = Math.max(0, Math.min(1, input.randomUnit));
  return Math.max(
    1,
    Math.min(
      input.maxDelayMs,
      Math.round(exponential * (0.75 + randomUnit * 0.5))
    )
  );
}

function validateEndpoint(endpoint: string): string {
  const parsed = new URL(endpoint);
  if (parsed.protocol !== "wss:" && parsed.protocol !== "ws:") {
    throw new TypeError("Collaboration endpoint must use ws: or wss:");
  }
  if (
    parsed.protocol === "ws:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)
  ) {
    throw new TypeError(
      "Insecure collaboration WebSocket is allowed only on localhost"
    );
  }
  return parsed.toString();
}

export function createWebSocketCollaborationTransport(
  options: WebSocketCollaborationTransportOptions
): CollaborationTransportAdapter {
  const socketFactory = options.socketFactory ?? browserSocketFactory;
  const scheduler =
    options.reconnectScheduler ?? browserReconnectScheduler();
  const random = options.random ?? browserRandomUnit;
  const maxReconnectAttempts = options.maxReconnectAttempts ?? 8;
  const reconnectBaseDelayMs = options.reconnectBaseDelayMs ?? 500;
  const reconnectMaxDelayMs = options.reconnectMaxDelayMs ?? 30_000;
  const maxFrameBytes = options.maxFrameBytes ?? 1024 * 1024;
  const maxBufferedBytes = options.maxBufferedBytes ?? 4 * 1024 * 1024;
  const listeners = new Set<
    (event: CollaborationTransportEvent) => void
  >();
  let status: CollaborationConnectionStatus = "offline";
  let socket: CollaborationWebSocketLike | undefined;
  let request: CollaborationTransportConnectRequest | undefined;
  let reconnectAttempts = 0;
  let reconnectHandle: unknown;
  let explicitlyClosed = false;

  const emit = (event: CollaborationTransportEvent) => {
    for (const listener of listeners) listener(event);
  };
  const setStatus = (next: CollaborationConnectionStatus) => {
    if (status === next) return;
    status = next;
    emit({ type: "status", status });
  };
  const diagnostic = (
    code: string,
    message: string,
    severity: CollaborationDiagnostic["severity"] = "error"
  ) => {
    emit({ type: "diagnostic", diagnostic: { code, message, severity } });
  };

  const attach = (
    target: CollaborationWebSocketLike,
    connectRequest: CollaborationTransportConnectRequest
  ) => {
    const onOpen = () => {
      if (target !== socket) return;
      reconnectAttempts = 0;
      setStatus("online");
      target.send(
        serializeCollaborationFrame({
          type: "hello",
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          projectId: connectRequest.projectId,
          sessionId: connectRequest.sessionId,
          lastServerSequence: connectRequest.lastServerSequence,
        })
      );
    };
    const onMessage = (rawEvent: Event | MessageEvent) => {
      if (target !== socket) return;
      const event = rawEvent as MessageEvent;
      if (typeof event.data !== "string") {
        diagnostic(
          "COLLAB_WS_BINARY_FRAME_REJECTED",
          "Binary collaboration frames are not supported"
        );
        return;
      }
      const parsed = parseCollaborationFrame(event.data, maxFrameBytes);
      if (!parsed.ok) {
        for (const item of parsed.diagnostics) {
          emit({ type: "diagnostic", diagnostic: item });
        }
        return;
      }
      const frame = parsed.frame;
      const confirmedServerSequence =
        frame.type === "ack" || frame.type === "snapshot"
          ? frame.serverSequence
          : frame.type === "operation"
            ? frame.serverSequence
            : undefined;
      if (
        request &&
        confirmedServerSequence !== undefined &&
        confirmedServerSequence > request.lastServerSequence
      ) {
        request = deepFreezeCanonical({
          ...request,
          lastServerSequence: confirmedServerSequence,
        });
      }
      emit({
        type: "frame",
        frame: deepFreezeCanonical(cloneCanonicalJson(frame)),
      });
    };
    const onError = () => {
      if (target !== socket) return;
      diagnostic(
        "COLLAB_WS_TRANSPORT_ERROR",
        "Realtime collaboration transport reported an error",
        "warning"
      );
    };
    const onClose = () => {
      if (target !== socket) return;
      socket = undefined;
      if (explicitlyClosed || !request) {
        setStatus("closed");
        return;
      }
      if (reconnectAttempts >= maxReconnectAttempts) {
        setStatus("offline");
        diagnostic(
          "COLLAB_WS_RECONNECT_EXHAUSTED",
          "Realtime collaboration reconnect attempts were exhausted"
        );
        return;
      }
      reconnectAttempts += 1;
      setStatus("reconnecting");
      const delayMs = collaborationReconnectDelay({
        attempt: reconnectAttempts,
        baseDelayMs: reconnectBaseDelayMs,
        maxDelayMs: reconnectMaxDelayMs,
        randomUnit: random(),
      });
      reconnectHandle = scheduler.set(delayMs, () => {
        reconnectHandle = undefined;
        if (request && !explicitlyClosed) {
          try {
            open(request);
          } catch (error) {
            diagnostic(
              "COLLAB_WS_RECONNECT_FAILED",
              error instanceof Error
                ? error.message
                : "Realtime collaboration reconnect failed"
            );
          }
        }
      });
    };
    target.addEventListener("open", onOpen);
    target.addEventListener("message", onMessage);
    target.addEventListener("error", onError);
    target.addEventListener("close", onClose);
  };

  const open = (connectRequest: CollaborationTransportConnectRequest) => {
    const endpoint = validateEndpoint(options.endpoint(connectRequest));
    const next = socketFactory({
      url: endpoint,
      protocols: options.protocols,
    });
    next.binaryType = "arraybuffer";
    socket = next;
    attach(next, connectRequest);
    if (next.readyState !== SOCKET_CONNECTING && next.readyState !== SOCKET_OPEN) {
      throw new Error("WebSocket factory returned a closed socket");
    }
  };

  return {
    getStatus: () => status,

    async connect(connectRequest) {
      if (status === "closed") {
        throw new Error("Closed collaboration transport cannot reconnect");
      }
      explicitlyClosed = false;
      request = deepFreezeCanonical({
        projectId: connectRequest.projectId,
        sessionId: connectRequest.sessionId,
        lastServerSequence: connectRequest.lastServerSequence,
      });
      setStatus(status === "reconnecting" ? "reconnecting" : "connecting");
      open(connectRequest);
    },

    async send(frame: CollaborationFrame) {
      if (!socket || socket.readyState !== SOCKET_OPEN || status !== "online") {
        throw new Error("Collaboration WebSocket is not online");
      }
      if (socket.bufferedAmount > maxBufferedBytes) {
        diagnostic(
          "COLLAB_WS_BACKPRESSURE",
          "Collaboration WebSocket buffered amount exceeds configured limit"
        );
        throw new Error("Collaboration WebSocket backpressure limit exceeded");
      }
      socket.send(serializeCollaborationFrame(frame));
    },

    async close() {
      explicitlyClosed = true;
      request = undefined;
      if (reconnectHandle !== undefined) {
        scheduler.clear(reconnectHandle);
        reconnectHandle = undefined;
      }
      const current = socket;
      socket = undefined;
      if (current) current.close(1000, "Collaboration session closed");
      setStatus("closed");
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
