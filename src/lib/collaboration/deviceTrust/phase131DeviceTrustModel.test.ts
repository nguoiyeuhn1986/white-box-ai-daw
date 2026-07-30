/**
 * Phase 13.1 — Device Trust Model Tests.
 * 32 tests covering types, canonical payload, state transitions, key store, and rotation model.
 */

import { describe, it, expect } from 'vitest';
import {
  asCollaborationActorId,
  asCollaborationProjectId,
  asCollaborationSessionId,
} from '@/lib/collaboration/identity';
import {
  // Types
  DeviceKeyState,
  isValidTransition,
  asDeviceKeyId,
  asDeviceEnrollmentId,
  createCanonicalPayload,
  computePayloadFingerprint,
  type SignedOperationEnvelope,
  type DeviceKeyRecord,
  // Store
  deviceKeyStore,
  // Rotation model
  createKeyRotationState,
  rotateKey,
  revokeKey,
  isKeyRevoked,
  getVerifiableKeys,
} from './index';

describe('Phase 13.1 Device Trust Model', () => {
  // ============================================================
  // Test 1-5: Type Branding & Constructors
  // ============================================================

  it('1. asDeviceKeyId accepts valid string', () => {
    const id = asDeviceKeyId('devkey_abc12345');
    expect(id).toBe('devkey_abc12345');
  });

  it('2. asDeviceKeyId rejects short string', () => {
    expect(() => asDeviceKeyId('short')).toThrow('at least 8 characters');
  });

  it('3. asDeviceKeyId rejects empty string', () => {
    expect(() => asDeviceKeyId('')).toThrow('at least 8 characters');
  });

  it('4. asDeviceEnrollmentId accepts valid string', () => {
    const id = asDeviceEnrollmentId('enr_abc12345');
    expect(id).toBe('enr_abc12345');
  });

  it('5. asDeviceEnrollmentId rejects short string', () => {
    expect(() => asDeviceEnrollmentId('short')).toThrow('at least 8 characters');
  });

  // ============================================================
  // Test 6-10: State Transitions
  // ============================================================

  it('6. VALID_TRANSITIONS allows ACTIVE -> RETIRING', () => {
    expect(isValidTransition(DeviceKeyState.ACTIVE, DeviceKeyState.RETIRING)).toBe(true);
  });

  it('7. VALID_TRANSITIONS allows ACTIVE -> REVOKED', () => {
    expect(isValidTransition(DeviceKeyState.ACTIVE, DeviceKeyState.REVOKED)).toBe(true);
  });

  it('8. VALID_TRANSITIONS allows ACTIVE -> LOST', () => {
    expect(isValidTransition(DeviceKeyState.ACTIVE, DeviceKeyState.LOST)).toBe(true);
  });

  it('9. VALID_TRANSITIONS allows RETIRING -> REVOKED', () => {
    expect(isValidTransition(DeviceKeyState.RETIRING, DeviceKeyState.REVOKED)).toBe(true);
  });

  it('10. VALID_TRANSITIONS rejects REVOKED -> ACTIVE', () => {
    expect(isValidTransition(DeviceKeyState.REVOKED, DeviceKeyState.ACTIVE)).toBe(false);
  });

  // ============================================================
  // Test 11-15: Canonical Payload
  // ============================================================

  const sampleEnvelope: SignedOperationEnvelope = {
    accountId: 'acc_123',
    actorId: asCollaborationActorId('actor_456'),
    deviceKeyId: asDeviceKeyId('devkey_abc12345'),
    projectId: asCollaborationProjectId('proj_789'),
    sessionId: asCollaborationSessionId('sess_012'),
    operationId: 'op_345',
    clientSequence: 42,
    payloadFingerprint: 'pfp_abcdef12',
    signatureVersion: 1,
    createdAt: 1_700_000_000_000,
  };

  it('11. createCanonicalPayload produces Uint8Array', () => {
    const payload = createCanonicalPayload(sampleEnvelope);
    expect(payload).toBeInstanceOf(Uint8Array);
    expect(payload.length).toBeGreaterThan(0);
  });

  it('12. createCanonicalPayload is deterministic', () => {
    const a = createCanonicalPayload(sampleEnvelope);
    const b = createCanonicalPayload(sampleEnvelope);
    expect(new TextDecoder().decode(a)).toBe(new TextDecoder().decode(b));
  });

  it('13. createCanonicalPayload excludes signature field', () => {
    const json = new TextDecoder().decode(createCanonicalPayload(sampleEnvelope));
    const obj = JSON.parse(json);
    expect(Object.keys(obj)).not.toContain('signature');
  });

  it('14. createCanonicalPayload includes all 10 required fields', () => {
    const json = new TextDecoder().decode(createCanonicalPayload(sampleEnvelope));
    const obj = JSON.parse(json);
    expect(Object.keys(obj).sort()).toEqual([
      'accountId', 'actorId', 'clientSequence', 'createdAt',
      'deviceKeyId', 'operationId', 'payloadFingerprint',
      'projectId', 'sessionId', 'signatureVersion',
    ]);
  });

  it('15. createCanonicalPayload sorts keys alphabetically', () => {
    const json = new TextDecoder().decode(createCanonicalPayload(sampleEnvelope));
    const keys = Object.keys(JSON.parse(json));
    expect(keys).toEqual([...keys].sort());
  });

  // ============================================================
  // Test 16-18: Payload Fingerprint
  // ============================================================

  it('16. computePayloadFingerprint produces prefixed string', () => {
    const fp = computePayloadFingerprint({ foo: 'bar', baz: 123 });
    expect(fp).toMatch(/^pfp_[0-9a-f]{8}$/);
  });

  it('17. computePayloadFingerprint is deterministic', () => {
    const a = computePayloadFingerprint({ a: 1, b: 2 });
    const b = computePayloadFingerprint({ b: 2, a: 1 });
    expect(a).toBe(b);
  });

  it('18. computePayloadFingerprint differs for different payloads', () => {
    const a = computePayloadFingerprint({ x: 1 });
    const b = computePayloadFingerprint({ x: 2 });
    expect(a).not.toBe(b);
  });

  // ============================================================
  // Test 19-24: DeviceKeyStore
  // ============================================================

  let generatedKeySequence = 0;
  const makeRecord = (overrides: Partial<DeviceKeyRecord> = {}): DeviceKeyRecord => {
    generatedKeySequence += 1;
    return {
      deviceKeyId: asDeviceKeyId(`devkey_generated_${generatedKeySequence}`),
      publicKeyJwk: { kty: 'OKP', crv: 'Ed25519', x: 'test', alg: 'EdDSA' },
      state: DeviceKeyState.ACTIVE,
      enrolledAt: 1_000 + generatedKeySequence,
      ...overrides,
    };
  };

  it('19. enrollKey adds and returns enrollment ID', async () => {
    const record = makeRecord();
    const enrollmentId = await deviceKeyStore.enrollKey(record);
    expect(enrollmentId).toMatch(/^enr_devkey_/);
  });

  it('20. enrollKey rejects duplicate DeviceKeyId', async () => {
    const record = makeRecord({ deviceKeyId: asDeviceKeyId('devkey_duplicate_001') });
    await deviceKeyStore.enrollKey(record);
    await expect(deviceKeyStore.enrollKey(record)).rejects.toThrow('already exists');
  });

  it('21. getKey retrieves enrolled key', async () => {
    const record = makeRecord({ deviceKeyId: asDeviceKeyId('devkey_retrieve_001') });
    await deviceKeyStore.enrollKey(record);
    const found = await deviceKeyStore.getKey(record.deviceKeyId);
    expect(found?.deviceKeyId).toBe(record.deviceKeyId);
  });

  it('22. getKey returns undefined for missing key', async () => {
    const found = await deviceKeyStore.getKey(asDeviceKeyId('devkey_missing_001'));
    expect(found).toBeUndefined();
  });

  it('23. listKeys filters by state', async () => {
    const active = makeRecord({ deviceKeyId: asDeviceKeyId('devkey_list_active') });
    const retiring = makeRecord({ deviceKeyId: asDeviceKeyId('devkey_list_retiring'), state: DeviceKeyState.RETIRING });
    await deviceKeyStore.enrollKey(active);
    await deviceKeyStore.enrollKey(retiring);
    const actives = await deviceKeyStore.listKeys(DeviceKeyState.ACTIVE);
    const retirings = await deviceKeyStore.listKeys(DeviceKeyState.RETIRING);
    expect(actives.some(k => k.deviceKeyId === active.deviceKeyId)).toBe(true);
    expect(retirings.some(k => k.deviceKeyId === retiring.deviceKeyId)).toBe(true);
  });

  it('24. transitionState enforces valid transitions', async () => {
    const record = makeRecord({ deviceKeyId: asDeviceKeyId('devkey_transition_001') });
    await deviceKeyStore.enrollKey(record);
    await deviceKeyStore.transitionState(record.deviceKeyId, DeviceKeyState.RETIRING);
    const updated = await deviceKeyStore.getKey(record.deviceKeyId);
    expect(updated?.state).toBe(DeviceKeyState.RETIRING);
  });

  // ============================================================
  // Test 25-27: DeviceKeyStore Invalid Transitions
  // ============================================================

  it('25. transitionState rejects invalid ACTIVE -> ACTIVE', async () => {
    const record = makeRecord({ deviceKeyId: asDeviceKeyId('devkey_invalid_001') });
    await deviceKeyStore.enrollKey(record);
    await expect(deviceKeyStore.transitionState(record.deviceKeyId, DeviceKeyState.ACTIVE)).rejects.toThrow('Invalid state transition');
  });

  it('26. transitionState rejects REVOKED -> ACTIVE', async () => {
    const record = makeRecord({ deviceKeyId: asDeviceKeyId('devkey_invalid_002') });
    await deviceKeyStore.enrollKey(record);
    await deviceKeyStore.transitionState(record.deviceKeyId, DeviceKeyState.REVOKED, 'test');
    await expect(deviceKeyStore.transitionState(record.deviceKeyId, DeviceKeyState.ACTIVE)).rejects.toThrow('Invalid state transition');
  });

  it('27. transitionState rejects LOST -> RETIRING', async () => {
    const record = makeRecord({ deviceKeyId: asDeviceKeyId('devkey_invalid_003') });
    await deviceKeyStore.enrollKey(record);
    await deviceKeyStore.transitionState(record.deviceKeyId, DeviceKeyState.LOST);
    await expect(deviceKeyStore.transitionState(record.deviceKeyId, DeviceKeyState.RETIRING)).rejects.toThrow('Invalid state transition');
  });

  // ============================================================
  // Test 28-32: Key Rotation Model
  // ============================================================

  const activeKey: DeviceKeyRecord = {
    deviceKeyId: asDeviceKeyId('devkey_rotation_active'),
    publicKeyJwk: { kty: 'OKP', crv: 'Ed25519', x: 'active', alg: 'EdDSA' },
    state: DeviceKeyState.ACTIVE,
    enrolledAt: 1000,
  };

  it('28. createKeyRotationState initializes with active key', () => {
    const state = createKeyRotationState(activeKey);
    expect(state.activeKey.deviceKeyId).toBe(activeKey.deviceKeyId);
    expect(state.retiredKeys).toHaveLength(0);
    expect(state.revokedKeyIds).toHaveLength(0);
    expect(state.rotationCount).toBe(0);
  });

  it('29. createKeyRotationState rejects non-ACTIVE key', () => {
    expect(() => createKeyRotationState({ ...activeKey, state: DeviceKeyState.RETIRING })).toThrow('must be ACTIVE');
  });

  it('30. rotateKey retires active and adds new active', () => {
    const state = createKeyRotationState(activeKey);
    const newKey: DeviceKeyRecord = {
      ...activeKey,
      deviceKeyId: asDeviceKeyId('devkey_rotation_new'),
      enrolledAt: 2000,
    };
    const { newState, retiredKey } = rotateKey(state, newKey);
    expect(newState.activeKey.deviceKeyId).toBe(newKey.deviceKeyId);
    expect(newState.retiredKeys).toHaveLength(1);
    expect(retiredKey.state).toBe(DeviceKeyState.RETIRING);
    expect(newState.rotationCount).toBe(1);
  });

  it('31. revokeKey marks active key revoked', () => {
    const state = createKeyRotationState(activeKey);
    const revoked = revokeKey(state, activeKey.deviceKeyId, 'compromised');
    expect(revoked.activeKey.state).toBe(DeviceKeyState.REVOKED);
    expect(revoked.revokedKeyIds).toContain(activeKey.deviceKeyId);
    expect(isKeyRevoked(revoked, activeKey.deviceKeyId)).toBe(true);
  });

  it('32. getVerifiableKeys returns active + retired (not revoked/lost)', () => {
    let state = createKeyRotationState(activeKey);
    const key2: DeviceKeyRecord = { ...activeKey, deviceKeyId: asDeviceKeyId('devkey_rot_2'), enrolledAt: 2000 };
    const key3: DeviceKeyRecord = { ...activeKey, deviceKeyId: asDeviceKeyId('devkey_rot_3'), enrolledAt: 3000 };
    state = rotateKey(state, key2).newState;
    state = rotateKey(state, key3).newState;
    state = revokeKey(state, key2.deviceKeyId, 'expired');
    const verifiable = getVerifiableKeys(state);
    expect(verifiable).toHaveLength(2); // active (key3) + retired (key1)
    expect(verifiable.map(k => k.deviceKeyId)).toContain(activeKey.deviceKeyId);
    expect(verifiable.map(k => k.deviceKeyId)).toContain(key3.deviceKeyId);
    expect(verifiable.map(k => k.deviceKeyId)).not.toContain(key2.deviceKeyId);
  });
});
