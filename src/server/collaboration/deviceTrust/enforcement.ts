/**
 * Phase 13.4 — Production enforcement for device-signed operations.
 *
 * The capability issued here is process-local, immutable, and registered in a
 * private WeakSet. A client-provided object (or boolean) can therefore never
 * authorize sequencing.
 */

import type {
  CollaborationOperation,
  CollaborationProjectId,
  CollaborationSessionId,
} from "@/lib/collaboration";
import type { SignedClientOperation } from "@/lib/collaboration/deviceTrust";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  DurableCollaborationAuditEvent,
} from "../types";
import type { DeviceTrustRegistryService } from "./registry";

export type DeviceTrustEnforcementErrorCode =
  | "DEVICE_SIGNATURE_REQUIRED"
  | "DEVICE_KEY_UNKNOWN"
  | "DEVICE_BINDING_MISMATCH"
  | "DEVICE_KEY_REVOKED"
  | "DEVICE_KEY_LOST"
  | "DEVICE_SIGNATURE_INVALID";

export type VerifiedDeviceOperation = Readonly<{
  accountId: string;
  actorId: string;
  deviceKeyId: string;
  projectId: string;
  sessionId: string;
  operationId: string;
  clientSequence: number;
  operationFingerprint: string;
  signatureVersion: 1;
}>;

export type DeviceTrustEnforcementResult =
  | Readonly<{ ok: true; value: VerifiedDeviceOperation }>
  | Readonly<{
      ok: false;
      error: Readonly<{
        code: DeviceTrustEnforcementErrorCode;
        retryable: false;
        operationId: string;
        message: string;
      }>;
    }>;

export type VerifyDeviceTrustedOperationInput = Readonly<{
  registry?: DeviceTrustRegistryService;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  operation: CollaborationOperation;
  signedOperation?: SignedClientOperation;
}>;

const issuedCapabilities = new WeakSet<object>();

function failure(
  code: DeviceTrustEnforcementErrorCode,
  operation: CollaborationOperation,
  message: string
): DeviceTrustEnforcementResult {
  return Object.freeze({
    ok: false,
    error: Object.freeze({
      code,
      retryable: false,
      operationId: String(operation.id),
      message,
    }),
  });
}

function bindingMatches(input: VerifyDeviceTrustedOperationInput): boolean {
  const envelope = input.signedOperation?.envelope;
  if (!envelope) return false;
  return (
    envelope.accountId === input.principal.accountId &&
    envelope.actorId === input.principal.actorId &&
    envelope.actorId === input.operation.actorId &&
    envelope.projectId === input.projectId &&
    envelope.projectId === input.operation.projectId &&
    envelope.sessionId === input.sessionId &&
    envelope.sessionId === input.operation.sessionId &&
    envelope.operationId === input.operation.id &&
    envelope.clientSequence === input.operation.clientSequence &&
    envelope.payloadFingerprint === input.operation.contentFingerprint
  );
}

function issueCapability(
  input: VerifyDeviceTrustedOperationInput & {
    signedOperation: SignedClientOperation;
  }
): VerifiedDeviceOperation {
  const envelope = input.signedOperation.envelope;
  const capability = Object.freeze({
    accountId: String(envelope.accountId),
    actorId: String(envelope.actorId),
    deviceKeyId: String(envelope.deviceKeyId),
    projectId: String(envelope.projectId),
    sessionId: String(envelope.sessionId),
    operationId: String(envelope.operationId),
    clientSequence: envelope.clientSequence,
    operationFingerprint: String(envelope.payloadFingerprint),
    signatureVersion: 1 as const,
  });
  issuedCapabilities.add(capability);
  return capability;
}

export async function verifyDeviceTrustedOperation(
  input: VerifyDeviceTrustedOperationInput
): Promise<DeviceTrustEnforcementResult> {
  if (!input.signedOperation) {
    return failure(
      "DEVICE_SIGNATURE_REQUIRED",
      input.operation,
      "A registered device signature is required"
    );
  }
  if (
    input.signedOperation.envelope.signatureVersion !== 1 ||
    typeof input.signedOperation.signature !== "string" ||
    input.signedOperation.signature.length === 0
  ) {
    return failure(
      "DEVICE_SIGNATURE_INVALID",
      input.operation,
      "Operation signature version or encoding is invalid"
    );
  }
  if (!bindingMatches(input)) {
    return failure(
      "DEVICE_BINDING_MISMATCH",
      input.operation,
      "Signed operation binding does not match the authenticated request"
    );
  }
  if (!input.registry) {
    return failure(
      "DEVICE_KEY_UNKNOWN",
      input.operation,
      "Device trust registry is unavailable for this key"
    );
  }

  const verified = await input.registry.verifyOperation({
    signedOperation: input.signedOperation,
    operation: input.operation,
  });
  if (!verified.ok) {
    const code: DeviceTrustEnforcementErrorCode =
      verified.code === "DEVICE_KEY_UNKNOWN" ||
      verified.code === "DEVICE_BINDING_MISMATCH" ||
      verified.code === "DEVICE_KEY_REVOKED" ||
      verified.code === "DEVICE_KEY_LOST"
        ? verified.code
        : "DEVICE_SIGNATURE_INVALID";
    return failure(code, input.operation, verified.message);
  }

  return Object.freeze({
    ok: true,
    value: issueCapability({
      ...input,
      signedOperation: input.signedOperation,
    }),
  });
}

export function isVerifiedDeviceOperationFor(
  capability: unknown,
  principal: AuthenticatedCollaborationPrincipal,
  operation: CollaborationOperation
): capability is VerifiedDeviceOperation {
  if (
    typeof capability !== "object" ||
    capability === null ||
    !issuedCapabilities.has(capability)
  ) {
    return false;
  }
  const verified = capability as VerifiedDeviceOperation;
  return (
    Object.isFrozen(verified) &&
    verified.accountId === principal.accountId &&
    verified.actorId === principal.actorId &&
    verified.actorId === operation.actorId &&
    verified.projectId === operation.projectId &&
    verified.sessionId === operation.sessionId &&
    verified.operationId === operation.id &&
    verified.clientSequence === operation.clientSequence &&
    verified.operationFingerprint === operation.contentFingerprint &&
    verified.signatureVersion === 1
  );
}

export function createDeviceTrustRejectionAudit(input: {
  id: CollaborationAuditEventId;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  operation: CollaborationOperation;
  code: DeviceTrustEnforcementErrorCode;
  nowUnixMs: number;
}): DurableCollaborationAuditEvent {
  return Object.freeze({
    id: input.id,
    projectId: input.projectId,
    actorAccountId: input.principal.accountId,
    action: "operation.rejected",
    occurredAtUnixMs: input.nowUnixMs,
    targetId: String(input.operation.id),
    metadata: Object.freeze({
      code: input.code,
      clientSequence: input.operation.clientSequence,
    }),
  });
}
