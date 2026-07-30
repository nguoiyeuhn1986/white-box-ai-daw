/**
 * Phase 13.1 — Key Rotation Model (Lifecycle Only).
 *
 * Manages key rotation state and canonical payload construction.
 * Does NOT perform cryptographic signing/verification (that's 13.2).
 */

import {
  DeviceKeyState,
  type SignedOperationEnvelope,
  type DeviceKeyRecord,
} from './types';

/** Key rotation state for a single device. */
export type KeyRotationState = Readonly<{
  activeKey: DeviceKeyRecord;
  retiredKeys: readonly DeviceKeyRecord[];
  revokedKeyIds: readonly string[];
  rotationCount: number;
}>;

/** Result of a rotation operation. */
export type RotationResult = Readonly<{
  newState: KeyRotationState;
  retiredKey: DeviceKeyRecord;
}>;

/** Create initial rotation state from an active key. */
export function createKeyRotationState(activeKey: DeviceKeyRecord): KeyRotationState {
  if (activeKey.state !== DeviceKeyState.ACTIVE) {
    throw new Error('Initial key must be ACTIVE');
  }
  return {
    activeKey,
    retiredKeys: [],
    revokedKeyIds: [],
    rotationCount: 0,
  };
}

/** Rotate to a new key: active -> retiring, new key becomes active.
 *  Returns new state; does not persist.
 */
export function rotateKey(
  state: KeyRotationState,
  newKey: DeviceKeyRecord
): RotationResult {
  if (newKey.state !== DeviceKeyState.ACTIVE) {
    throw new Error('New key must be ACTIVE');
  }

  const retiredKey: DeviceKeyRecord = {
    ...state.activeKey,
    state: DeviceKeyState.RETIRING,
    retiredAt: newKey.enrolledAt,
  };

  const newState: KeyRotationState = {
    activeKey: newKey,
    retiredKeys: [...state.retiredKeys, retiredKey],
    revokedKeyIds: state.revokedKeyIds,
    rotationCount: state.rotationCount + 1,
  };

  return { newState, retiredKey };
}

/** Revoke a key (active or retired). */
export function revokeKey(
  state: KeyRotationState,
  keyId: string,
  reason: string
): KeyRotationState {
  const isActive = state.activeKey.deviceKeyId === keyId;
  const retiredIndex = state.retiredKeys.findIndex((k) => k.deviceKeyId === keyId);

  if (!isActive && retiredIndex === -1) {
    throw new Error(`Key not found in rotation state: ${keyId}`);
  }

  const revokedAt =
    Math.max(
      state.activeKey.enrolledAt,
      state.activeKey.retiredAt ?? 0,
      ...state.retiredKeys.map((key) =>
        Math.max(key.enrolledAt, key.retiredAt ?? 0, key.revokedAt ?? 0)
      )
    ) + 1;
  const newRetiredKeys = isActive
    ? state.retiredKeys
    : state.retiredKeys.filter((_, i) => i !== retiredIndex);

  const newActiveKey = isActive
    ? { ...state.activeKey, state: DeviceKeyState.REVOKED, revokedAt, revocationReason: reason }
    : state.activeKey;

  return {
    activeKey: newActiveKey,
    retiredKeys: newRetiredKeys,
    revokedKeyIds: [...state.revokedKeyIds, keyId],
    rotationCount: state.rotationCount,
  };
}

/** Mark a key as lost. */
export function markKeyLost(
  state: KeyRotationState,
  keyId: string
): KeyRotationState {
  return revokeKey(state, keyId, 'lost');
}

/** Check if a key ID is revoked in this rotation state. */
export function isKeyRevoked(state: KeyRotationState, keyId: string): boolean {
  return state.revokedKeyIds.includes(keyId);
}

/** Get all verifiable keys (active + retired, not revoked). */
export function getVerifiableKeys(state: KeyRotationState): readonly DeviceKeyRecord[] {
  const active = state.activeKey.state !== DeviceKeyState.REVOKED && state.activeKey.state !== DeviceKeyState.LOST
    ? [state.activeKey]
    : [];
  const retired = state.retiredKeys.filter(
    (k) => k.state !== DeviceKeyState.REVOKED && k.state !== DeviceKeyState.LOST
  );
  return [...active, ...retired];
}

/** Create canonical signable payload from envelope.
 *  Pure function — no crypto, no I/O.
 *  Keys sorted alphabetically for determinism.
 *  Signature is explicitly excluded.
 */
export function createCanonicalPayload(envelope: SignedOperationEnvelope): Uint8Array {
  const fields = [
    'accountId',
    'actorId',
    'deviceKeyId',
    'projectId',
    'sessionId',
    'operationId',
    'clientSequence',
    'payloadFingerprint',
    'signatureVersion',
    'createdAt',
  ] as const;

  const payload: Record<string, unknown> = {};
  for (const field of fields) {
    payload[field] = envelope[field];
  }

  const json = JSON.stringify(payload, Object.keys(payload).sort());
  return new TextEncoder().encode(json);
}

/** Verify a key is usable for signing in current state. */
export function canSignWithKey(state: KeyRotationState, keyId: string): boolean {
  if (isKeyRevoked(state, keyId)) return false;
  if (state.activeKey.deviceKeyId === keyId) {
    return state.activeKey.state === DeviceKeyState.ACTIVE;
  }
  return state.retiredKeys.some((k) => k.deviceKeyId === keyId && k.state === DeviceKeyState.RETIRING);
}
