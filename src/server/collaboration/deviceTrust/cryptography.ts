/**
 * Phase 13.3 — Ed25519 public-key validation and server verification.
 */

import {
  assertEnvelopeMatchesOperation,
  createCanonicalPayload,
  type SignedClientOperation,
} from "@/lib/collaboration/deviceTrust";
import type { CollaborationOperation } from "@/lib/collaboration";
import type {
  DeviceEnrollmentProofFields,
} from "./types";

const ED25519_PUBLIC_KEY_LENGTH = 32;
const SHA_256_LENGTH = 32;

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return globalThis
    .btoa(binary)
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/u, "");
}

function base64UrlToBytes(value: string, label: string): Uint8Array {
  if (
    value.length === 0 ||
    value.length % 4 === 1 ||
    !/^[A-Za-z0-9_-]+$/u.test(value)
  ) {
    throw new TypeError(`${label} must be canonical base64url`);
  }
  const base64 = value.replace(/-/gu, "+").replace(/_/gu, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = globalThis.atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function copyDevicePublicKeyJwk(
  value: Readonly<JsonWebKey>
): Readonly<JsonWebKey> {
  const copy = JSON.parse(JSON.stringify(value)) as JsonWebKey;
  if (copy.key_ops) {
    Object.freeze(copy.key_ops);
  }
  return Object.freeze(copy);
}

export function assertEd25519PublicKeyJwk(
  value: Readonly<JsonWebKey>
): void {
  if (
    value.kty !== "OKP" ||
    value.crv !== "Ed25519" ||
    typeof value.x !== "string"
  ) {
    throw new TypeError("Public key must be an Ed25519 OKP JWK");
  }
  if ("d" in value && value.d !== undefined) {
    throw new TypeError("Public JWK must not contain private key material");
  }
  const publicBytes = base64UrlToBytes(value.x, "publicKeyJwk.x");
  if (publicBytes.byteLength !== ED25519_PUBLIC_KEY_LENGTH) {
    throw new TypeError("Ed25519 public key must contain 32 bytes");
  }
  if (
    value.alg !== undefined &&
    value.alg !== "EdDSA" &&
    value.alg !== "Ed25519"
  ) {
    throw new TypeError("Ed25519 public key alg must be EdDSA or Ed25519");
  }
  if (
    value.key_ops !== undefined &&
    (value.key_ops.length !== 1 || value.key_ops[0] !== "verify")
  ) {
    throw new TypeError("Public JWK key_ops must contain only verify");
  }
  if (value.use !== undefined && value.use !== "sig") {
    throw new TypeError("Public JWK use must be sig");
  }
}

function canonicalPublicKey(value: Readonly<JsonWebKey>): string {
  assertEd25519PublicKeyJwk(value);
  return JSON.stringify({
    crv: "Ed25519",
    kty: "OKP",
    x: value.x,
  });
}

export async function computeDevicePublicKeyFingerprint(
  value: Readonly<JsonWebKey>,
  subtle = globalThis.crypto.subtle
): Promise<string> {
  const digest = await subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalPublicKey(value))
  );
  const bytes = new Uint8Array(digest);
  if (bytes.byteLength !== SHA_256_LENGTH) {
    throw new Error("SHA-256 digest must contain 32 bytes");
  }
  return `ed25519-sha256:${bytesToBase64Url(bytes)}`;
}

export function createDeviceEnrollmentProofPayload(
  fields: DeviceEnrollmentProofFields
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      accountId: fields.accountId,
      actorId: fields.actorId,
      deviceKeyId: fields.deviceKeyId,
      enrollmentId: fields.enrollmentId,
      expiresAtUnixMs: fields.expiresAtUnixMs,
      issuedAtUnixMs: fields.issuedAtUnixMs,
      nonce: fields.nonce,
      publicKeyFingerprint: fields.publicKeyFingerprint,
    })
  );
}

async function importVerificationKey(
  publicKeyJwk: Readonly<JsonWebKey>,
  subtle: SubtleCrypto
): Promise<CryptoKey> {
  assertEd25519PublicKeyJwk(publicKeyJwk);
  return subtle.importKey(
    "jwk",
    { ...publicKeyJwk },
    { name: "Ed25519" },
    true,
    ["verify"]
  );
}

async function verifyEd25519(
  publicKeyJwk: Readonly<JsonWebKey>,
  signature: string,
  payload: Uint8Array,
  subtle: SubtleCrypto
): Promise<boolean> {
  try {
    const key = await importVerificationKey(publicKeyJwk, subtle);
    return await subtle.verify(
      { name: "Ed25519" },
      key,
      toArrayBuffer(base64UrlToBytes(signature, "signature")),
      toArrayBuffer(payload)
    );
  } catch {
    return false;
  }
}

export async function verifyDeviceEnrollmentProof(
  publicKeyJwk: Readonly<JsonWebKey>,
  proofSignature: string,
  fields: DeviceEnrollmentProofFields,
  subtle = globalThis.crypto.subtle
): Promise<boolean> {
  return verifyEd25519(
    publicKeyJwk,
    proofSignature,
    createDeviceEnrollmentProofPayload(fields),
    subtle
  );
}

export async function verifySignedClientOperation(
  signedOperation: SignedClientOperation,
  operation: CollaborationOperation,
  publicKeyJwk: Readonly<JsonWebKey>,
  subtle = globalThis.crypto.subtle
): Promise<boolean> {
  try {
    assertEnvelopeMatchesOperation(signedOperation.envelope, operation);
  } catch {
    return false;
  }
  return verifyEd25519(
    publicKeyJwk,
    signedOperation.signature,
    createCanonicalPayload(signedOperation.envelope),
    subtle
  );
}
