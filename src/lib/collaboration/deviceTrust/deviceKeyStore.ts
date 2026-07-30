/**
 * Phase 13.1 — Device Key Store.
 *
 * In-memory implementation simulating IndexedDB persistence.
 * Manages device key lifecycle with deterministic state transitions.
 */

import {
  DeviceKeyId,
  DeviceEnrollmentId,
  DeviceKeyState,
  DeviceKeyRecord,
  isValidTransition,
  asDeviceEnrollmentId,
} from './types';

export interface DeviceKeyStore {
  /** Enroll a new device key. Returns the enrollment ID. */
  enrollKey(record: DeviceKeyRecord): Promise<DeviceEnrollmentId>;

  /** Retrieve a key record by ID. */
  getKey(id: DeviceKeyId): Promise<DeviceKeyRecord | undefined>;

  /** List all keys, optionally filtered by state. */
  listKeys(state?: DeviceKeyState): Promise<readonly DeviceKeyRecord[]>;

  /** Attempt a state transition. Throws on invalid transition. */
  transitionState(id: DeviceKeyId, newState: DeviceKeyState, reason?: string): Promise<void>;

  /** Check if a key exists and is in a usable state for signing. */
  canSign(id: DeviceKeyId): Promise<boolean>;

  /** Get the active key for a given account/actor (if any). */
  getActiveKey(accountId: string, actorId: string): Promise<DeviceKeyRecord | undefined>;
}

function createInMemoryStore(): DeviceKeyStore {
  const keys = new Map<DeviceKeyId, DeviceKeyRecord>();
  const enrollments = new Map<DeviceEnrollmentId, DeviceKeyId>();
  const accountActorIndex = new Map<string, DeviceKeyId>(); // "accountId:actorId" -> DeviceKeyId

  return {
    async enrollKey(record) {
      const keyId = record.deviceKeyId;
      const enrollmentId = asDeviceEnrollmentId(`enr_${keyId}_${record.enrolledAt}`);

      if (keys.has(keyId)) {
        throw new Error(`DeviceKeyId already exists: ${keyId}`);
      }

      // Only one active key per account/actor
      const indexKey = `${record.publicKeyJwk.alg || 'unknown'}:${record.deviceKeyId}`;
      if (record.state === DeviceKeyState.ACTIVE) {
        const existing = accountActorIndex.get(indexKey);
        if (existing) {
          // Auto-retire existing active key
          const existingRecord = keys.get(existing);
          if (existingRecord && existingRecord.state === DeviceKeyState.ACTIVE) {
            keys.set(existing, {
              ...existingRecord,
              state: DeviceKeyState.RETIRING,
              retiredAt: record.enrolledAt,
            });
          }
        }
        accountActorIndex.set(indexKey, keyId);
      }

      keys.set(keyId, record);
      enrollments.set(enrollmentId, keyId);
      return enrollmentId;
    },

    async getKey(id) {
      return keys.get(id);
    },

    async listKeys(state) {
      const all = Array.from(keys.values());
      if (state) {
        return all.filter((k) => k.state === state);
      }
      return all;
    },

    async transitionState(id, newState, reason) {
      const record = keys.get(id);
      if (!record) {
        throw new Error(`DeviceKeyId not found: ${id}`);
      }

      if (!isValidTransition(record.state, newState)) {
        throw new Error(`Invalid state transition: ${record.state} -> ${newState}`);
      }

      const transitionedAt = Math.max(
        record.enrolledAt,
        record.retiredAt ?? 0,
        record.revokedAt ?? 0
      ) + 1;
      const updated: DeviceKeyRecord = {
        ...record,
        state: newState,
        ...(newState === DeviceKeyState.RETIRING
          ? { retiredAt: transitionedAt }
          : {}),
        ...(newState === DeviceKeyState.REVOKED
          ? { revokedAt: transitionedAt, revocationReason: reason }
          : {}),
        ...(newState === DeviceKeyState.LOST
          ? { revokedAt: transitionedAt, revocationReason: reason ?? 'lost' }
          : {}),
      };

      keys.set(id, updated);

      // Update index if no longer active
      if (newState !== DeviceKeyState.ACTIVE) {
        const indexKey = `${record.publicKeyJwk.alg || 'unknown'}:${id}`;
        if (accountActorIndex.get(indexKey) === id) {
          accountActorIndex.delete(indexKey);
        }
      }
    },

    async canSign(id) {
      const record = keys.get(id);
      return record?.state === DeviceKeyState.ACTIVE;
    },

    async getActiveKey(accountId, actorId) {
      const indexKey = `${accountId}:${actorId}`;
      const keyId = accountActorIndex.get(indexKey);
      if (!keyId) return undefined;
      const record = keys.get(keyId);
      return record?.state === DeviceKeyState.ACTIVE ? record : undefined;
    },
  };
}

export const deviceKeyStore = createInMemoryStore();
export { asDeviceKeyId, asDeviceEnrollmentId } from './types';
