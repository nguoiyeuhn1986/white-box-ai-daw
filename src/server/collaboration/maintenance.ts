/**
 * Phase 10.7 — Collaboration maintenance leases and compaction controls.
 */

import type { CollaborationProjectId } from "@/lib/collaboration";
import type { CollaborationDurableRepository } from "./repository";
import type {
  CollaborationServerResult,
  DurableCollaborationCheckpoint,
} from "./types";

export const DEFAULT_COLLABORATION_MAINTENANCE_LEASE_TTL_MS = 60_000 as const;

export type CollaborationMaintenanceLeasePurpose = "compaction";

export type CollaborationMaintenanceLease = Readonly<{
  projectId: CollaborationProjectId;
  holderNodeId: string;
  purpose: CollaborationMaintenanceLeasePurpose;
  acquiredAtUnixMs: number;
  expiresAtUnixMs: number;
}>;

export interface CollaborationMaintenanceLeaseStore {
  acquire(input: {
    projectId: CollaborationProjectId;
    holderNodeId: string;
    purpose: CollaborationMaintenanceLeasePurpose;
    nowUnixMs: number;
    ttlMs: number;
  }): Promise<CollaborationServerResult<CollaborationMaintenanceLease>>;
  renew(input: {
    projectId: CollaborationProjectId;
    holderNodeId: string;
    nowUnixMs: number;
    ttlMs: number;
  }): Promise<CollaborationServerResult<CollaborationMaintenanceLease>>;
  release(input: {
    projectId: CollaborationProjectId;
    holderNodeId: string;
  }): Promise<boolean>;
  get(
    projectId: CollaborationProjectId
  ): Promise<CollaborationMaintenanceLease | undefined>;
}

function leaseHeld<T>(): CollaborationServerResult<T> {
  return {
    ok: false,
    error: {
      code: "LEASE_HELD",
      retryable: true,
      message: "Collaboration maintenance lease is held by another node",
    },
  };
}

export function createInMemoryCollaborationMaintenanceLeaseStore(): CollaborationMaintenanceLeaseStore {
  const leases = new Map<string, CollaborationMaintenanceLease>();

  const store: CollaborationMaintenanceLeaseStore = {
    async acquire(input) {
      const key = String(input.projectId);
      const current = leases.get(key);
      const expiresAtUnixMs = input.nowUnixMs + input.ttlMs;
      if (
        current &&
        current.expiresAtUnixMs > input.nowUnixMs &&
        current.holderNodeId !== input.holderNodeId
      ) {
        return leaseHeld();
      }
      const lease: CollaborationMaintenanceLease = Object.freeze({
        projectId: input.projectId,
        holderNodeId: input.holderNodeId,
        purpose: input.purpose,
        acquiredAtUnixMs: input.nowUnixMs,
        expiresAtUnixMs,
      });
      leases.set(key, lease);
      return { ok: true, value: lease };
    },

    async renew(input) {
      const key = String(input.projectId);
      const current = leases.get(key);
      if (!current || current.holderNodeId !== input.holderNodeId) {
        return leaseHeld();
      }
      if (current.expiresAtUnixMs <= input.nowUnixMs) {
        return leaseHeld();
      }
      const lease: CollaborationMaintenanceLease = Object.freeze({
        ...current,
        expiresAtUnixMs: input.nowUnixMs + input.ttlMs,
      });
      leases.set(key, lease);
      return { ok: true, value: lease };
    },

    async release(input) {
      const key = String(input.projectId);
      const current = leases.get(key);
      if (!current || current.holderNodeId !== input.holderNodeId) {
        return false;
      }
      leases.delete(key);
      return true;
    },

    async get(projectId) {
      const lease = leases.get(String(projectId));
      return lease ? Object.freeze({ ...lease }) : undefined;
    },
  };

  return store;
}

export async function runCollaborationProjectCompactionMaintenance(input: {
  repository: CollaborationDurableRepository;
  leaseStore: CollaborationMaintenanceLeaseStore;
  nodeId: string;
  projectId: CollaborationProjectId;
  nowUnixMs: number;
  leaseTtlMs?: number;
  maxVerificationOperations?: number;
  createCheckpoint: () => Promise<
    CollaborationServerResult<DurableCollaborationCheckpoint>
  >;
}): Promise<CollaborationServerResult<{ compactedOperations: number }>> {
  const leaseTtlMs =
    input.leaseTtlMs ?? DEFAULT_COLLABORATION_MAINTENANCE_LEASE_TTL_MS;
  const acquired = await input.leaseStore.acquire({
    projectId: input.projectId,
    holderNodeId: input.nodeId,
    purpose: "compaction",
    nowUnixMs: input.nowUnixMs,
    ttlMs: leaseTtlMs,
  });
  if (!acquired.ok) return acquired;

  try {
    const project = await input.repository.getProject(input.projectId);
    if (!project) {
      return {
        ok: false,
        error: {
          code: "PROJECT_NOT_FOUND",
          retryable: false,
          message: "Collaboration project was not found",
        },
      };
    }
    if (project.lastServerSequence === project.checkpointServerSequence) {
      return { ok: true, value: { compactedOperations: 0 } };
    }

    const checkpointed = await input.createCheckpoint();
    if (!checkpointed.ok) return checkpointed;

    const refreshed = await input.repository.getProject(input.projectId);
    const latestCheckpoint = await input.repository.latestCheckpoint(
      input.projectId
    );
    if (!refreshed || !latestCheckpoint) {
      return {
        ok: false,
        error: {
          code: "CHECKPOINT_INVALID",
          retryable: true,
          message: "Compaction requires a durable checkpoint commit",
        },
      };
    }
    if (latestCheckpoint.serverSequence !== refreshed.checkpointServerSequence) {
      return {
        ok: false,
        error: {
          code: "CHECKPOINT_INVALID",
          retryable: true,
          message: "Checkpoint watermark does not match latest checkpoint",
        },
      };
    }
    if (refreshed.checkpointServerSequence !== refreshed.lastServerSequence) {
      return {
        ok: false,
        error: {
          code: "CHECKPOINT_INVALID",
          retryable: true,
          message: "Cannot compact operations that are not covered by checkpoint",
        },
      };
    }

    const compacted = await input.repository.compactOperationsThrough(
      input.projectId,
      refreshed.checkpointServerSequence
    );

    const verificationLimit = input.maxVerificationOperations ?? 1_000;
    const remaining = await input.repository.listOperationsAfter(
      input.projectId,
      0,
      verificationLimit
    );
    if (
      remaining.some(
        (operation) =>
          operation.serverSequence <= refreshed.checkpointServerSequence
      )
    ) {
      return {
        ok: false,
        error: {
          code: "INTERNAL_ERROR",
          retryable: true,
          message: "Compaction left operations inside the checkpoint watermark",
        },
      };
    }

    return { ok: true, value: { compactedOperations: compacted } };
  } finally {
    await input.leaseStore.release({
      projectId: input.projectId,
      holderNodeId: input.nodeId,
    });
  }
}
