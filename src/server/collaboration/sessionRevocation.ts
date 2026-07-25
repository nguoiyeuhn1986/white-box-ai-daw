/**
 * Phase 10.2 — Session ticket and auth-session revocation stores.
 *
 * The interface is Redis-compatible (async) even though the bundled in-memory
 * implementation is deterministic for tests.
 */

import type { CollaborationAuthSessionId } from "./types";

export type CollaborationRevocationKind = "token" | "authSession";

export type CollaborationRevocationRecord = Readonly<{
  kind: CollaborationRevocationKind;
  id: string;
  revokedAtUnixMs: number;
  expiresAtUnixMs: number;
}>;

export interface CollaborationSessionRevocationStore {
  isTokenRevoked(input: {
    tokenId: string;
    nowUnixMs: number;
  }): Promise<boolean>;
  isAuthSessionRevoked(input: {
    authSessionId: CollaborationAuthSessionId;
    nowUnixMs: number;
  }): Promise<boolean>;
  revokeToken(input: {
    tokenId: string;
    expiresAtUnixMs: number;
    nowUnixMs: number;
  }): Promise<void>;
  revokeAuthSession(input: {
    authSessionId: CollaborationAuthSessionId;
    expiresAtUnixMs: number;
    nowUnixMs: number;
  }): Promise<void>;
}

type MutableRevocationRecord = {
  kind: CollaborationRevocationKind;
  id: string;
  revokedAtUnixMs: number;
  expiresAtUnixMs: number;
};

function recordKey(kind: CollaborationRevocationKind, id: string): string {
  return `${kind}\u0000${id}`;
}

function freezeRecord(
  record: MutableRevocationRecord
): CollaborationRevocationRecord {
  return Object.freeze({ ...record });
}

function isActive(
  record: MutableRevocationRecord,
  nowUnixMs: number
): boolean {
  return record.expiresAtUnixMs > nowUnixMs;
}

export function createInMemoryCollaborationSessionRevocationStore(): CollaborationSessionRevocationStore & {
  listRevocations(): readonly CollaborationRevocationRecord[];
} {
  const records = new Map<string, MutableRevocationRecord>();

  const pruneExpired = (nowUnixMs: number) => {
    for (const [key, record] of records.entries()) {
      if (!isActive(record, nowUnixMs)) {
        records.delete(key);
      }
    }
  };

  const isRevoked = async (
    kind: CollaborationRevocationKind,
    id: string,
    nowUnixMs: number
  ): Promise<boolean> => {
    pruneExpired(nowUnixMs);
    const record = records.get(recordKey(kind, id));
    return Boolean(record && isActive(record, nowUnixMs));
  };

  const revoke = async (input: {
    kind: CollaborationRevocationKind;
    id: string;
    expiresAtUnixMs: number;
    nowUnixMs: number;
  }) => {
    if (
      !Number.isSafeInteger(input.nowUnixMs) ||
      !Number.isSafeInteger(input.expiresAtUnixMs) ||
      input.expiresAtUnixMs <= input.nowUnixMs
    ) {
      return;
    }
    records.set(
      recordKey(input.kind, input.id),
      Object.freeze({
        kind: input.kind,
        id: input.id,
        revokedAtUnixMs: input.nowUnixMs,
        expiresAtUnixMs: input.expiresAtUnixMs,
      })
    );
  };

  return Object.freeze({
    async isTokenRevoked(input: {
      tokenId: string;
      nowUnixMs: number;
    }) {
      return isRevoked("token", input.tokenId, input.nowUnixMs);
    },
    async isAuthSessionRevoked(input: {
      authSessionId: CollaborationAuthSessionId;
      nowUnixMs: number;
    }) {
      return isRevoked("authSession", String(input.authSessionId), input.nowUnixMs);
    },
    async revokeToken(input: {
      tokenId: string;
      expiresAtUnixMs: number;
      nowUnixMs: number;
    }) {
      await revoke({
        kind: "token",
        id: input.tokenId,
        expiresAtUnixMs: input.expiresAtUnixMs,
        nowUnixMs: input.nowUnixMs,
      });
    },
    async revokeAuthSession(input: {
      authSessionId: CollaborationAuthSessionId;
      expiresAtUnixMs: number;
      nowUnixMs: number;
    }) {
      await revoke({
        kind: "authSession",
        id: String(input.authSessionId),
        expiresAtUnixMs: input.expiresAtUnixMs,
        nowUnixMs: input.nowUnixMs,
      });
    },
    listRevocations() {
      return Object.freeze(
        [...records.values()]
          .map((record) => freezeRecord(record))
          .sort((left, right) => {
            const kindOrder =
              left.kind === right.kind ? 0 : left.kind < right.kind ? -1 : 1;
            if (kindOrder !== 0) return kindOrder;
            return left.id.localeCompare(right.id);
          })
      );
    },
  });
}
