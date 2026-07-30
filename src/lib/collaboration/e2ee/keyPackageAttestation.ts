import type {
  CollaborationActorId,
  CollaborationProjectId,
} from "../types";
import {
  DeviceKeyState,
  type DeviceKeyId,
  type WebCryptoSigner,
} from "../deviceTrust";
import {
  MLS_CIPHER_SUITE_ID,
  MLS_PROTOCOL_VERSION,
  asMlsCredentialFingerprint,
  asMlsKeyPackageFingerprint,
  asMlsKeyPackageRef,
  type MlsCredentialFingerprint,
  type MlsKeyPackageFingerprint,
  type MlsKeyPackageRef,
} from "./types";
import {
  computeMlsCredentialFingerprint,
  computeMlsKeyPackageFingerprint,
  type IssuedMlsDeviceCredential,
} from "./deviceCredential";

export const DEVICE_KEY_PACKAGE_ATTESTATION_VERSION = 1 as const;

export type DeviceKeyPackageAttestationPayload = Readonly<{
  accountId: string;
  actorId: CollaborationActorId;
  deviceKeyId: DeviceKeyId;
  projectId: CollaborationProjectId;
  protocolVersion: typeof MLS_PROTOCOL_VERSION;
  cipherSuiteId: typeof MLS_CIPHER_SUITE_ID;
  credentialFingerprint: MlsCredentialFingerprint;
  keyPackageReference: MlsKeyPackageRef;
  keyPackageFingerprint: MlsKeyPackageFingerprint;
  issuedAt: number;
  expiresAt: number;
  attestationVersion: typeof DEVICE_KEY_PACKAGE_ATTESTATION_VERSION;
}>;

export type DeviceKeyPackageAttestation =
  DeviceKeyPackageAttestationPayload &
    Readonly<{
      signature: string;
    }>;

export type DeviceKeyPackageAttestationValidationCode =
  | "ATTESTATION_VERSION_UNSUPPORTED"
  | "MLS_PROTOCOL_VERSION_UNSUPPORTED"
  | "MLS_CIPHER_SUITE_UNSUPPORTED"
  | "ATTESTATION_NOT_YET_VALID"
  | "ATTESTATION_EXPIRED"
  | "DEVICE_KEY_REVOKED"
  | "DEVICE_KEY_LOST"
  | "ACCOUNT_BINDING_MISMATCH"
  | "ACTOR_BINDING_MISMATCH"
  | "DEVICE_BINDING_MISMATCH"
  | "PROJECT_BINDING_MISMATCH"
  | "KEY_PACKAGE_REFERENCE_INVALID"
  | "CREDENTIAL_FINGERPRINT_INVALID"
  | "KEY_PACKAGE_FINGERPRINT_INVALID"
  | "CREDENTIAL_FINGERPRINT_MISMATCH"
  | "KEY_PACKAGE_FINGERPRINT_MISMATCH"
  | "DEVICE_TRUST_SIGNATURE_INVALID";

export type DeviceKeyPackageAttestationValidation = Readonly<{
  valid: boolean;
  codes: readonly DeviceKeyPackageAttestationValidationCode[];
}>;

const CANONICAL_ATTESTATION_FIELDS = [
  "accountId",
  "actorId",
  "attestationVersion",
  "cipherSuiteId",
  "credentialFingerprint",
  "deviceKeyId",
  "expiresAt",
  "issuedAt",
  "keyPackageFingerprint",
  "keyPackageReference",
  "projectId",
  "protocolVersion",
] as const;

function assertSafeTimestamp(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative safe integer`);
  }
}

function freezeAttestation(
  payload: DeviceKeyPackageAttestationPayload,
  signature: string
): DeviceKeyPackageAttestation {
  return Object.freeze({ ...payload, signature });
}

function appendCode(
  codes: DeviceKeyPackageAttestationValidationCode[],
  condition: boolean,
  code: DeviceKeyPackageAttestationValidationCode
): void {
  if (condition) {
    codes.push(code);
  }
}

export function createCanonicalDeviceKeyPackageAttestationPayload(
  payload: DeviceKeyPackageAttestationPayload
): Uint8Array {
  const canonical: Record<string, unknown> = {};
  for (const field of CANONICAL_ATTESTATION_FIELDS) {
    canonical[field] = payload[field];
  }
  return new TextEncoder().encode(
    JSON.stringify(canonical, Object.keys(canonical).sort())
  );
}

export async function createDeviceKeyPackageAttestation(input: {
  accountId: string;
  actorId: CollaborationActorId;
  deviceKeyId: DeviceKeyId;
  projectId: CollaborationProjectId;
  credential: IssuedMlsDeviceCredential;
  deviceState: DeviceKeyState;
  signer: WebCryptoSigner;
  issuedAt: number;
  expiresAt: number;
}): Promise<DeviceKeyPackageAttestation> {
  if (input.deviceState !== DeviceKeyState.ACTIVE) {
    throw new Error(
      `MLS_KEY_PACKAGE_ISSUANCE_FORBIDDEN: ${input.deviceState}`
    );
  }
  if (input.signer.deviceKeyId !== input.deviceKeyId) {
    throw new TypeError("deviceKeyId does not match Device Trust signer");
  }
  if (!input.accountId) {
    throw new TypeError("accountId is required");
  }
  assertSafeTimestamp(input.issuedAt, "issuedAt");
  assertSafeTimestamp(input.expiresAt, "expiresAt");
  if (input.expiresAt <= input.issuedAt) {
    throw new TypeError("expiresAt must be greater than issuedAt");
  }
  if (
    input.credential.protocolVersion !== MLS_PROTOCOL_VERSION ||
    input.credential.cipherSuiteId !== MLS_CIPHER_SUITE_ID
  ) {
    throw new Error("MLS_CREDENTIAL_PROTOCOL_CONTRACT_MISMATCH");
  }

  const payload: DeviceKeyPackageAttestationPayload = Object.freeze({
    accountId: input.accountId,
    actorId: input.actorId,
    deviceKeyId: input.deviceKeyId,
    projectId: input.projectId,
    protocolVersion: MLS_PROTOCOL_VERSION,
    cipherSuiteId: MLS_CIPHER_SUITE_ID,
    credentialFingerprint: input.credential.credentialFingerprint,
    keyPackageReference: input.credential.keyPackage.reference,
    keyPackageFingerprint: input.credential.keyPackageFingerprint,
    issuedAt: input.issuedAt,
    expiresAt: input.expiresAt,
    attestationVersion: DEVICE_KEY_PACKAGE_ATTESTATION_VERSION,
  });
  const signature = await input.signer.signCanonicalPayload({
    payload: createCanonicalDeviceKeyPackageAttestationPayload(payload),
    keyState: input.deviceState,
  });
  return freezeAttestation(payload, signature);
}

export async function validateDeviceKeyPackageAttestation(input: {
  attestation: DeviceKeyPackageAttestation;
  credential: IssuedMlsDeviceCredential;
  expected: Readonly<{
    accountId: string;
    actorId: CollaborationActorId;
    deviceKeyId: DeviceKeyId;
    projectId: CollaborationProjectId;
  }>;
  deviceState: DeviceKeyState;
  verifier: WebCryptoSigner;
  publicKeyJwk?: Readonly<JsonWebKey>;
  now: number;
}): Promise<DeviceKeyPackageAttestationValidation> {
  const { attestation } = input;
  const codes: DeviceKeyPackageAttestationValidationCode[] = [];
  appendCode(
    codes,
    attestation.attestationVersion !== DEVICE_KEY_PACKAGE_ATTESTATION_VERSION,
    "ATTESTATION_VERSION_UNSUPPORTED"
  );
  appendCode(
    codes,
    attestation.protocolVersion !== MLS_PROTOCOL_VERSION,
    "MLS_PROTOCOL_VERSION_UNSUPPORTED"
  );
  appendCode(
    codes,
    attestation.cipherSuiteId !== MLS_CIPHER_SUITE_ID,
    "MLS_CIPHER_SUITE_UNSUPPORTED"
  );
  appendCode(
    codes,
    input.now < attestation.issuedAt,
    "ATTESTATION_NOT_YET_VALID"
  );
  appendCode(
    codes,
    input.now >= attestation.expiresAt,
    "ATTESTATION_EXPIRED"
  );
  appendCode(
    codes,
    input.deviceState === DeviceKeyState.REVOKED,
    "DEVICE_KEY_REVOKED"
  );
  appendCode(
    codes,
    input.deviceState === DeviceKeyState.LOST,
    "DEVICE_KEY_LOST"
  );
  appendCode(
    codes,
    attestation.accountId !== input.expected.accountId,
    "ACCOUNT_BINDING_MISMATCH"
  );
  appendCode(
    codes,
    attestation.actorId !== input.expected.actorId,
    "ACTOR_BINDING_MISMATCH"
  );
  appendCode(
    codes,
    attestation.deviceKeyId !== input.expected.deviceKeyId,
    "DEVICE_BINDING_MISMATCH"
  );
  appendCode(
    codes,
    attestation.projectId !== input.expected.projectId,
    "PROJECT_BINDING_MISMATCH"
  );

  try {
    asMlsKeyPackageRef(attestation.keyPackageReference);
  } catch {
    codes.push("KEY_PACKAGE_REFERENCE_INVALID");
  }
  try {
    asMlsCredentialFingerprint(attestation.credentialFingerprint);
  } catch {
    codes.push("CREDENTIAL_FINGERPRINT_INVALID");
  }
  try {
    asMlsKeyPackageFingerprint(attestation.keyPackageFingerprint);
  } catch {
    codes.push("KEY_PACKAGE_FINGERPRINT_INVALID");
  }

  const computedCredentialFingerprint =
    await computeMlsCredentialFingerprint({
      publicCredential:
        input.credential.publicCredential.toUint8Array(),
      signaturePublicKey:
        input.credential.signaturePublicKey.toUint8Array(),
    });
  const computedKeyPackageFingerprint =
    await computeMlsKeyPackageFingerprint(
      input.credential.keyPackage.encoded.toUint8Array()
    );
  appendCode(
    codes,
    attestation.credentialFingerprint !== computedCredentialFingerprint,
    "CREDENTIAL_FINGERPRINT_MISMATCH"
  );
  appendCode(
    codes,
    attestation.keyPackageFingerprint !== computedKeyPackageFingerprint,
    "KEY_PACKAGE_FINGERPRINT_MISMATCH"
  );

  const payload: DeviceKeyPackageAttestationPayload = {
    accountId: attestation.accountId,
    actorId: attestation.actorId,
    deviceKeyId: attestation.deviceKeyId,
    projectId: attestation.projectId,
    protocolVersion: attestation.protocolVersion,
    cipherSuiteId: attestation.cipherSuiteId,
    credentialFingerprint: attestation.credentialFingerprint,
    keyPackageReference: attestation.keyPackageReference,
    keyPackageFingerprint: attestation.keyPackageFingerprint,
    issuedAt: attestation.issuedAt,
    expiresAt: attestation.expiresAt,
    attestationVersion: attestation.attestationVersion,
  };
  const signatureValid = await input.verifier.verifyCanonicalPayload({
    payload: createCanonicalDeviceKeyPackageAttestationPayload(payload),
    signature: attestation.signature,
    publicKeyJwk: input.publicKeyJwk,
  });
  appendCode(
    codes,
    !signatureValid,
    "DEVICE_TRUST_SIGNATURE_INVALID"
  );
  const frozenCodes = Object.freeze([...new Set(codes)]);
  return Object.freeze({
    valid: frozenCodes.length === 0,
    codes: frozenCodes,
  });
}
