/**
 * Phase 10.6 — Long-lived Node WebSocket collaboration runtime.
 *
 * This runtime is intended for a dedicated Node process. It must not be used
 * as a Next.js serverless Route Handler host for persistent WebSockets.
 */

import {
  parseCollaborationFrame,
  type CollaborationHelloFrame,
  type CollaborationProjectId,
  type CollaborationSessionId,
} from "@/lib/collaboration";
import type { CollaborationCredential } from "./auth";
import type { CollaborationGatewayPeer, CollaborationRealtimeGateway } from "./gateway";
import { createCollaborationRuntimeLifecycle } from "./runtimeLifecycle";
import { validateCollaborationRequestOrigin } from "./security";
import type { CollaborationAuditEventId } from "./types";

export const DEFAULT_COLLABORATION_HELLO_TIMEOUT_MS = 10_000 as const;
export const DEFAULT_NODE_WEBSOCKET_MAX_PEER_BUFFERED_BYTES = 4 * 1024 * 1024;

export const NODE_WEBSOCKET_CLOSE_POLICY = 4003 as const;
export const NODE_WEBSOCKET_CLOSE_PROTOCOL = 4400 as const;
export const NODE_WEBSOCKET_CLOSE_CAPACITY = 4008 as const;

export const NODE_WEBSOCKET_OPEN = 1 as const;
export const NODE_WEBSOCKET_CLOSED = 3 as const;

export type CollaborationNodeWebSocketMessage = Readonly<{
  data: string | ArrayBuffer | ArrayBufferView;
  isBinary: boolean;
}>;

export type CollaborationNodeWebSocket = Readonly<{
  readonly bufferedAmount: number;
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(
    event: "message",
    listener: (message: CollaborationNodeWebSocketMessage) => void
  ): void;
  on(event: "close", listener: () => void): void;
  on(event: "error", listener: (error: Error) => void): void;
}>;

export type CollaborationNodeWebSocketRequest = Readonly<{
  headers: Readonly<Record<string, string | string[] | undefined>>;
  url?: string;
}>;

export type CollaborationNodeWebSocketServer = Readonly<{
  on(
    event: "connection",
    listener: (
      socket: CollaborationNodeWebSocket,
      request: CollaborationNodeWebSocketRequest
    ) => void
  ): void;
  close(): Promise<void> | void;
}>;

export type CollaborationRuntimeTimer = Readonly<{
  schedule: (delayMs: number, callback: () => void) => () => void;
}>;

export function createCollaborationRuntimeTimer(): CollaborationRuntimeTimer {
  return Object.freeze({
    schedule(delayMs, callback) {
      const handle = setTimeout(callback, delayMs);
      return () => clearTimeout(handle);
    },
  });
}

function headerValue(
  headers: Readonly<Record<string, string | string[] | undefined>>,
  name: string
): string | undefined {
  const value = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

function parseCookieValue(
  cookieHeader: string | undefined,
  name: string
): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return undefined;
}

export function extractCollaborationCredentialFromRequest(
  request: CollaborationNodeWebSocketRequest
): CollaborationCredential | null {
  const authorization = headerValue(request.headers, "authorization");
  if (authorization?.startsWith("Bearer ")) {
    const token = authorization.slice("Bearer ".length).trim();
    if (token) {
      return Object.freeze({ scheme: "bearer", value: token });
    }
  }

  const cookieHeader = headerValue(request.headers, "cookie");
  const sessionCookie =
    parseCookieValue(cookieHeader, "collaboration_session") ??
    parseCookieValue(cookieHeader, "collab_session");
  if (sessionCookie) {
    return Object.freeze({ scheme: "session", value: sessionCookie });
  }

  if (request.url) {
    try {
      const ticket = new URL(request.url, "http://collaboration.local").searchParams.get(
        "ticket"
      );
      if (ticket) {
        return Object.freeze({ scheme: "session", value: ticket });
      }
    } catch {
      return null;
    }
  }

  return null;
}

function messageByteLength(message: CollaborationNodeWebSocketMessage): number {
  if (typeof message.data === "string") {
    return new TextEncoder().encode(message.data).length;
  }
  if (message.data instanceof ArrayBuffer) {
    return message.data.byteLength;
  }
  return message.data.byteLength;
}

function messageToString(message: CollaborationNodeWebSocketMessage): string {
  if (typeof message.data === "string") return message.data;
  if (message.data instanceof ArrayBuffer) {
    return new TextDecoder().decode(message.data);
  }
  return new TextDecoder().decode(
    message.data.buffer.slice(
      message.data.byteOffset,
      message.data.byteOffset + message.data.byteLength
    )
  );
}

function parseHelloFrame(
  serializedFrame: string,
  maxFrameBytes: number
): CollaborationHelloFrame | null {
  const parsed = parseCollaborationFrame(serializedFrame, maxFrameBytes);
  if (!parsed.ok || parsed.frame.type !== "hello") return null;
  return parsed.frame;
}

let connectionCounter = 0;

export function createCollaborationNodeWebSocketRuntime(input: {
  gateway: CollaborationRealtimeGateway;
  allowedOrigins: readonly string[];
  maxFrameBytes: number;
  helloTimeoutMs?: number;
  maxPeerBufferedBytes?: number;
  timer?: CollaborationRuntimeTimer;
  nowUnixMs?: () => number;
  createAuditEventId?: (label: string) => CollaborationAuditEventId;
  createServer?: () => CollaborationNodeWebSocketServer;
}) {
  const helloTimeoutMs =
    input.helloTimeoutMs ?? DEFAULT_COLLABORATION_HELLO_TIMEOUT_MS;
  const maxPeerBufferedBytes =
    input.maxPeerBufferedBytes ?? DEFAULT_NODE_WEBSOCKET_MAX_PEER_BUFFERED_BYTES;
  const timer = input.timer ?? createCollaborationRuntimeTimer();
  const nowUnixMs = input.nowUnixMs ?? (() => Date.now());
  const createAuditEventId =
    input.createAuditEventId ??
    ((label: string) => `runtime-audit-${label}` as CollaborationAuditEventId);

  let server: CollaborationNodeWebSocketServer | undefined;
  const activeConnections = new Set<string>();

  const createPeer = (
    socket: CollaborationNodeWebSocket,
    peerId: string
  ): CollaborationGatewayPeer =>
    Object.freeze({
      id: peerId,
      async send(serializedFrame: string) {
        if (socket.readyState !== NODE_WEBSOCKET_OPEN) return;
        if (socket.bufferedAmount > maxPeerBufferedBytes) {
          socket.close(
            NODE_WEBSOCKET_CLOSE_CAPACITY,
            "Collaboration peer is too slow"
          );
          return;
        }
        socket.send(serializedFrame);
      },
      async close(code: number, reason: string) {
        socket.close(code, reason);
      },
      bufferedBytes: () => socket.bufferedAmount,
    });

  const handleConnection = (
    socket: CollaborationNodeWebSocket,
    request: CollaborationNodeWebSocketRequest
  ) => {
    const connectionId = `collab-ws-${++connectionCounter}`;
    activeConnections.add(connectionId);

    let closed = false;
    let awaitingHello = true;
    let projectId: CollaborationProjectId | undefined;
    let sessionId: CollaborationSessionId | undefined;
    let inboundQueue: Promise<void> = Promise.resolve();
    let cancelHelloTimeout: (() => void) | undefined = timer.schedule(
      helloTimeoutMs,
      () => {
        void cleanup(
          NODE_WEBSOCKET_CLOSE_PROTOCOL,
          "Collaboration hello timeout"
        );
      }
    );

    const cleanup = async (code: number, reason: string) => {
      if (closed) return;
      closed = true;
      cancelHelloTimeout?.();
      cancelHelloTimeout = undefined;
      activeConnections.delete(connectionId);
      if (projectId && sessionId) {
        try {
          await input.gateway.close({
            projectId,
            sessionId,
            nowUnixMs: nowUnixMs(),
            auditEventId: createAuditEventId(`close-${connectionId}`),
            reason,
          });
        } catch {
          // Cleanup must remain best-effort.
        }
      }
      try {
        socket.close(code, reason);
      } catch {
        // Socket may already be closed.
      }
    };

    const enqueue = (task: () => Promise<void>) => {
      inboundQueue = inboundQueue
        .then(task)
        .catch(() =>
          cleanup(NODE_WEBSOCKET_CLOSE_PROTOCOL, "Collaboration frame failed")
        );
    };

    const origin = headerValue(request.headers, "origin");
    if (
      !validateCollaborationRequestOrigin({
        origin,
        allowedOrigins: input.allowedOrigins,
      })
    ) {
      void cleanup(NODE_WEBSOCKET_CLOSE_POLICY, "Collaboration origin rejected");
      return;
    }

    const credential = extractCollaborationCredentialFromRequest(request);
    if (!credential) {
      void cleanup(NODE_WEBSOCKET_CLOSE_POLICY, "Collaboration credential required");
      return;
    }

    socket.on("error", () => {
      void cleanup(1011, "Collaboration socket error");
    });

    socket.on("close", () => {
      void cleanup(1000, "Collaboration socket closed");
    });

    socket.on("message", (message) => {
      enqueue(async () => {
        if (closed) return;
        if (message.isBinary) {
          await cleanup(
            NODE_WEBSOCKET_CLOSE_PROTOCOL,
            "Binary collaboration frames are not supported"
          );
          return;
        }
        if (messageByteLength(message) > input.maxFrameBytes) {
          await cleanup(
            NODE_WEBSOCKET_CLOSE_PROTOCOL,
            "Collaboration frame exceeds configured size"
          );
          return;
        }

        const serializedFrame = messageToString(message);

        if (awaitingHello) {
          const hello = parseHelloFrame(serializedFrame, input.maxFrameBytes);
          if (!hello) {
            await cleanup(
              NODE_WEBSOCKET_CLOSE_PROTOCOL,
              "First collaboration frame must be hello"
            );
            return;
          }
          awaitingHello = false;
          cancelHelloTimeout?.();
          cancelHelloTimeout = undefined;
          projectId = hello.projectId;
          sessionId = hello.sessionId;
          const opened = await input.gateway.open({
            peer: createPeer(socket, connectionId),
            credential,
            hello,
            nowUnixMs: nowUnixMs(),
            auditEventId: createAuditEventId(`open-${connectionId}`),
          });
          if (!opened.ok) {
            await cleanup(
              NODE_WEBSOCKET_CLOSE_POLICY,
              opened.error.message.slice(0, 120)
            );
          }
          return;
        }

        if (!projectId || !sessionId) return;
        await input.gateway.receive({
          projectId,
          sessionId,
          serializedFrame,
          nowUnixMs: nowUnixMs(),
          auditEventId: createAuditEventId(`recv-${connectionId}`),
        });
      });
    });
  };

  const lifecycle = createCollaborationRuntimeLifecycle({
    onStart: async () => {
      if (input.createServer) {
        server = input.createServer();
        server.on("connection", (socket, request) => {
          handleConnection(socket, request);
        });
      }
    },
    onStop: async () => {
      activeConnections.clear();
      if (server) {
        await server.close();
        server = undefined;
      }
    },
  });

  return Object.freeze({
    lifecycle,
    handleConnection,
    activeConnectionCount: () => activeConnections.size,
  });
}

export function adaptWsWebSocket(socket: {
  readonly bufferedAmount: number;
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: "message", listener: (data: Buffer, isBinary: boolean) => void): void;
  on(event: "close", listener: () => void): void;
  on(event: "error", listener: (error: Error) => void): void;
}): CollaborationNodeWebSocket {
  const listeners = {
    message: new Set<(message: CollaborationNodeWebSocketMessage) => void>(),
    close: new Set<() => void>(),
    error: new Set<(error: Error) => void>(),
  };

  socket.on("message", (data, isBinary) => {
    const payload: CollaborationNodeWebSocketMessage = Object.freeze({
      data: isBinary ? data : data.toString("utf8"),
      isBinary,
    });
    for (const listener of listeners.message) {
      listener(payload);
    }
  });
  socket.on("close", () => {
    for (const listener of listeners.close) listener();
  });
  socket.on("error", (error) => {
    for (const listener of listeners.error) listener(error);
  });

  return Object.freeze({
    get bufferedAmount() {
      return socket.bufferedAmount;
    },
    get readyState() {
      return socket.readyState;
    },
    send(data: string) {
      socket.send(data);
    },
    close(code?: number, reason?: string) {
      socket.close(code, reason);
    },
    on(event, listener) {
      if (event === "message") {
        listeners.message.add(
          listener as (message: CollaborationNodeWebSocketMessage) => void
        );
        return;
      }
      if (event === "close") {
        listeners.close.add(listener as () => void);
        return;
      }
      listeners.error.add(listener as (error: Error) => void);
    },
  });
}

export function createCollaborationNodeWebSocketServerFromWs(input: {
  runtime: ReturnType<typeof createCollaborationNodeWebSocketRuntime>;
  WebSocketServer: new (options: { port: number; host?: string }) => {
    on(
      event: "connection",
      listener: (
        socket: Parameters<typeof adaptWsWebSocket>[0],
        request: { headers: Record<string, string | undefined>; url?: string }
      ) => void
    ): void;
    close(callback?: () => void): void;
  };
  listen: { port: number; host?: string };
}): CollaborationNodeWebSocketServer {
  const server = new input.WebSocketServer(input.listen);
  server.on("connection", (socket, request) => {
    input.runtime.handleConnection(adaptWsWebSocket(socket), {
      headers: request.headers,
      url: request.url,
    });
  });
  return Object.freeze({
    on(event, listener) {
      if (event !== "connection") return;
      server.on("connection", (socket, request) => {
        listener(adaptWsWebSocket(socket), {
          headers: request.headers,
          url: request.url,
        });
      });
    },
    close() {
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  });
}
