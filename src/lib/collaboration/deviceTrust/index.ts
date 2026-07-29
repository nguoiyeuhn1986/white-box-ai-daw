/**
 * Phase 13.1 — Device Trust Model Public Exports.
 *
 * Only exports types and pure model functions.
 * Web Crypto signing, offline outbox, and server registry are 13.2+.
 */

export {
  DeviceKeyState,
  VALID_TRANSITIONS,
  isValidTransition,
  asDeviceKeyId,
  asDeviceEnrollmentId,
  createCanonicalPayload,
  computePayloadFingerprint,
} from './types';

export type {
  DeviceKeyId,
  DeviceEnrollmentId,
  SignatureVersion,
  SignedOperationEnvelope,
  DeviceKeyRecord,
} from './types';

export {
  deviceKeyStore,
  asDeviceKeyId as createDeviceKeyId,
  asDeviceEnrollmentId as createDeviceEnrollmentId,
} from './deviceKeyStore';

export type { DeviceKeyStore } from './deviceKeyStore';

export {
  createKeyRotationState,
  rotateKey,
  revokeKey,
  markKeyLost,
  isKeyRevoked,
  getVerifiableKeys,
  createCanonicalPayload as createRotationCanonicalPayload,
  canSignWithKey,
} from './keyRotation';

export type { KeyRotationState, RotationResult } from './keyRotation';
