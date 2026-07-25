/**
 * Phase 11.4 — Live rehearsal session store.
 *
 * Runtime-only coordination state with TTL. The interface is Redis-compatible
 * (async) even though the bundled in-memory implementation is deterministic.
 */

import type { CollaborationProjectId } from "@/lib/collaboration";
import { deepFreezeCanonical } from "@/lib/collaboration";
import type {
  RehearsalCommandId,
  RehearsalSessionState,
} from "@/lib/collaboration/rehearsal";

export const DEFAULT_REHEARSAL_SESSION_TTL_MS = 3_600_000 as const;

export type RehearsalCommandReceipt = Readonly<{
  commandId: RehearsalCommandId;
  controlSequence: number;
  fingerprint: string;
  leaseGeneration: number;
  transportGeneration: number;
  serverCommandSequence: number;
  occurredAtUnixMs: number;
}>;

export type RehearsalLiveSessionRecord = Readonly<{
  session: RehearsalSessionState;
  expiresAtUnixMs: number;
  commandReceipts: Readonly<Record<string, RehearsalCommandReceipt>>;
  ended: boolean;
}>;

export interface RehearsalSessionStore {
  get(input: {
    projectId: CollaborationProjectId;
    sessionId: string;
    nowUnixMs: number;
  }): Promise<RehearsalLiveSessionRecord | undefined>;
  put(input: {
    record: RehearsalLiveSessionRecord;
  }): Promise<void>;
  delete(input: {
    projectId: CollaborationProjectId;
    sessionId: string;
  }): Promise<boolean>;
  getActiveForProject(input: {
    projectId: CollaborationProjectId;
    nowUnixMs: number;
  }): Promise<RehearsalLiveSessionRecord | undefined>;
}

function recordKey(
  projectId: CollaborationProjectId,
  sessionId: string
): string {
  return `${String(projectId)}\u0000${sessionId}`;
}

function freezeRecord(
  record: RehearsalLiveSessionRecord
): RehearsalLiveSessionRecord {
  return deepFreezeCanonical({
    ...record,
    commandReceipts: Object.freeze({ ...record.commandReceipts }),
  });
}

function isRecordActive(
  record: RehearsalLiveSessionRecord,
  nowUnixMs: number
): boolean {
  return !record.ended && record.expiresAtUnixMs > nowUnixMs;
}

export function createInMemoryRehearsalSessionStore(): RehearsalSessionStore & {
  listRecords(): readonly RehearsalLiveSessionRecord[];
} {
  const records = new Map<string, RehearsalLiveSessionRecord>();

  const pruneExpired = (nowUnixMs: number) => {
    for (const [key, record] of records.entries()) {
      if (!isRecordActive(record, nowUnixMs)) {
        records.delete(key);
      }
    }
  };

  const store: RehearsalSessionStore & {
    listRecords(): readonly RehearsalLiveSessionRecord[];
  } = {
    async get(input) {
      pruneExpired(input.nowUnixMs);
      const record = records.get(
        recordKey(input.projectId, input.sessionId)
      );
      if (!record || !isRecordActive(record, input.nowUnixMs)) {
        return undefined;
      }
      return freezeRecord(record);
    },

    async put(input) {
      const key = recordKey(
        input.record.session.projectId,
        String(input.record.session.sessionId)
      );
      records.set(key, freezeRecord(input.record));
    },

    async delete(input) {
      const key = recordKey(input.projectId, input.sessionId);
      return records.delete(key);
    },

    async getActiveForProject(input) {
      pruneExpired(input.nowUnixMs);
      for (const record of records.values()) {
        if (
          record.session.projectId === input.projectId &&
          isRecordActive(record, input.nowUnixMs)
        ) {
          return freezeRecord(record);
        }
      }
      return undefined;
    },

    listRecords() {
      return [...records.values()].map((record) => freezeRecord(record));
    },
  };

  return store;
}
