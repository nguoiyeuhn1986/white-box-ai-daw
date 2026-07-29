/**
 * Phase 13.3 — Server-owned device trust registry contracts.
 *
 * Authentication owns account/actor identity. The device registry stores only
 * public key material and lifecycle metadata; private keys never cross this
 * boundary.
 */

import type {
  CollaborationActorId,
  CollaborationOperation,
} from "@/lib/collaboration";
import type {
  DeviceEnrollmentId,
  DeviceKeyId,
  DeviceKeyState,
  SignedOperationEnvelope,
} from "@/lib/collaboration/deviceTrust";
import type { SignedClientOperation } from "@/lib/collaboration/deviceTrust";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAccountId,
} from "../types";

export type DeviceEnrollmentChallenge = Readonly<{
  enrollmentId: DeviceEnrollmentId;
  accountId: CollaborationAccountId;
  actorId: CollaborationActorId;
  deviceKeyId: DeviceKeyId;
  nonce: string;
  issuedAtUnixMs: number;
  expiresAtUnixMs: number;
  consumedAtUnixMs?: number;
}>;

export type DurableDeviceKeyRecord = Readonly<{
  enrollmentId: DeviceEnrollmentId;
  deviceKeyId: DeviceKeyId;
  accountId: CollaborationAccountId;
  actorId: CollaborationActorId;
  publicKeyJwk: Readonly<JsonWebKey>;
  publicKeyFingerprint: string;
  state: DeviceKeyState;
  enrolledAtUnixMs: number;
  updatedAtUnixMs: number;
  retiredAtUnixMs?: number;
  revokedAtUnixMs?: number;
  lostAtUnixMs?: number;
  revocationCutoffClientSequence?: number;
  revocationReason?: string;
}>;

export type FinalizeDeviceEnrollmentInput = Readonly<{
  challenge: DeviceEnrollmentChallenge;
  record: DurableDeviceKeyRecord;
  consumedAtUnixMs: number;
}>;

export type FinalizeDeviceEnrollmentOutcome =
  | "created"
  | "challenge-missing"
  | "challenge-consumed"
  | "challenge-expired"
  | "challenge-mismatch"
  | "device-key-exists";

export type UpdateDeviceKeyOutcome =
  | "updated"
  | "device-key-missing"
  | "binding-mismatch"
  | "state-conflict";

export interface DeviceTrustRegistryRepository {
  createChallenge(
    challenge: DeviceEnrollmentChallenge
  ): Promise<DeviceEnrollmentChallenge>;
  getChallenge(
    enrollmentId: DeviceEnrollmentId
  ): Promise<DeviceEnrollmentChallenge | undefined>;
  finalizeEnrollment(
    input: FinalizeDeviceEnrollmentInput
  ): Promise<FinalizeDeviceEnrollmentOutcome>;
  getDeviceKey(
    deviceKeyId: DeviceKeyId
  ): Promise<DurableDeviceKeyRecord | undefined>;
  listDeviceKeys(
    accountId: CollaborationAccountId,
    actorId: CollaborationActorId
  ): Promise<readonly DurableDeviceKeyRecord[]>;
  updateDeviceKey(
    expectedState: DeviceKeyState,
    record: DurableDeviceKeyRecord
  ): Promise<UpdateDeviceKeyOutcome>;
}

export type DeviceTrustRegistryErrorCode =
  | "CHALLENGE_INVALID"
  | "CHALLENGE_EXPIRED"
  | "CHALLENGE_CONSUMED"
  | "PRINCIPAL_MISMATCH"
  | "PUBLIC_KEY_INVALID"
  | "ENROLLMENT_PROOF_INVALID"
  | "DEVICE_KEY_EXISTS"
  | "DEVICE_KEY_NOT_FOUND"
  | "DEVICE_KEY_STATE_INVALID"
  | "DEVICE_KEY_STATE_CONFLICT";

export class DeviceTrustRegistryError extends Error {
  readonly code: DeviceTrustRegistryErrorCode;

  constructor(code: DeviceTrustRegistryErrorCode, message: string) {
    super(message);
    this.name = "DeviceTrustRegistryError";
    this.code = code;
  }
}

export type IssueDeviceEnrollmentChallengeInput = Readonly<{
  principal: AuthenticatedCollaborationPrincipal;
  deviceKeyId: DeviceKeyId;
  nowUnixMs: number;
  ttlMs?: number;
}>;

export type CompleteDeviceEnrollmentInput = Readonly<{
  principal: AuthenticatedCollaborationPrincipal;
  enrollmentId: DeviceEnrollmentId;
  deviceKeyId: DeviceKeyId;
  publicKeyJwk: Readonly<JsonWebKey>;
  proofSignature: string;
  nowUnixMs: number;
}>;

export type TransitionDeviceKeyInput = Readonly<{
  principal: AuthenticatedCollaborationPrincipal;
  deviceKeyId: DeviceKeyId;
  nextState: DeviceKeyState;
  nowUnixMs: number;
  revocationCutoffClientSequence?: number;
  reason?: string;
}>;

export type DeviceOperationVerificationCode =
  | "VERIFIED"
  | "ENVELOPE_INVALID"
  | "DEVICE_KEY_UNKNOWN"
  | "DEVICE_BINDING_MISMATCH"
  | "DEVICE_KEY_REVOKED"
  | "DEVICE_KEY_LOST"
  | "SIGNATURE_INVALID";

export type DeviceOperationVerificationResult =
  | Readonly<{
      ok: true;
      code: "VERIFIED";
      deviceKey: DurableDeviceKeyRecord;
    }>
  | Readonly<{
      ok: false;
      code: Exclude<DeviceOperationVerificationCode, "VERIFIED">;
      message: string;
    }>;

export type VerifyRegisteredDeviceOperationInput = Readonly<{
  signedOperation: SignedClientOperation;
  operation: CollaborationOperation;
}>;

export type DeviceEnrollmentProofFields = Readonly<{
  enrollmentId: DeviceEnrollmentId;
  accountId: CollaborationAccountId;
  actorId: CollaborationActorId;
  deviceKeyId: DeviceKeyId;
  nonce: string;
  issuedAtUnixMs: number;
  expiresAtUnixMs: number;
  publicKeyFingerprint: string;
}>;

export type SignedEnvelopeBindings = Pick<
  SignedOperationEnvelope,
  "accountId" | "actorId" | "deviceKeyId"
>;
