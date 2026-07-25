/**
 * Phase 11.9 — Rehearsal failover, reconnect, and ephemeral recovery.
 */

import { deepFreezeCanonical, type CollaborationProjectId } from "@/lib/collaboration";
import type { CollaborationServerResult } from "../types";
import type { RehearsalConductorLease } from "./conductorLease";
import type { RehearsalLiveSessionRecord, RehearsalSessionStore } from "./sessionStore";

export type RehearsalEphemeralEpochRecord = Readonly<{
  sessionId: string;
  epochId: string;
  transportGeneration: number;
  schedulingGeneration: number;
  leaseGeneration: number;
  expiresAtUnixMs: number;
}>;

export interface RehearsalEphemeralStore {
  getEpoch(input: {
    projectId: CollaborationProjectId;
    sessionId: string;
  }): Promise<RehearsalEphemeralEpochRecord | undefined>;
  putEpoch(input: {
    projectId: CollaborationProjectId;
    record: RehearsalEphemeralEpochRecord;
  }): Promise<void>;
  deleteEpoch(input: {
    projectId: CollaborationProjectId;
    sessionId: string;
  }): Promise<boolean>;
}

export type RehearsalRecoveryPlan = Readonly<{
  recovered: boolean;
  discardStaleAnchor: boolean;
  freshEpochAnchor: Readonly<{
    epochId: string;
    transportGeneration: number;
    schedulingGeneration: number;
  }>;
  reconnectResumeToken: Readonly<{
    sessionId: string;
    transportGeneration: number;
    schedulingGeneration: number;
  }>;
}>;

export type RehearsalGatewayReconnectPlan = Readonly<{
  action: "freshJoin" | "resume";
  suppressStartReplay: boolean;
  transportGeneration: number;
  schedulingGeneration: number;
}>;

export type RehearsalSynchronizationReadiness = Readonly<{
  synchronizedReady: boolean;
  degradeToPause: boolean;
  reason: string;
}>;

export type RehearsalGatewayConnectionResumeState = Readonly<{
  rehearsalSessionId?: string;
  transportGeneration?: number;
  schedulingGeneration?: number;
  lastConfirmedControlSequence?: number;
  suppressStartReplay?: boolean;
}>;

function epochKey(projectId: CollaborationProjectId, sessionId: string): string {
  return `${String(projectId)}\u0000${sessionId}`;
}

export function createInMemoryRehearsalEphemeralStore(): RehearsalEphemeralStore & {
  list(): readonly RehearsalEphemeralEpochRecord[];
} {
  const records = new Map<string, RehearsalEphemeralEpochRecord>();
  return Object.freeze({
    async getEpoch(input: {
      projectId: CollaborationProjectId;
      sessionId: string;
    }) {
      return records.get(epochKey(input.projectId, input.sessionId));
    },
    async putEpoch(input: {
      projectId: CollaborationProjectId;
      record: RehearsalEphemeralEpochRecord;
    }) {
      records.set(
        epochKey(input.projectId, input.record.sessionId),
        deepFreezeCanonical({ ...input.record })
      );
    },
    async deleteEpoch(input: {
      projectId: CollaborationProjectId;
      sessionId: string;
    }) {
      return records.delete(epochKey(input.projectId, input.sessionId));
    },
    list() {
      return Object.freeze([...records.values()]);
    },
  });
}

export async function recoverRehearsalSessionEpoch(input: {
  projectId: CollaborationProjectId;
  sessionId: string;
  ephemeralStore: RehearsalEphemeralStore;
  lease?: RehearsalConductorLease;
  nowUnixMs: number;
}): Promise<CollaborationServerResult<RehearsalRecoveryPlan>> {
  const stored = await input.ephemeralStore.getEpoch({
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  if (!stored || stored.expiresAtUnixMs <= input.nowUnixMs) {
    return {
      ok: false,
      error: {
        code: "PROJECT_NOT_FOUND",
        retryable: false,
        message: "Rehearsal epoch could not be recovered",
      },
    };
  }
  if (
    input.lease &&
    input.lease.generation !== stored.leaseGeneration
  ) {
    return {
      ok: false,
      error: {
        code: "SEQUENCE_CONFLICT",
        retryable: false,
        message: "Recovered rehearsal epoch lease generation is stale",
      },
    };
  }
  const transportGeneration = stored.transportGeneration + 1;
  const schedulingGeneration = stored.schedulingGeneration + 1;
  return {
    ok: true,
    value: deepFreezeCanonical({
      recovered: true,
      discardStaleAnchor: true,
      freshEpochAnchor: {
        epochId: `${stored.epochId}-recovered-${String(transportGeneration)}`,
        transportGeneration,
        schedulingGeneration,
      },
      reconnectResumeToken: {
        sessionId: stored.sessionId,
        transportGeneration,
        schedulingGeneration,
      },
    }),
  };
}

export function planRehearsalGatewayReconnect(input: {
  resumeState: RehearsalGatewayConnectionResumeState;
  sessionId: string;
  transportGeneration: number;
  schedulingGeneration: number;
}): RehearsalGatewayReconnectPlan {
  const sameSession =
    input.resumeState.rehearsalSessionId === input.sessionId;
  const canResume =
    sameSession &&
    input.resumeState.transportGeneration === input.transportGeneration &&
    input.resumeState.schedulingGeneration === input.schedulingGeneration;
  if (canResume) {
    return deepFreezeCanonical({
      action: "resume",
      suppressStartReplay: true,
      transportGeneration: input.transportGeneration,
      schedulingGeneration: input.schedulingGeneration,
    });
  }
  return deepFreezeCanonical({
    action: "freshJoin",
    suppressStartReplay: false,
    transportGeneration: input.transportGeneration,
    schedulingGeneration: input.schedulingGeneration,
  });
}

export async function cleanupExpiredRehearsalSessions(input: {
  sessionStore: RehearsalSessionStore;
  ephemeralStore: RehearsalEphemeralStore;
  projectId: CollaborationProjectId;
  sessionId: string;
  nowUnixMs: number;
}): Promise<Readonly<{ removed: boolean; idempotent: boolean }>> {
  const record = await input.sessionStore.get({
    projectId: input.projectId,
    sessionId: input.sessionId,
    nowUnixMs: input.nowUnixMs,
  });
  if (record) {
    return deepFreezeCanonical({ removed: false, idempotent: true });
  }
  const deletedSession = await input.sessionStore.delete({
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const deletedEpoch = await input.ephemeralStore.deleteEpoch({
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const removed = deletedSession || deletedEpoch;
  const secondPass = await input.sessionStore.delete({
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  return deepFreezeCanonical({
    removed,
    idempotent: !removed || !secondPass,
  });
}

export function evaluateRehearsalSynchronizationReadiness(input: {
  fanoutAvailable: boolean;
  redisAvailable: boolean;
  policy?: "pause" | "degrade";
}): RehearsalSynchronizationReadiness {
  if (input.fanoutAvailable && input.redisAvailable) {
    return deepFreezeCanonical({
      synchronizedReady: true,
      degradeToPause: false,
      reason: "Fan-out and ephemeral store are available",
    });
  }
  const degradeToPause = (input.policy ?? "pause") === "pause";
  return deepFreezeCanonical({
    synchronizedReady: false,
    degradeToPause,
    reason: !input.redisAvailable
      ? "Ephemeral store unavailable"
      : "Fan-out unavailable",
  });
}

export async function persistRehearsalEpochSnapshot(input: {
  projectId: CollaborationProjectId;
  record: RehearsalLiveSessionRecord;
  leaseGeneration: number;
  ephemeralStore: RehearsalEphemeralStore;
}): Promise<void> {
  await input.ephemeralStore.putEpoch({
    projectId: input.projectId,
    record: deepFreezeCanonical({
      sessionId: String(input.record.session.sessionId),
      epochId: String(input.record.session.epochId),
      transportGeneration: input.record.session.transportGeneration,
      schedulingGeneration: input.record.session.transportGeneration,
      leaseGeneration: input.leaseGeneration,
      expiresAtUnixMs: input.record.expiresAtUnixMs,
    }),
  });
}
