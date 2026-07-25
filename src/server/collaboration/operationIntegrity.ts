/**
 * Phase 10.4 — Durable operation integrity receipts and key rotation.
 *
 * Receipts are server-integrity signatures. They attest that the collaboration
 * server durably committed an operation in order; they are not end-user
 * signatures and must not be treated as client authorization evidence.
 */

import {
  collaborationFingerprint,
  stableJsonStringify,
  type CollaborationProjectId,
} from "@/lib/collaboration";
import type {
  DurableCollaborationOperation,
  DurableOperationIntegrityReceipt,
  DurableOperationIntegritySignedPayload,
  OperationIntegrityKeyState,
  OperationIntegrityPublicKeyRecord,
  OperationIntegrityVerificationResult,
  OperationIntegrityViolationCode,
} from "./types";

export const OPERATION_INTEGRITY_PURPOSE = "server-integrity" as const;

export const OPERATION_INTEGRITY_SERVER_SIGNATURE_DISCLAIMER =
  "Collaboration operation integrity receipts are server-integrity attestations. They are not end-user signatures." as const;

export const OPERATION_INTEGRITY_GENESIS_DIGEST =
  "coli_genesis_v1" as const;

export type OperationIntegrityKeyDescriptor = Readonly<{
  kid: string;
  state: OperationIntegrityKeyState;
}>;

type InternalOperationIntegrityKey = Readonly<{
  kid: string;
  state: OperationIntegrityKeyState;
  privateKey?: CryptoKey;
  publicKey: CryptoKey;
  createdAtUnixMs: number;
}>;

export type OperationIntegrityKeyRing = Readonly<{
  listKeys: () => readonly OperationIntegrityKeyDescriptor[];
  getActiveKeyId: () => string | null;
  rotateKey: (input: {
    kid: string;
    privateKey: CryptoKey;
    publicKey: CryptoKey;
    nowUnixMs: number;
  }) => Promise<void>;
  retireActiveKey: (input: { nowUnixMs: number }) => Promise<void>;
  revokeKey: (input: { kid: string; nowUnixMs: number }) => Promise<void>;
  getPublicKey: (kid: string) => CryptoKey | undefined;
  getKeyState: (kid: string) => OperationIntegrityKeyState | undefined;
}>;

export type OperationIntegrityService = Readonly<{
  keyRing: OperationIntegrityKeyRing;
  genesisDigest: typeof OPERATION_INTEGRITY_GENESIS_DIGEST;
  buildSignedPayload: (input: {
    operation: DurableCollaborationOperation;
    previousReceiptDigest: string;
  }) => DurableOperationIntegritySignedPayload;
  digestSignedPayload: (
    payload: DurableOperationIntegritySignedPayload
  ) => string;
  signCommitReceipt: (input: {
    operation: DurableCollaborationOperation;
    previousReceiptDigest: string;
  }) => Promise<DurableOperationIntegrityReceipt>;
  verifyReceipt: (
    receipt: DurableOperationIntegrityReceipt
  ) => Promise<OperationIntegrityVerificationResult>;
  verifyChain: (input: {
    projectId: CollaborationProjectId;
    receipts: readonly DurableOperationIntegrityReceipt[];
  }) => Promise<OperationIntegrityVerificationResult>;
  listPublicKeyRecords: () => Promise<readonly OperationIntegrityPublicKeyRecord[]>;
}>;

function verificationFailure(
  code: OperationIntegrityViolationCode,
  message: string
): OperationIntegrityVerificationResult {
  return Object.freeze({ ok: false, code, message });
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded =
    normalized + "=".repeat((4 - (normalized.length % 4 || 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function buildOperationIntegritySignedPayload(input: {
  operation: DurableCollaborationOperation;
  previousReceiptDigest: string;
}): DurableOperationIntegritySignedPayload {
  return Object.freeze({
    purpose: OPERATION_INTEGRITY_PURPOSE,
    projectId: String(input.operation.projectId),
    serverSequence: input.operation.serverSequence,
    operationId: String(input.operation.operation.id),
    operationFingerprint: input.operation.operation.contentFingerprint,
    disposition: input.operation.disposition,
    resultingRevision: input.operation.resultingRevision,
    resultingFingerprint: input.operation.resultingFingerprint,
    committedAtUnixMs: input.operation.committedAtUnixMs,
    previousReceiptDigest: input.previousReceiptDigest,
  });
}

export function digestOperationIntegrityPayload(
  payload: DurableOperationIntegritySignedPayload
): string {
  return collaborationFingerprint(payload, "coli");
}

export async function generateOperationIntegrityKeyPair(): Promise<{
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}> {
  const pair = await crypto.subtle.generateKey(
    "Ed25519",
    true,
    ["sign", "verify"]
  );
  return {
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
  };
}

export async function exportOperationIntegrityPublicKeyJwk(
  publicKey: CryptoKey
): Promise<JsonWebKey> {
  const jwk = await crypto.subtle.exportKey("jwk", publicKey);
  if (!jwk.kty || jwk.kty !== "OKP") {
    throw new TypeError("Operation integrity public keys must be Ed25519 JWKs");
  }
  return jwk;
}

export async function importOperationIntegrityPublicKeyJwk(
  jwk: JsonWebKey
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    jwk,
    "Ed25519",
    true,
    ["verify"]
  );
}

function receiptOperationFromReceipt(
  receipt: DurableOperationIntegrityReceipt
): DurableCollaborationOperation {
  return {
    projectId: receipt.projectId,
    serverSequence: receipt.serverSequence,
    operation: {
      id: receipt.operationId,
      contentFingerprint: receipt.operationFingerprint,
    } as DurableCollaborationOperation["operation"],
    disposition: receipt.disposition,
    resultingRevision: receipt.resultingRevision,
    resultingFingerprint: receipt.resultingFingerprint,
    committedAtUnixMs: receipt.committedAtUnixMs,
  };
}

export async function createOperationIntegrityService(input: {
  keys: ReadonlyArray<{
    kid: string;
    state: OperationIntegrityKeyState;
    privateKey?: CryptoKey;
    publicKey: CryptoKey;
    createdAtUnixMs?: number;
  }>;
}): Promise<OperationIntegrityService> {
  const keys = new Map<string, InternalOperationIntegrityKey>();
  for (const entry of input.keys) {
    if (entry.state === "active" && !entry.privateKey) {
      throw new TypeError("Active operation integrity keys require a private key");
    }
    if (entry.state !== "active" && entry.privateKey) {
      throw new TypeError(
        "Only active operation integrity keys may include a private key"
      );
    }
    keys.set(
      entry.kid,
      Object.freeze({
        kid: entry.kid,
        state: entry.state,
        privateKey: entry.privateKey,
        publicKey: entry.publicKey,
        createdAtUnixMs: entry.createdAtUnixMs ?? 0,
      })
    );
  }

  const listKeys = () =>
    Object.freeze(
      [...keys.values()]
        .map((entry) =>
          Object.freeze({
            kid: entry.kid,
            state: entry.state,
          })
        )
        .sort((left, right) => left.kid.localeCompare(right.kid))
    );

  const getActiveKeyId = () => {
    const active = [...keys.values()].find((entry) => entry.state === "active");
    return active?.kid ?? null;
  };

  const keyRing: OperationIntegrityKeyRing = Object.freeze({
    listKeys,
    getActiveKeyId,
    rotateKey: async (rotateInput) => {
      for (const entry of keys.values()) {
        if (entry.state === "active") {
          keys.set(
            entry.kid,
            Object.freeze({
              kid: entry.kid,
              state: "retiring",
              publicKey: entry.publicKey,
              createdAtUnixMs: entry.createdAtUnixMs,
            })
          );
        }
      }
      keys.set(
        rotateInput.kid,
        Object.freeze({
          kid: rotateInput.kid,
          state: "active",
          privateKey: rotateInput.privateKey,
          publicKey: rotateInput.publicKey,
          createdAtUnixMs: rotateInput.nowUnixMs,
        })
      );
    },
    retireActiveKey: async (retireInput) => {
      for (const entry of keys.values()) {
        if (entry.state === "active") {
          keys.set(
            entry.kid,
            Object.freeze({
              kid: entry.kid,
              state: "retiring",
              publicKey: entry.publicKey,
              createdAtUnixMs: entry.createdAtUnixMs,
            })
          );
        }
      }
      void retireInput.nowUnixMs;
    },
    revokeKey: async (revokeInput) => {
      const entry = keys.get(revokeInput.kid);
      if (!entry) return;
      keys.set(
        revokeInput.kid,
        Object.freeze({
          kid: entry.kid,
          state: "revoked",
          publicKey: entry.publicKey,
          createdAtUnixMs: entry.createdAtUnixMs,
        })
      );
      void revokeInput.nowUnixMs;
    },
    getPublicKey: (kid) => keys.get(kid)?.publicKey,
    getKeyState: (kid) => keys.get(kid)?.state,
  });

  const buildSignedPayload = (payloadInput: {
    operation: DurableCollaborationOperation;
    previousReceiptDigest: string;
  }) => buildOperationIntegritySignedPayload(payloadInput);

  const digestSignedPayload = (payload: DurableOperationIntegritySignedPayload) =>
    digestOperationIntegrityPayload(payload);

  const signCommitReceipt = async (signInput: {
    operation: DurableCollaborationOperation;
    previousReceiptDigest: string;
  }): Promise<DurableOperationIntegrityReceipt> => {
    const signer = [...keys.values()].find((entry) => entry.state === "active");
    if (!signer?.privateKey) {
      throw new Error("No active operation integrity signing key is configured");
    }

    const payload = buildSignedPayload(signInput);
    const payloadDigest = digestSignedPayload(payload);
    const signatureBytes = await crypto.subtle.sign(
      "Ed25519",
      signer.privateKey,
      new TextEncoder().encode(stableJsonStringify(payload))
    );

    return Object.freeze({
      projectId: signInput.operation.projectId,
      serverSequence: signInput.operation.serverSequence,
      operationId: String(signInput.operation.operation.id),
      operationFingerprint: signInput.operation.operation.contentFingerprint,
      disposition: signInput.operation.disposition,
      resultingRevision: signInput.operation.resultingRevision,
      resultingFingerprint: signInput.operation.resultingFingerprint,
      committedAtUnixMs: signInput.operation.committedAtUnixMs,
      previousReceiptDigest: signInput.previousReceiptDigest,
      payloadDigest,
      signingKeyId: signer.kid,
      signature: base64UrlEncode(new Uint8Array(signatureBytes)),
      purpose: OPERATION_INTEGRITY_PURPOSE,
    });
  };

  const verifyReceipt = async (
    receipt: DurableOperationIntegrityReceipt
  ): Promise<OperationIntegrityVerificationResult> => {
    if (receipt.purpose !== OPERATION_INTEGRITY_PURPOSE) {
      return verificationFailure(
        "INTEGRITY_PAYLOAD_TAMPERED",
        "Receipt purpose is not a server-integrity attestation"
      );
    }

    const keyState = keyRing.getKeyState(receipt.signingKeyId);
    if (!keyState) {
      return verificationFailure(
        "INTEGRITY_UNKNOWN_KEY",
        "Receipt signing key is unknown"
      );
    }
    if (keyState === "revoked") {
      return verificationFailure(
        "INTEGRITY_REVOKED_KEY",
        "Receipt signing key has been revoked"
      );
    }

    const publicKey = keyRing.getPublicKey(receipt.signingKeyId);
    if (!publicKey) {
      return verificationFailure(
        "INTEGRITY_UNKNOWN_KEY",
        "Receipt signing public key is unavailable"
      );
    }

    const payload = buildOperationIntegritySignedPayload({
      operation: receiptOperationFromReceipt(receipt),
      previousReceiptDigest: receipt.previousReceiptDigest,
    });

    if (digestSignedPayload(payload) !== receipt.payloadDigest) {
      return verificationFailure(
        "INTEGRITY_PAYLOAD_TAMPERED",
        "Receipt payload digest does not match canonical payload"
      );
    }

    const signatureValid = await crypto.subtle.verify(
      "Ed25519",
      publicKey,
      base64UrlDecode(receipt.signature) as BufferSource,
      new TextEncoder().encode(stableJsonStringify(payload))
    );
    if (!signatureValid) {
      return verificationFailure(
        "INTEGRITY_SIGNATURE_INVALID",
        "Receipt Ed25519 signature is invalid"
      );
    }

    return Object.freeze({ ok: true });
  };

  const verifyChain = async (chainInput: {
    projectId: CollaborationProjectId;
    receipts: readonly DurableOperationIntegrityReceipt[];
  }): Promise<OperationIntegrityVerificationResult> => {
    let expectedPrevious: string = OPERATION_INTEGRITY_GENESIS_DIGEST;
    let expectedSequence = 1;
    let previousSequence = 0;

    for (let index = 0; index < chainInput.receipts.length; index += 1) {
      const receipt = chainInput.receipts[index]!;
      if (String(receipt.projectId) !== String(chainInput.projectId)) {
        return verificationFailure(
          "INTEGRITY_CROSS_PROJECT",
          "Receipt project does not match the requested chain"
        );
      }
      if (receipt.serverSequence <= previousSequence) {
        return verificationFailure(
          "INTEGRITY_SEQUENCE_REORDERED",
          "Receipt server sequence is not strictly increasing in chain order"
        );
      }
      if (receipt.serverSequence !== expectedSequence) {
        const hasLaterExpectedReceipt = chainInput.receipts
          .slice(index + 1)
          .some(
            (candidate) => candidate.serverSequence === expectedSequence
          );
        if (hasLaterExpectedReceipt) {
          return verificationFailure(
            "INTEGRITY_SEQUENCE_REORDERED",
            "Receipt server sequence is out of order in the chain"
          );
        }
        return verificationFailure(
          "INTEGRITY_RECEIPT_MISSING",
          "Receipt server sequence is not contiguous for the project"
        );
      }
      if (receipt.previousReceiptDigest !== expectedPrevious) {
        return verificationFailure(
          "INTEGRITY_BROKEN_PREDECESSOR",
          "Receipt predecessor digest does not match the prior receipt"
        );
      }

      const verified = await verifyReceipt(receipt);
      if (!verified.ok) return verified;

      expectedPrevious = receipt.payloadDigest;
      expectedSequence += 1;
      previousSequence = receipt.serverSequence;
    }

    return Object.freeze({ ok: true });
  };

  const listPublicKeyRecords = async () =>
    Object.freeze(
      await Promise.all(
        keyRing.listKeys().map(async (descriptor) =>
          Object.freeze({
            signingKeyId: descriptor.kid,
            state: descriptor.state,
            publicKeyJwk: await exportOperationIntegrityPublicKeyJwk(
              keyRing.getPublicKey(descriptor.kid)!
            ),
            createdAtUnixMs: keys.get(descriptor.kid)?.createdAtUnixMs ?? 0,
          })
        )
      )
    );

  return Object.freeze({
    keyRing,
    genesisDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    buildSignedPayload,
    digestSignedPayload,
    signCommitReceipt,
    verifyReceipt,
    verifyChain,
    listPublicKeyRecords,
  });
}

let defaultIntegrityServicePromise: Promise<OperationIntegrityService> | null =
  null;

export async function getDefaultOperationIntegrityService(): Promise<OperationIntegrityService> {
  defaultIntegrityServicePromise ??= createTestOperationIntegrityService(
    "default-operation-integrity"
  );
  return defaultIntegrityServicePromise;
}

export async function createTestOperationIntegrityService(
  kid = "test-operation-integrity",
  nowUnixMs = 0
): Promise<OperationIntegrityService> {
  const { privateKey, publicKey } = await generateOperationIntegrityKeyPair();
  return createOperationIntegrityService({
    keys: [
      {
        kid,
        state: "active",
        privateKey,
        publicKey,
        createdAtUnixMs: nowUnixMs,
      },
    ],
  });
}

export async function createOperationIntegrityKeyRing(input: {
  keys: ReadonlyArray<{
    kid: string;
    state: OperationIntegrityKeyState;
    privateKey?: CryptoKey;
    publicKey: CryptoKey;
  }>;
}): Promise<OperationIntegrityKeyRing> {
  const service = await createOperationIntegrityService({
    keys: input.keys.map((entry) => ({
      ...entry,
      createdAtUnixMs: 0,
    })),
  });
  return service.keyRing;
}
