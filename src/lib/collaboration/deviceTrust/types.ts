/**
 * Phase 13.1 — Device Trust Model.
 *
 * Immutable value objects for device identity, key lifecycle, and signed
 * operation envelopes. No cryptographic operations; only canonical payload
 * construction and deterministic state transitions.
 */

import type { CollaborationActorId, CollaborationProjectId, CollaborationSessionId } from '@/lib/collaboration/types';

/** Opaque identifier for a device key pair. */
export type DeviceKeyId = string & { readonly __brand: 'DeviceKeyId' };

/** Opaque identifier for a device enrollment record. */
export type DeviceEnrollmentId = string & { readonly __brand: 'DeviceEnrollmentId' };

/** Supported key states in the device trust lifecycle. */
export enum DeviceKeyState {
  ACTIVE = 'active',
  RETIRING = 'retiring',
  REVOKED = 'revoked',
  LOST = 'lost',
}

/** Canonical signature version for forward compatibility. */
export type SignatureVersion = 1;

/** Signed operation envelope — payload for signing/verification.
 *  Does NOT include the signature itself.
 */
export type SignedOperationEnvelope = Readonly<{
  accountId: string;
  actorId: CollaborationActorId;
  deviceKeyId: DeviceKeyId;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  operationId: string;
  clientSequence: number;
  payloadFingerprint: string;
  signatureVersion: SignatureVersion;
  createdAt: number;
}>;

/** Device key metadata stored in the key store. */
export type DeviceKeyRecord = Readonly<{
  deviceKeyId: DeviceKeyId;
  publicKeyJwk: JsonWebKey;
  state: DeviceKeyState;
  enrolledAt: number;
  retiredAt?: number;
  revokedAt?: number;
  revocationReason?: string;
}>;

/** Valid state transitions for device keys. */
export const VALID_TRANSITIONS: Readonly<Record<DeviceKeyState, readonly DeviceKeyState[]>> = {
  [DeviceKeyState.ACTIVE]: [DeviceKeyState.RETIRING, DeviceKeyState.REVOKED, DeviceKeyState.LOST],
  [DeviceKeyState.RETIRING]: [DeviceKeyState.REVOKED, DeviceKeyState.LOST],
  [DeviceKeyState.REVOKED]: [],
  [DeviceKeyState.LOST]: [],
};

/** Check if a state transition is valid. */
export function isValidTransition(from: DeviceKeyState, to: DeviceKeyState): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

/** Create a canonical signable payload from an envelope.
 *  Keys are sorted alphabetically for determinism.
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

  // JSON.stringify with sorted keys for canonical form
  const json = JSON.stringify(payload, Object.keys(payload).sort());
  return new TextEncoder().encode(json);
}

/** Compute a deterministic fingerprint for an operation payload. */
export function computePayloadFingerprint(payload: Readonly<Record<string, unknown>>): string {
  const json = JSON.stringify(payload, Object.keys(payload).sort());
  let hash = 0x811c9dc5 >>> 0;
  for (let i = 0; i < json.length; i++) {
    hash ^= json.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
    hash ^= hash >>> 13;
  }
  hash >>>= 0;
  return `pfp_${hash.toString(16).padStart(8, '0')}`;
}

/** Brand constructors for opaque IDs. */
export function asDeviceKeyId(value: string): DeviceKeyId {
  if (!value || value.length < 8) {
    throw new Error('DeviceKeyId must be at least 8 characters');
  }
  return value as DeviceKeyId;
}

export function asDeviceEnrollmentId(value: string): DeviceEnrollmentId {
  if (!value || value.length < 8) {
    throw new Error('DeviceEnrollmentId must be at least 8 characters');
  }
  return value as DeviceEnrollmentId;
}