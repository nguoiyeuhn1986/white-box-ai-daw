/**
 * Phase 10.5 — Redis-backed collaboration fan-out adapter.
 *
 * Uses separate publisher and subscriber clients. Disconnect degrades health
 * without affecting durable collaboration commits.
 */

import { createClient, type RedisClientType } from "redis";
import type { CollaborationProjectId } from "@/lib/collaboration";
import type { CollaborationHealthController } from "./health";
import {
  COLLABORATION_FANOUT_REDIS_CHANNEL,
  assertFanoutSerializedFrame,
  createCollaborationFanoutEventId,
  parseCollaborationFanoutEvent,
  serializeCollaborationFanoutEvent,
  type CollaborationFanoutBus,
  type CollaborationFanoutEvent,
  type CollaborationFanoutHandler,
  type CollaborationFanoutHealth,
  type CollaborationFanoutPublishInput,
} from "./fanout";

export type RedisFanoutPublisherClient = Readonly<{
  publish(channel: string, message: string): Promise<number>;
  quit(): Promise<void>;
}>;

export type RedisFanoutSubscriberClient = Readonly<{
  subscribe(channel: string, listener: (message: string) => void): Promise<void>;
  unsubscribe(channel: string): Promise<void>;
  quit(): Promise<void>;
}>;

export function createRedisCollaborationFanoutBus(input: {
  originNodeId: string;
  publisher: RedisFanoutPublisherClient;
  subscriber: RedisFanoutSubscriberClient;
  channel?: string;
  maxFrameBytes: number;
  healthController?: CollaborationHealthController;
  onHealthChange?: (health: CollaborationFanoutHealth) => void;
}): CollaborationFanoutBus {
  const channel = input.channel ?? COLLABORATION_FANOUT_REDIS_CHANNEL;
  const handlers = new Set<CollaborationFanoutHandler>();
  let publishSequence = 0;
  let connected = true;
  let degraded = false;
  let closed = false;

  const health = (): CollaborationFanoutHealth =>
    Object.freeze({
      connected,
      degraded,
      message: degraded
        ? "Redis collaboration fan-out is disconnected"
        : "Redis collaboration fan-out is connected",
    });

  const notifyHealth = () => {
    const snapshot = health();
    input.onHealthChange?.(snapshot);
    if (input.healthController) {
      input.healthController.upsertCheck(
        "runtime.fanout.redis",
        snapshot.degraded ? "warn" : "pass",
        snapshot.message
      );
      const checks = input.healthController.getSnapshot().checks;
      const hasFail = checks.some((check) => check.status === "fail");
      if (hasFail || snapshot.degraded) {
        input.healthController.setState("degraded");
      } else {
        input.healthController.setState("ready");
      }
    }
  };

  const dispatch = async (message: string) => {
    let event: CollaborationFanoutEvent;
    try {
      event = parseCollaborationFanoutEvent(message);
    } catch {
      return;
    }
    if (event.originNodeId === input.originNodeId) {
      return;
    }
    for (const handler of handlers) {
      await handler(event);
    }
  };

  const subscriberReady = input.subscriber
    .subscribe(channel, (message) => {
      void dispatch(message);
    })
    .then(() => {
      connected = true;
      degraded = false;
      notifyHealth();
    })
    .catch(() => {
      connected = false;
      degraded = true;
      notifyHealth();
    });

  return Object.freeze({
    originNodeId: input.originNodeId,
    async publish(publishInput: CollaborationFanoutPublishInput) {
      if (closed) return;
      const kind = assertFanoutSerializedFrame(
        publishInput.serializedFrame,
        input.maxFrameBytes
      );
      const event = Object.freeze({
        eventId: createCollaborationFanoutEventId({
          originNodeId: input.originNodeId,
          projectId: publishInput.projectId,
          kind,
          timestampUnixMs: publishInput.timestampUnixMs,
          serverSequence: publishInput.serverSequence,
          sequence: ++publishSequence,
        }),
        originNodeId: input.originNodeId,
        projectId: publishInput.projectId,
        kind,
        timestampUnixMs: publishInput.timestampUnixMs,
        serverSequence: publishInput.serverSequence,
        serializedFrame: publishInput.serializedFrame,
      });
      try {
        await input.publisher.publish(
          channel,
          serializeCollaborationFanoutEvent(event)
        );
        connected = true;
        if (degraded) {
          degraded = false;
          notifyHealth();
        }
      } catch {
        connected = false;
        degraded = true;
        notifyHealth();
      }
    },
    subscribe(handler: CollaborationFanoutHandler) {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    async close() {
      if (closed) return;
      closed = true;
      handlers.clear();
      await subscriberReady.catch(() => undefined);
      await input.subscriber.unsubscribe(channel).catch(() => undefined);
      await Promise.allSettled([
        input.publisher.quit(),
        input.subscriber.quit(),
      ]);
      connected = false;
      degraded = true;
      notifyHealth();
    },
    health,
  });
}

export type RedisFanoutProjectChannel = typeof COLLABORATION_FANOUT_REDIS_CHANNEL;

export function collaborationFanoutRedisChannelForProject(
  projectId: CollaborationProjectId
): string {
  void projectId;
  return COLLABORATION_FANOUT_REDIS_CHANNEL;
}

export async function createRedisFanoutClients(input: {
  url: string;
}): Promise<{
  publisher: RedisFanoutPublisherClient;
  subscriber: RedisFanoutSubscriberClient;
  close(): Promise<void>;
}> {
  const publisher = createClient({ url: input.url });
  const subscriber = createClient({ url: input.url });
  await Promise.all([publisher.connect(), subscriber.connect()]);

  const wrapPublisher = (client: RedisClientType): RedisFanoutPublisherClient =>
    Object.freeze({
      publish: (channel, message) => client.publish(channel, message),
      quit: () => client.quit().then(() => undefined),
    });

  const wrapSubscriber = (client: RedisClientType): RedisFanoutSubscriberClient =>
    Object.freeze({
      subscribe: async (channel, listener) => {
        await client.subscribe(channel, listener);
      },
      unsubscribe: (channel) => client.unsubscribe(channel).then(() => undefined),
      quit: () => client.quit().then(() => undefined),
    });

  return {
    publisher: wrapPublisher(publisher),
    subscriber: wrapSubscriber(subscriber),
    async close() {
      await Promise.allSettled([publisher.quit(), subscriber.quit()]);
    },
  };
}
