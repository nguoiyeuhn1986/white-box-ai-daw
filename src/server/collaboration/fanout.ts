/**
 * Phase 10.5 — Provider-neutral multi-instance collaboration fan-out.
 *
 * Fan-out carries serialized operation and presence frames only. Credentials,
 * signing keys, and raw score snapshots must never be published.
 */

import {
  COLLABORATION_PROTOCOL_VERSION,
  parseCollaborationFrame,
  serializeCollaborationFrame,
  type CollaborationFrame,
  type CollaborationProjectId,
} from "@/lib/collaboration";
import type { CollaborationDurableRepository } from "./repository";

export type CollaborationFanoutEventKind = "operation" | "presence";

export type CollaborationFanoutEvent = Readonly<{
  eventId: string;
  originNodeId: string;
  projectId: CollaborationProjectId;
  kind: CollaborationFanoutEventKind;
  timestampUnixMs: number;
  serverSequence?: number;
  serializedFrame: string;
}>;

export type CollaborationFanoutHealth = Readonly<{
  connected: boolean;
  degraded: boolean;
  message: string;
}>;

export type CollaborationFanoutPublishInput = Readonly<{
  projectId: CollaborationProjectId;
  kind: CollaborationFanoutEventKind;
  timestampUnixMs: number;
  serverSequence?: number;
  serializedFrame: string;
}>;

export type CollaborationFanoutHandler = (
  event: CollaborationFanoutEvent
) => void | Promise<void>;

export interface CollaborationFanoutBus {
  readonly originNodeId: string;
  publish(input: CollaborationFanoutPublishInput): Promise<void>;
  subscribe(handler: CollaborationFanoutHandler): () => void;
  close(): Promise<void>;
  health(): CollaborationFanoutHealth;
}

export const DEFAULT_FANOUT_EVENT_ID_CACHE_SIZE = 4_096 as const;

const FORBIDDEN_FANOUT_TOKENS = [
  "password",
  "secret",
  "privatekey",
  "private_key",
  "access_token",
  "refresh_token",
  "authorization",
  "bearer ",
  '"type":"snapshot"',
  '"type":"ack"',
  '"type":"hello"',
  '"type":"error"',
] as const;

export function assertFanoutSerializedFrame(
  serializedFrame: string,
  maxFrameBytes: number
): CollaborationFanoutEventKind {
  const lower = serializedFrame.toLowerCase();
  for (const token of FORBIDDEN_FANOUT_TOKENS) {
    if (lower.includes(token)) {
      throw new Error(`Fan-out frame contains forbidden content: ${token}`);
    }
  }
  const parsed = parseCollaborationFrame(serializedFrame, maxFrameBytes);
  if (!parsed.ok) {
    throw new Error("Fan-out frame failed collaboration protocol validation");
  }
  if (parsed.frame.type === "operation") {
    if (!Number.isSafeInteger(parsed.frame.serverSequence)) {
      throw new Error("Fan-out operation frames require a server sequence");
    }
    return "operation";
  }
  if (parsed.frame.type === "presence") {
    return "presence";
  }
  throw new Error(`Fan-out frame type is not allowed: ${parsed.frame.type}`);
}

export function createBoundedFanoutEventIdCache(maxSize: number) {
  if (!Number.isSafeInteger(maxSize) || maxSize < 1) {
    throw new TypeError("Fan-out event id cache size must be positive");
  }
  const entries: string[] = [];
  const seen = new Set<string>();

  return Object.freeze({
    has(eventId: string) {
      return seen.has(eventId);
    },
    remember(eventId: string) {
      if (seen.has(eventId)) return false;
      seen.add(eventId);
      entries.push(eventId);
      while (entries.length > maxSize) {
        const oldest = entries.shift();
        if (oldest) seen.delete(oldest);
      }
      return true;
    },
    size() {
      return seen.size;
    },
  });
}

export function createCollaborationFanoutEventId(input: {
  originNodeId: string;
  projectId: CollaborationProjectId;
  kind: CollaborationFanoutEventKind;
  timestampUnixMs: number;
  serverSequence?: number;
  sequence: number;
}): string {
  const sequencePart = String(input.sequence);
  const serverPart =
    input.serverSequence === undefined ? "na" : String(input.serverSequence);
  return [
    "collab-fanout",
    input.originNodeId,
    String(input.projectId),
    input.kind,
    serverPart,
    String(input.timestampUnixMs),
    sequencePart,
  ].join(":");
}

export type CollaborationFanoutDeliveryCoordinator = Readonly<{
  handleRemoteEvent: (event: CollaborationFanoutEvent) => Promise<void>;
  notifyLocalOperationDelivered: (
    projectId: CollaborationProjectId,
    serverSequence: number
  ) => void;
}>;

export function createCollaborationFanoutDeliveryCoordinator(input: {
  originNodeId: string;
  repository: CollaborationDurableRepository;
  dedupeCacheSize?: number;
  maxFrameBytes: number;
  deliverSerializedFrame: (input: {
    projectId: CollaborationProjectId;
    serializedFrame: string;
  }) => Promise<void>;
}): CollaborationFanoutDeliveryCoordinator {
  const dedupe = createBoundedFanoutEventIdCache(
    input.dedupeCacheSize ?? DEFAULT_FANOUT_EVENT_ID_CACHE_SIZE
  );
  const nextOperationSequence = new Map<string, number>();

  const deliverOperationFromRepository = async (
    projectId: CollaborationProjectId,
    serverSequence: number
  ) => {
    const record = (
      await input.repository.listOperationsAfter(
        projectId,
        serverSequence - 1,
        1
      )
    ).find((candidate) => candidate.serverSequence === serverSequence);
    if (!record) return false;
    const frame: CollaborationFrame = {
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: record.operation,
      serverSequence: record.serverSequence,
    };
    await input.deliverSerializedFrame({
      projectId,
      serializedFrame: serializeCollaborationFrame(frame),
    });
    return true;
  };

  const recoverOperationGap = async (
    projectId: CollaborationProjectId,
    expectedSequence: number,
    targetSequence: number
  ) => {
    let cursor = expectedSequence;
    while (cursor < targetSequence) {
      const delivered = await deliverOperationFromRepository(projectId, cursor);
      if (!delivered) break;
      cursor += 1;
    }
    return cursor;
  };

  return Object.freeze({
    notifyLocalOperationDelivered(projectId, serverSequence) {
      const key = String(projectId);
      const current = nextOperationSequence.get(key) ?? 1;
      if (serverSequence >= current) {
        nextOperationSequence.set(key, serverSequence + 1);
      }
    },

    async handleRemoteEvent(event: CollaborationFanoutEvent) {
      if (event.originNodeId === input.originNodeId) {
        return;
      }
      if (!dedupe.remember(event.eventId)) {
        return;
      }
      assertFanoutSerializedFrame(event.serializedFrame, input.maxFrameBytes);

      if (event.kind === "presence") {
        await input.deliverSerializedFrame({
          projectId: event.projectId,
          serializedFrame: event.serializedFrame,
        });
        return;
      }

      if (
        !Number.isSafeInteger(event.serverSequence) ||
        (event.serverSequence ?? 0) < 1
      ) {
        return;
      }

      const key = String(event.projectId);
      let expected = nextOperationSequence.get(key) ?? 1;
      const target = event.serverSequence!;

      if (target < expected) {
        return;
      }

      if (target > expected) {
        expected = await recoverOperationGap(event.projectId, expected, target);
      }

      if (target > expected) {
        return;
      }

      await input.deliverSerializedFrame({
        projectId: event.projectId,
        serializedFrame: event.serializedFrame,
      });
      nextOperationSequence.set(key, target + 1);
    },
  });
}

export type InMemoryCollaborationFanoutRegistry = Readonly<{
  createBus: (originNodeId: string) => CollaborationFanoutBus;
  publishedEvents: () => readonly CollaborationFanoutEvent[];
}>;

export function createInMemoryCollaborationFanoutRegistry(): InMemoryCollaborationFanoutRegistry {
  const handlers = new Map<string, Set<CollaborationFanoutHandler>>();
  const published: CollaborationFanoutEvent[] = [];
  let publishSequence = 0;

  const createBus = (originNodeId: string): CollaborationFanoutBus => {
    const localHandlers = new Set<CollaborationFanoutHandler>();
    handlers.set(originNodeId, localHandlers);

    return Object.freeze({
      originNodeId,
      async publish(publishInput: CollaborationFanoutPublishInput) {
        const kind = assertFanoutSerializedFrame(
          publishInput.serializedFrame,
          Number.MAX_SAFE_INTEGER
        );
        const event = Object.freeze({
          eventId: createCollaborationFanoutEventId({
            originNodeId,
            projectId: publishInput.projectId,
            kind,
            timestampUnixMs: publishInput.timestampUnixMs,
            serverSequence: publishInput.serverSequence,
            sequence: ++publishSequence,
          }),
          originNodeId,
          projectId: publishInput.projectId,
          kind,
          timestampUnixMs: publishInput.timestampUnixMs,
          serverSequence: publishInput.serverSequence,
          serializedFrame: publishInput.serializedFrame,
        });
        published.push(event);
        for (const [nodeId, nodeHandlers] of handlers) {
          if (nodeId === originNodeId) continue;
          for (const handler of nodeHandlers) {
            await handler(event);
          }
        }
      },
      subscribe(handler: CollaborationFanoutHandler) {
        localHandlers.add(handler);
        return () => {
          localHandlers.delete(handler);
        };
      },
      async close() {
        handlers.delete(originNodeId);
        localHandlers.clear();
      },
      health() {
        return Object.freeze({
          connected: true,
          degraded: false,
          message: "In-memory collaboration fan-out bus is connected",
        });
      },
    });
  };

  return Object.freeze({
    createBus,
    publishedEvents() {
      return Object.freeze([...published]);
    },
  });
}

export function createInMemoryCollaborationFanoutBus(input: {
  originNodeId: string;
  registry?: InMemoryCollaborationFanoutRegistry;
}): CollaborationFanoutBus {
  const registry =
    input.registry ?? createInMemoryCollaborationFanoutRegistry();
  return registry.createBus(input.originNodeId);
}

export const COLLABORATION_FANOUT_REDIS_CHANNEL =
  "collaboration:fanout:v1" as const;

export function serializeCollaborationFanoutEvent(
  event: CollaborationFanoutEvent
): string {
  return JSON.stringify(event);
}

export function parseCollaborationFanoutEvent(
  serialized: string
): CollaborationFanoutEvent {
  const parsed: unknown = JSON.parse(serialized);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TypeError("Fan-out event must be a JSON object");
  }
  const value = parsed as Record<string, unknown>;
  const kind = value.kind;
  if (kind !== "operation" && kind !== "presence") {
    throw new TypeError("Fan-out event kind is invalid");
  }
  if (
    typeof value.eventId !== "string" ||
    typeof value.originNodeId !== "string" ||
    typeof value.projectId !== "string" ||
    typeof value.timestampUnixMs !== "number" ||
    typeof value.serializedFrame !== "string"
  ) {
    throw new TypeError("Fan-out event fields are incomplete");
  }
  if (
    value.serverSequence !== undefined &&
    !Number.isSafeInteger(value.serverSequence)
  ) {
    throw new TypeError("Fan-out server sequence must be a safe integer");
  }
  return Object.freeze({
    eventId: value.eventId,
    originNodeId: value.originNodeId,
    projectId: value.projectId as CollaborationProjectId,
    kind,
    timestampUnixMs: value.timestampUnixMs,
    ...(value.serverSequence === undefined
      ? {}
      : { serverSequence: value.serverSequence as number }),
    serializedFrame: value.serializedFrame,
  });
}
