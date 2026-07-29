/**
 * Phase 13.3 — Challenge enrollment and server-owned device key lifecycle.
 */

import {
  assertEnvelopeMatchesOperation,
  asDeviceEnrollmentId,
  DeviceKeyState,
  isValidTransition,
  type DeviceEnrollmentId,
  type DeviceKeyId,
} from "@/lib/collaboration/deviceTrust";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAccountId,
} from "../types";
import {
  assertEd25519PublicKeyJwk,
  computeDevicePublicKeyFingerprint,
  copyDevicePublicKeyJwk,
  verifyDeviceEnrollmentProof,
  verifySignedClientOperation,
} from "./cryptography";
import {
  DeviceTrustRegistryError,
  type CompleteDeviceEnrollmentInput,
  type DeviceEnrollmentChallenge,
  type DeviceOperationVerificationResult,
  type DeviceTrustRegistryRepository,
  type DurableDeviceKeyRecord,
  type FinalizeDeviceEnrollmentInput,
  type IssueDeviceEnrollmentChallengeInput,
  type TransitionDeviceKeyInput,
  type UpdateDeviceKeyOutcome,
  type VerifyRegisteredDeviceOperationInput,
} from "./types";

export const DEFAULT_DEVICE_ENROLLMENT_CHALLENGE_TTL_MS = 5 * 60 * 1_000;

function assertSafeInteger(value: number, label: string, minimum = 0): void {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new TypeError(`${label} must be a safe integer >= ${minimum}`);
  }
}

function copyChallenge(
  challenge: DeviceEnrollmentChallenge
): DeviceEnrollmentChallenge {
  return Object.freeze({ ...challenge });
}

function copyDeviceKey(
  record: DurableDeviceKeyRecord
): DurableDeviceKeyRecord {
  return Object.freeze({
    ...record,
    publicKeyJwk: copyDevicePublicKeyJwk(record.publicKeyJwk),
  });
}

function sameChallenge(
  left: DeviceEnrollmentChallenge,
  right: DeviceEnrollmentChallenge
): boolean {
  return (
    left.enrollmentId === right.enrollmentId &&
    left.accountId === right.accountId &&
    left.actorId === right.actorId &&
    left.deviceKeyId === right.deviceKeyId &&
    left.nonce === right.nonce &&
    left.issuedAtUnixMs === right.issuedAtUnixMs &&
    left.expiresAtUnixMs === right.expiresAtUnixMs
  );
}

function bindingMatches(
  principal: AuthenticatedCollaborationPrincipal,
  accountId: CollaborationAccountId,
  actorId: string
): boolean {
  return principal.accountId === accountId && principal.actorId === actorId;
}

export function createInMemoryDeviceTrustRegistryRepository(): DeviceTrustRegistryRepository {
  const challenges = new Map<DeviceEnrollmentId, DeviceEnrollmentChallenge>();
  const deviceKeys = new Map<DeviceKeyId, DurableDeviceKeyRecord>();

  return {
    async createChallenge(challenge) {
      if (challenges.has(challenge.enrollmentId)) {
        throw new DeviceTrustRegistryError(
          "CHALLENGE_INVALID",
          "Enrollment challenge already exists"
        );
      }
      const stored = copyChallenge(challenge);
      challenges.set(stored.enrollmentId, stored);
      return copyChallenge(stored);
    },

    async getChallenge(enrollmentId) {
      const challenge = challenges.get(enrollmentId);
      return challenge ? copyChallenge(challenge) : undefined;
    },

    async finalizeEnrollment(input: FinalizeDeviceEnrollmentInput) {
      const stored = challenges.get(input.challenge.enrollmentId);
      if (!stored) return "challenge-missing";
      if (stored.consumedAtUnixMs !== undefined) return "challenge-consumed";
      if (input.consumedAtUnixMs >= stored.expiresAtUnixMs) {
        return "challenge-expired";
      }
      if (
        !sameChallenge(stored, input.challenge) ||
        stored.accountId !== input.record.accountId ||
        stored.actorId !== input.record.actorId ||
        stored.deviceKeyId !== input.record.deviceKeyId ||
        stored.enrollmentId !== input.record.enrollmentId
      ) {
        return "challenge-mismatch";
      }
      if (deviceKeys.has(input.record.deviceKeyId)) return "device-key-exists";

      challenges.set(
        stored.enrollmentId,
        copyChallenge({
          ...stored,
          consumedAtUnixMs: input.consumedAtUnixMs,
        })
      );
      deviceKeys.set(input.record.deviceKeyId, copyDeviceKey(input.record));
      return "created";
    },

    async getDeviceKey(deviceKeyId) {
      const record = deviceKeys.get(deviceKeyId);
      return record ? copyDeviceKey(record) : undefined;
    },

    async listDeviceKeys(accountId, actorId) {
      return Object.freeze(
        [...deviceKeys.values()]
          .filter(
            (record) =>
              record.accountId === accountId && record.actorId === actorId
          )
          .sort((left, right) => {
            const enrolledOrder =
              left.enrolledAtUnixMs - right.enrolledAtUnixMs;
            return enrolledOrder || left.deviceKeyId.localeCompare(right.deviceKeyId);
          })
          .map(copyDeviceKey)
      );
    },

    async updateDeviceKey(expectedState, record) {
      const stored = deviceKeys.get(record.deviceKeyId);
      if (!stored) return "device-key-missing";
      if (
        stored.accountId !== record.accountId ||
        stored.actorId !== record.actorId ||
        stored.enrollmentId !== record.enrollmentId
      ) {
        return "binding-mismatch";
      }
      if (stored.state !== expectedState) return "state-conflict";
      deviceKeys.set(record.deviceKeyId, copyDeviceKey(record));
      return "updated";
    },
  };
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis
    .btoa(binary)
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/u, "");
}

export type DeviceTrustRegistryServiceOptions = Readonly<{
  repository: DeviceTrustRegistryRepository;
  subtle?: SubtleCrypto;
  challengeTtlMs?: number;
  createEnrollmentId?: () => DeviceEnrollmentId;
  createNonce?: () => string;
}>;

export type DeviceTrustRegistryService = Readonly<{
  issueEnrollmentChallenge(
    input: IssueDeviceEnrollmentChallengeInput
  ): Promise<DeviceEnrollmentChallenge>;
  completeEnrollment(
    input: CompleteDeviceEnrollmentInput
  ): Promise<DurableDeviceKeyRecord>;
  getDeviceKey(
    deviceKeyId: DeviceKeyId
  ): Promise<DurableDeviceKeyRecord | undefined>;
  listDeviceKeys(
    principal: AuthenticatedCollaborationPrincipal
  ): Promise<readonly DurableDeviceKeyRecord[]>;
  transitionDeviceKey(
    input: TransitionDeviceKeyInput
  ): Promise<DurableDeviceKeyRecord>;
  verifyOperation(
    input: VerifyRegisteredDeviceOperationInput
  ): Promise<DeviceOperationVerificationResult>;
}>;

function errorForFinalizeOutcome(
  outcome: Exclude<
    Awaited<ReturnType<DeviceTrustRegistryRepository["finalizeEnrollment"]>>,
    "created"
  >
): DeviceTrustRegistryError {
  switch (outcome) {
    case "challenge-consumed":
      return new DeviceTrustRegistryError(
        "CHALLENGE_CONSUMED",
        "Enrollment challenge was already consumed"
      );
    case "challenge-expired":
      return new DeviceTrustRegistryError(
        "CHALLENGE_EXPIRED",
        "Enrollment challenge expired"
      );
    case "device-key-exists":
      return new DeviceTrustRegistryError(
        "DEVICE_KEY_EXISTS",
        "Device key is already enrolled"
      );
    case "challenge-mismatch":
      return new DeviceTrustRegistryError(
        "PRINCIPAL_MISMATCH",
        "Enrollment challenge binding changed"
      );
    case "challenge-missing":
      return new DeviceTrustRegistryError(
        "CHALLENGE_INVALID",
        "Enrollment challenge was not found"
      );
  }
}

function errorForUpdateOutcome(
  outcome: Exclude<UpdateDeviceKeyOutcome, "updated">
): DeviceTrustRegistryError {
  if (outcome === "device-key-missing") {
    return new DeviceTrustRegistryError(
      "DEVICE_KEY_NOT_FOUND",
      "Device key was not found"
    );
  }
  if (outcome === "binding-mismatch") {
    return new DeviceTrustRegistryError(
      "PRINCIPAL_MISMATCH",
      "Device key binding changed"
    );
  }
  return new DeviceTrustRegistryError(
    "DEVICE_KEY_STATE_CONFLICT",
    "Device key state changed concurrently"
  );
}

function validateTransitionInput(input: TransitionDeviceKeyInput): void {
  assertSafeInteger(input.nowUnixMs, "nowUnixMs");
  if (
    input.revocationCutoffClientSequence !== undefined &&
    input.nextState !== DeviceKeyState.REVOKED &&
    input.nextState !== DeviceKeyState.LOST
  ) {
    throw new DeviceTrustRegistryError(
      "DEVICE_KEY_STATE_INVALID",
      "Only terminal states may define a revocation cutoff"
    );
  }
  if (
    input.nextState === DeviceKeyState.REVOKED ||
    input.nextState === DeviceKeyState.LOST
  ) {
    if (input.revocationCutoffClientSequence === undefined) {
      throw new DeviceTrustRegistryError(
        "DEVICE_KEY_STATE_INVALID",
        "Terminal state requires a revocation cutoff"
      );
    }
    assertSafeInteger(
      input.revocationCutoffClientSequence,
      "revocationCutoffClientSequence"
    );
  }
}

function transitionedRecord(
  current: DurableDeviceKeyRecord,
  input: TransitionDeviceKeyInput
): DurableDeviceKeyRecord {
  const common = {
    ...current,
    state: input.nextState,
    updatedAtUnixMs: input.nowUnixMs,
  };
  if (input.nextState === DeviceKeyState.RETIRING) {
    return copyDeviceKey({
      ...common,
      retiredAtUnixMs: input.nowUnixMs,
    });
  }
  if (input.nextState === DeviceKeyState.REVOKED) {
    return copyDeviceKey({
      ...common,
      revokedAtUnixMs: input.nowUnixMs,
      revocationCutoffClientSequence:
        input.revocationCutoffClientSequence,
      revocationReason: input.reason?.trim() || "revoked",
    });
  }
  if (input.nextState === DeviceKeyState.LOST) {
    return copyDeviceKey({
      ...common,
      lostAtUnixMs: input.nowUnixMs,
      revocationCutoffClientSequence:
        input.revocationCutoffClientSequence,
      revocationReason: input.reason?.trim() || "lost",
    });
  }
  throw new DeviceTrustRegistryError(
    "DEVICE_KEY_STATE_INVALID",
    "Transition to active is not supported"
  );
}

function terminalPolicyFailure(
  record: DurableDeviceKeyRecord,
  clientSequence: number
): DeviceOperationVerificationResult | undefined {
  if (
    record.state !== DeviceKeyState.REVOKED &&
    record.state !== DeviceKeyState.LOST
  ) {
    return undefined;
  }
  const cutoff = record.revocationCutoffClientSequence;
  if (cutoff !== undefined && clientSequence <= cutoff) return undefined;
  return Object.freeze({
    ok: false,
    code:
      record.state === DeviceKeyState.REVOKED
        ? "DEVICE_KEY_REVOKED"
        : "DEVICE_KEY_LOST",
    message: `Device key is ${record.state} for client sequence ${clientSequence}`,
  });
}

export function createDeviceTrustRegistryService(
  options: DeviceTrustRegistryServiceOptions
): DeviceTrustRegistryService {
  const subtle = options.subtle ?? globalThis.crypto.subtle;
  const ttlMs =
    options.challengeTtlMs ?? DEFAULT_DEVICE_ENROLLMENT_CHALLENGE_TTL_MS;
  assertSafeInteger(ttlMs, "challengeTtlMs", 1);
  const createEnrollmentId =
    options.createEnrollmentId ??
    (() => asDeviceEnrollmentId(`enroll_${randomBase64Url(18)}`));
  const createNonce = options.createNonce ?? (() => randomBase64Url(32));

  return Object.freeze({
    async issueEnrollmentChallenge(input) {
      assertSafeInteger(input.nowUnixMs, "nowUnixMs");
      const requestedTtl = input.ttlMs ?? ttlMs;
      assertSafeInteger(requestedTtl, "ttlMs", 1);
      if (input.nowUnixMs >= input.principal.expiresAtUnixMs) {
        throw new DeviceTrustRegistryError(
          "PRINCIPAL_MISMATCH",
          "Authenticated principal expired"
        );
      }
      const challenge = copyChallenge({
        enrollmentId: createEnrollmentId(),
        accountId: input.principal.accountId,
        actorId: input.principal.actorId,
        deviceKeyId: input.deviceKeyId,
        nonce: createNonce(),
        issuedAtUnixMs: input.nowUnixMs,
        expiresAtUnixMs: input.nowUnixMs + requestedTtl,
      });
      if (challenge.nonce.length < 16) {
        throw new DeviceTrustRegistryError(
          "CHALLENGE_INVALID",
          "Enrollment challenge nonce is too short"
        );
      }
      return options.repository.createChallenge(challenge);
    },

    async completeEnrollment(input) {
      assertSafeInteger(input.nowUnixMs, "nowUnixMs");
      if (input.nowUnixMs >= input.principal.expiresAtUnixMs) {
        throw new DeviceTrustRegistryError(
          "PRINCIPAL_MISMATCH",
          "Authenticated principal expired"
        );
      }
      const challenge = await options.repository.getChallenge(
        input.enrollmentId
      );
      if (!challenge) {
        throw new DeviceTrustRegistryError(
          "CHALLENGE_INVALID",
          "Enrollment challenge was not found"
        );
      }
      if (challenge.consumedAtUnixMs !== undefined) {
        throw new DeviceTrustRegistryError(
          "CHALLENGE_CONSUMED",
          "Enrollment challenge was already consumed"
        );
      }
      if (input.nowUnixMs >= challenge.expiresAtUnixMs) {
        throw new DeviceTrustRegistryError(
          "CHALLENGE_EXPIRED",
          "Enrollment challenge expired"
        );
      }
      if (
        !bindingMatches(
          input.principal,
          challenge.accountId,
          challenge.actorId
        ) ||
        challenge.deviceKeyId !== input.deviceKeyId
      ) {
        throw new DeviceTrustRegistryError(
          "PRINCIPAL_MISMATCH",
          "Enrollment challenge does not match principal and device"
        );
      }
      try {
        assertEd25519PublicKeyJwk(input.publicKeyJwk);
      } catch (error) {
        throw new DeviceTrustRegistryError(
          "PUBLIC_KEY_INVALID",
          error instanceof Error ? error.message : "Public key is invalid"
        );
      }
      const publicKeyFingerprint =
        await computeDevicePublicKeyFingerprint(input.publicKeyJwk, subtle);
      const proofIsValid = await verifyDeviceEnrollmentProof(
        input.publicKeyJwk,
        input.proofSignature,
        {
          enrollmentId: challenge.enrollmentId,
          accountId: challenge.accountId,
          actorId: challenge.actorId,
          deviceKeyId: challenge.deviceKeyId,
          nonce: challenge.nonce,
          issuedAtUnixMs: challenge.issuedAtUnixMs,
          expiresAtUnixMs: challenge.expiresAtUnixMs,
          publicKeyFingerprint,
        },
        subtle
      );
      if (!proofIsValid) {
        throw new DeviceTrustRegistryError(
          "ENROLLMENT_PROOF_INVALID",
          "Enrollment proof signature is invalid"
        );
      }
      const record = copyDeviceKey({
        enrollmentId: challenge.enrollmentId,
        deviceKeyId: challenge.deviceKeyId,
        accountId: challenge.accountId,
        actorId: challenge.actorId,
        publicKeyJwk: input.publicKeyJwk,
        publicKeyFingerprint,
        state: DeviceKeyState.ACTIVE,
        enrolledAtUnixMs: input.nowUnixMs,
        updatedAtUnixMs: input.nowUnixMs,
      });
      const outcome = await options.repository.finalizeEnrollment({
        challenge,
        record,
        consumedAtUnixMs: input.nowUnixMs,
      });
      if (outcome !== "created") throw errorForFinalizeOutcome(outcome);
      return record;
    },

    async getDeviceKey(deviceKeyId) {
      return options.repository.getDeviceKey(deviceKeyId);
    },

    async listDeviceKeys(principal) {
      return options.repository.listDeviceKeys(
        principal.accountId,
        principal.actorId
      );
    },

    async transitionDeviceKey(input) {
      validateTransitionInput(input);
      const current = await options.repository.getDeviceKey(input.deviceKeyId);
      if (!current) {
        throw new DeviceTrustRegistryError(
          "DEVICE_KEY_NOT_FOUND",
          "Device key was not found"
        );
      }
      if (
        !bindingMatches(input.principal, current.accountId, current.actorId)
      ) {
        throw new DeviceTrustRegistryError(
          "PRINCIPAL_MISMATCH",
          "Device key does not belong to authenticated principal"
        );
      }
      if (!isValidTransition(current.state, input.nextState)) {
        throw new DeviceTrustRegistryError(
          "DEVICE_KEY_STATE_INVALID",
          `Invalid device key transition ${current.state} -> ${input.nextState}`
        );
      }
      const next = transitionedRecord(current, input);
      const outcome = await options.repository.updateDeviceKey(
        current.state,
        next
      );
      if (outcome !== "updated") throw errorForUpdateOutcome(outcome);
      return next;
    },

    async verifyOperation(input) {
      const envelope = input.signedOperation.envelope;
      try {
        assertEnvelopeMatchesOperation(envelope, input.operation);
      } catch {
        return Object.freeze({
          ok: false,
          code: "ENVELOPE_INVALID",
          message: "Signed envelope does not match operation",
        });
      }
      const record = await options.repository.getDeviceKey(
        envelope.deviceKeyId
      );
      if (!record) {
        return Object.freeze({
          ok: false,
          code: "DEVICE_KEY_UNKNOWN",
          message: "Device key is not registered",
        });
      }
      if (
        envelope.accountId !== record.accountId ||
        envelope.actorId !== record.actorId ||
        envelope.deviceKeyId !== record.deviceKeyId
      ) {
        return Object.freeze({
          ok: false,
          code: "DEVICE_BINDING_MISMATCH",
          message: "Signed envelope does not match registered device binding",
        });
      }
      const terminalFailure = terminalPolicyFailure(
        record,
        envelope.clientSequence
      );
      if (terminalFailure) return terminalFailure;
      const signatureIsValid = await verifySignedClientOperation(
        input.signedOperation,
        input.operation,
        record.publicKeyJwk,
        subtle
      );
      if (!signatureIsValid) {
        return Object.freeze({
          ok: false,
          code: "SIGNATURE_INVALID",
          message: "Operation signature is invalid",
        });
      }
      return Object.freeze({
        ok: true,
        code: "VERIFIED",
        deviceKey: copyDeviceKey(record),
      });
    },
  });
}
