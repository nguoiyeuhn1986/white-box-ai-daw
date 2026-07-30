/**
 * Phase 13.2 — Browser-safe Ed25519 operation signing.
 */

import type { CollaborationOperation } from "@/lib/collaboration/types";
import type {
  DeviceKeyHandleStore,
  DeviceKeyHandles,
} from "./deviceKeyHandleStore";
import { validateDeviceKeyHandles } from "./deviceKeyHandleStore";
import {
  createCanonicalPayload,
  DeviceKeyState,
  type DeviceKeyId,
  type SignedOperationEnvelope,
} from "./types";

export type SignedClientOperation = Readonly<{
  envelope: SignedOperationEnvelope;
  signature: string;
}>;

export type SignClientOperationInput = Readonly<{
  envelope: SignedOperationEnvelope;
  operation: CollaborationOperation;
  keyState?: DeviceKeyState;
}>;

export type VerifyClientOperationInput = Readonly<{
  signedOperation: SignedClientOperation;
  operation: CollaborationOperation;
  publicKeyJwk?: Readonly<JsonWebKey>;
}>;

export type SignCanonicalPayloadInput = Readonly<{
  payload: Uint8Array;
  keyState?: DeviceKeyState;
}>;

export type VerifyCanonicalPayloadInput = Readonly<{
  payload: Uint8Array;
  signature: string;
  publicKeyJwk?: Readonly<JsonWebKey>;
}>;

function copyPublicKeyJwk(jwk: Readonly<JsonWebKey>): Readonly<JsonWebKey> {
  const copy = JSON.parse(JSON.stringify(jwk)) as JsonWebKey;
  if (copy.key_ops) {
    Object.freeze(copy.key_ops);
  }
  return Object.freeze(copy);
}

function freezeSignedOperation(
  envelope: SignedOperationEnvelope,
  signature: string
): SignedClientOperation {
  return Object.freeze({
    envelope: Object.freeze({ ...envelope }),
    signature,
  });
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return globalThis
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/u, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  if (
    value.length === 0 ||
    value.length % 4 === 1 ||
    !/^[A-Za-z0-9_-]+$/u.test(value)
  ) {
    throw new TypeError("signature must be canonical base64url");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = globalThis.atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function assertFiniteSafeInteger(
  value: number,
  label: string,
  minimum: number
): void {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new TypeError(`${label} must be a safe integer >= ${minimum}`);
  }
}

export function assertEnvelopeMatchesOperation(
  envelope: SignedOperationEnvelope,
  operation: CollaborationOperation
): void {
  const bindings: readonly [string, string | number, string | number][] = [
    ["actorId", String(envelope.actorId), String(operation.actorId)],
    ["projectId", String(envelope.projectId), String(operation.projectId)],
    ["sessionId", String(envelope.sessionId), String(operation.sessionId)],
    ["operationId", envelope.operationId, String(operation.id)],
    ["clientSequence", envelope.clientSequence, operation.clientSequence],
    [
      "payloadFingerprint",
      envelope.payloadFingerprint,
      operation.contentFingerprint,
    ],
    ["createdAt", envelope.createdAt, operation.createdAtUnixMs],
  ];

  for (const [label, envelopeValue, operationValue] of bindings) {
    if (envelopeValue !== operationValue) {
      throw new TypeError(`${label} does not match collaboration operation`);
    }
  }
  if (envelope.signatureVersion !== 1) {
    throw new TypeError("Unsupported signatureVersion");
  }
  if (!envelope.accountId) {
    throw new TypeError("accountId is required");
  }
  assertFiniteSafeInteger(envelope.clientSequence, "clientSequence", 1);
  assertFiniteSafeInteger(envelope.createdAt, "createdAt", 0);
}

function assertSignerMatchesEnvelope(
  deviceKeyId: DeviceKeyId,
  envelope: SignedOperationEnvelope
): void {
  if (deviceKeyId !== envelope.deviceKeyId) {
    throw new TypeError("deviceKeyId does not match signer");
  }
}

function assertCanSign(state: DeviceKeyState): void {
  if (state !== DeviceKeyState.ACTIVE) {
    throw new Error(`Device key in ${state} state cannot sign new operations`);
  }
}

export class WebCryptoSigner {
  readonly #handles: DeviceKeyHandles;
  readonly #subtle: SubtleCrypto;

  constructor(handles: DeviceKeyHandles, subtle = globalThis.crypto.subtle) {
    validateDeviceKeyHandles(handles);
    this.#handles = Object.freeze({
      ...handles,
      publicKeyJwk: copyPublicKeyJwk(handles.publicKeyJwk),
    });
    this.#subtle = subtle;
  }

  static async generate(
    deviceKeyId: DeviceKeyId,
    subtle = globalThis.crypto.subtle
  ): Promise<WebCryptoSigner> {
    const generated = (await subtle.generateKey(
      { name: "Ed25519" },
      false,
      ["sign", "verify"]
    )) as CryptoKeyPair;
    const publicKeyJwk = await subtle.exportKey("jwk", generated.publicKey);
    return new WebCryptoSigner(
      {
        deviceKeyId,
        privateKey: generated.privateKey,
        publicKey: generated.publicKey,
        publicKeyJwk,
      },
      subtle
    );
  }

  static async restore(
    deviceKeyId: DeviceKeyId,
    store: DeviceKeyHandleStore,
    subtle = globalThis.crypto.subtle
  ): Promise<WebCryptoSigner | undefined> {
    const handles = await store.load(deviceKeyId);
    return handles ? new WebCryptoSigner(handles, subtle) : undefined;
  }

  get deviceKeyId(): DeviceKeyId {
    return this.#handles.deviceKeyId;
  }

  get algorithmName(): string {
    return this.#handles.privateKey.algorithm.name;
  }

  get privateKeyExtractable(): boolean {
    return this.#handles.privateKey.extractable;
  }

  get privateKeyUsages(): readonly KeyUsage[] {
    return Object.freeze([...this.#handles.privateKey.usages]);
  }

  get publicKeyUsages(): readonly KeyUsage[] {
    return Object.freeze([...this.#handles.publicKey.usages]);
  }

  exportPublicKeyJwk(): Readonly<JsonWebKey> {
    return copyPublicKeyJwk(this.#handles.publicKeyJwk);
  }

  async save(store: DeviceKeyHandleStore): Promise<void> {
    await store.save(this.#handles);
  }

  async signOperation(
    input: SignClientOperationInput
  ): Promise<SignedClientOperation> {
    assertCanSign(input.keyState ?? DeviceKeyState.ACTIVE);
    assertSignerMatchesEnvelope(this.deviceKeyId, input.envelope);
    assertEnvelopeMatchesOperation(input.envelope, input.operation);
    const signature = await this.#subtle.sign(
      { name: "Ed25519" },
      this.#handles.privateKey,
      toArrayBuffer(createCanonicalPayload(input.envelope))
    );
    return freezeSignedOperation(
      input.envelope,
      bytesToBase64Url(new Uint8Array(signature))
    );
  }

  async signCanonicalPayload(
    input: SignCanonicalPayloadInput
  ): Promise<string> {
    assertCanSign(input.keyState ?? DeviceKeyState.ACTIVE);
    if (!(input.payload instanceof Uint8Array) || input.payload.byteLength === 0) {
      throw new TypeError("canonical payload must contain bytes");
    }
    const signature = await this.#subtle.sign(
      { name: "Ed25519" },
      this.#handles.privateKey,
      toArrayBuffer(input.payload)
    );
    return bytesToBase64Url(new Uint8Array(signature));
  }

  async verifyCanonicalPayload(
    input: VerifyCanonicalPayloadInput
  ): Promise<boolean> {
    try {
      if (
        !(input.payload instanceof Uint8Array) ||
        input.payload.byteLength === 0
      ) {
        return false;
      }
      const publicKey =
        input.publicKeyJwk === undefined
          ? this.#handles.publicKey
          : await this.#subtle.importKey(
              "jwk",
              { ...input.publicKeyJwk },
              { name: "Ed25519" },
              true,
              ["verify"]
            );
      return await this.#subtle.verify(
        { name: "Ed25519" },
        publicKey,
        toArrayBuffer(base64UrlToBytes(input.signature)),
        toArrayBuffer(input.payload)
      );
    } catch {
      return false;
    }
  }

  async verifyOperation(input: VerifyClientOperationInput): Promise<boolean> {
    try {
      assertEnvelopeMatchesOperation(
        input.signedOperation.envelope,
        input.operation
      );
      const publicKeyJwk =
        input.publicKeyJwk ?? this.#handles.publicKeyJwk;
      const publicKey =
        input.publicKeyJwk === undefined
          ? this.#handles.publicKey
          : await this.#subtle.importKey(
              "jwk",
              { ...publicKeyJwk },
              { name: "Ed25519" },
              true,
              ["verify"]
            );
      return await this.#subtle.verify(
        { name: "Ed25519" },
        publicKey,
        toArrayBuffer(base64UrlToBytes(input.signedOperation.signature)),
        toArrayBuffer(
          createCanonicalPayload(input.signedOperation.envelope)
        )
      );
    } catch {
      return false;
    }
  }
}
