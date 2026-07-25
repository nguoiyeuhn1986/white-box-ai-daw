/**
 * Phase 11.4 — Rehearsal conductor lease with generation and heartbeat.
 *
 * One active conductor lease per project. Renewal is compare-and-swap on
 * generation. Expired leases may be taken over safely.
 */

import type {
  CollaborationActorId,
  CollaborationProjectId,
} from "@/lib/collaboration";
import {
  asRehearsalParticipantId,
  type RehearsalParticipantId,
  type RehearsalSessionId,
} from "@/lib/collaboration/rehearsal";
import type { CollaborationServerResult } from "../types";

export const DEFAULT_REHEARSAL_CONDUCTOR_LEASE_TTL_MS = 30_000 as const;

export type RehearsalConductorLease = Readonly<{
  projectId: CollaborationProjectId;
  sessionId: RehearsalSessionId;
  conductorParticipantId: RehearsalParticipantId;
  conductorActorId: CollaborationActorId;
  generation: number;
  acquiredAtUnixMs: number;
  expiresAtUnixMs: number;
  lastHeartbeatUnixMs: number;
}>;

export type RehearsalConductorLeasePolicy = Readonly<{
  allowEditorRequest: boolean;
  ttlMs: number;
}>;

export const DEFAULT_REHEARSAL_CONDUCTOR_LEASE_POLICY: RehearsalConductorLeasePolicy =
  Object.freeze({
    allowEditorRequest: true,
    ttlMs: DEFAULT_REHEARSAL_CONDUCTOR_LEASE_TTL_MS,
  });

export interface RehearsalConductorLeaseStore {
  get(
    projectId: CollaborationProjectId
  ): Promise<RehearsalConductorLease | undefined>;
  grant(input: {
    projectId: CollaborationProjectId;
    sessionId: RehearsalSessionId;
    conductorActorId: CollaborationActorId;
    nowUnixMs: number;
    ttlMs: number;
  }): Promise<CollaborationServerResult<RehearsalConductorLease>>;
  revoke(input: {
    projectId: CollaborationProjectId;
    sessionId: RehearsalSessionId;
  }): Promise<CollaborationServerResult<RehearsalConductorLease | undefined>>;
  request(input: {
    projectId: CollaborationProjectId;
    sessionId: RehearsalSessionId;
    conductorActorId: CollaborationActorId;
    nowUnixMs: number;
    ttlMs: number;
  }): Promise<CollaborationServerResult<RehearsalConductorLease>>;
  renew(input: {
    projectId: CollaborationProjectId;
    sessionId: RehearsalSessionId;
    conductorActorId: CollaborationActorId;
    expectedGeneration: number;
    nowUnixMs: number;
    ttlMs: number;
  }): Promise<CollaborationServerResult<RehearsalConductorLease>>;
  takeover(input: {
    projectId: CollaborationProjectId;
    sessionId: RehearsalSessionId;
    conductorActorId: CollaborationActorId;
    nowUnixMs: number;
    ttlMs: number;
  }): Promise<CollaborationServerResult<RehearsalConductorLease>>;
}

function leaseHeld<T>(): CollaborationServerResult<T> {
  return {
    ok: false,
    error: {
      code: "LEASE_HELD",
      retryable: true,
      message: "Rehearsal conductor lease is held by another participant",
    },
  };
}

function staleGeneration<T>(): CollaborationServerResult<T> {
  return {
    ok: false,
    error: {
      code: "SEQUENCE_CONFLICT",
      retryable: false,
      message: "Rehearsal conductor lease generation is stale",
    },
  };
}

function freezeLease(lease: RehearsalConductorLease): RehearsalConductorLease {
  return Object.freeze({ ...lease });
}

function createLease(input: {
  projectId: CollaborationProjectId;
  sessionId: RehearsalSessionId;
  conductorActorId: CollaborationActorId;
  generation: number;
  nowUnixMs: number;
  ttlMs: number;
}): RehearsalConductorLease {
  return freezeLease({
    projectId: input.projectId,
    sessionId: input.sessionId,
    conductorParticipantId: asRehearsalParticipantId(
      String(input.conductorActorId)
    ),
    conductorActorId: input.conductorActorId,
    generation: input.generation,
    acquiredAtUnixMs: input.nowUnixMs,
    expiresAtUnixMs: input.nowUnixMs + input.ttlMs,
    lastHeartbeatUnixMs: input.nowUnixMs,
  });
}

function isLeaseActive(
  lease: RehearsalConductorLease,
  nowUnixMs: number
): boolean {
  return lease.expiresAtUnixMs > nowUnixMs;
}

export function createInMemoryRehearsalConductorLeaseStore(): RehearsalConductorLeaseStore {
  const leases = new Map<string, RehearsalConductorLease>();

  const store: RehearsalConductorLeaseStore = {
    async get(projectId) {
      const lease = leases.get(String(projectId));
      return lease ? freezeLease(lease) : undefined;
    },

    async grant(input) {
      const key = String(input.projectId);
      const current = leases.get(key);
      const generation = current ? current.generation + 1 : 1;
      const lease = createLease({
        projectId: input.projectId,
        sessionId: input.sessionId,
        conductorActorId: input.conductorActorId,
        generation,
        nowUnixMs: input.nowUnixMs,
        ttlMs: input.ttlMs,
      });
      leases.set(key, lease);
      return { ok: true, value: freezeLease(lease) };
    },

    async revoke(input) {
      const key = String(input.projectId);
      const current = leases.get(key);
      if (!current || current.sessionId !== input.sessionId) {
        return { ok: true, value: undefined };
      }
      leases.delete(key);
      return { ok: true, value: freezeLease(current) };
    },

    async request(input) {
      const key = String(input.projectId);
      const current = leases.get(key);
      if (current && isLeaseActive(current, input.nowUnixMs)) {
        if (current.conductorActorId === input.conductorActorId) {
          return { ok: true, value: freezeLease(current) };
        }
        return leaseHeld();
      }
      const generation = current ? current.generation + 1 : 1;
      const lease = createLease({
        projectId: input.projectId,
        sessionId: input.sessionId,
        conductorActorId: input.conductorActorId,
        generation,
        nowUnixMs: input.nowUnixMs,
        ttlMs: input.ttlMs,
      });
      leases.set(key, lease);
      return { ok: true, value: freezeLease(lease) };
    },

    async renew(input) {
      const key = String(input.projectId);
      const current = leases.get(key);
      if (!current || current.sessionId !== input.sessionId) {
        return leaseHeld();
      }
      if (current.conductorActorId !== input.conductorActorId) {
        return leaseHeld();
      }
      if (current.generation !== input.expectedGeneration) {
        return staleGeneration();
      }
      if (!isLeaseActive(current, input.nowUnixMs)) {
        return leaseHeld();
      }
      const lease = freezeLease({
        ...current,
        expiresAtUnixMs: input.nowUnixMs + input.ttlMs,
        lastHeartbeatUnixMs: input.nowUnixMs,
      });
      leases.set(key, lease);
      return { ok: true, value: lease };
    },

    async takeover(input) {
      const key = String(input.projectId);
      const current = leases.get(key);
      if (
        current &&
        isLeaseActive(current, input.nowUnixMs) &&
        current.conductorActorId !== input.conductorActorId
      ) {
        return leaseHeld();
      }
      const generation = current ? current.generation + 1 : 1;
      const lease = createLease({
        projectId: input.projectId,
        sessionId: input.sessionId,
        conductorActorId: input.conductorActorId,
        generation,
        nowUnixMs: input.nowUnixMs,
        ttlMs: input.ttlMs,
      });
      leases.set(key, lease);
      return { ok: true, value: freezeLease(lease) };
    },
  };

  return store;
}
