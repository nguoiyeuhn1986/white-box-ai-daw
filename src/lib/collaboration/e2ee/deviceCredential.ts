import type {
  MlsDeviceCredentialMaterial,
  MlsDeviceCredentialProvider,
} from "./provider";
import {
  MLS_CIPHER_SUITE_ID,
  MLS_PROTOCOL_VERSION,
  asMlsDeviceCredentialHandle,
  asMlsKeyPackageRef,
  createOpaqueMlsEncodedMessage,
  type MlsCredentialFingerprint,
  type MlsDeviceCredentialHandle,
  type MlsKeyPackageFingerprint,
  asMlsCredentialFingerprint,
  asMlsKeyPackageFingerprint,
} from "./types";
import {
  loadOpenMlsWasm,
  type OpenMlsWasmModule,
} from "./openMlsWasmLoader";

export type MlsCredentialIdentityInput = Readonly<{
  accountId: string;
  actorId: string;
  deviceKeyId: string;
  projectId: string;
}>;

export type IssuedMlsDeviceCredential = MlsDeviceCredentialMaterial &
  Readonly<{
    identity: string;
    credentialFingerprint: MlsCredentialFingerprint;
    keyPackageFingerprint: MlsKeyPackageFingerprint;
  }>;

type ModuleLoader = () => Promise<OpenMlsWasmModule>;

function assertIdentityField(value: string, label: string): void {
  if (
    value.length === 0 ||
    value.length > 128 ||
    value.includes("\0") ||
    !/^[A-Za-z0-9._:@/-]+$/u.test(value)
  ) {
    throw new TypeError(`${label} is invalid for an MLS credential identity`);
  }
}

function encodeLength(length: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, length);
  return bytes;
}

function concatenate(chunks: readonly Uint8Array[]): Uint8Array {
  const length = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

async function sha256Fingerprint(
  domain: string,
  chunks: readonly Uint8Array[]
): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("MLS_SECURE_CRYPTO_UNAVAILABLE");
  }
  const encoder = new TextEncoder();
  const payload = concatenate([
    encoder.encode(domain),
    ...chunks.flatMap((chunk) => [encodeLength(chunk.byteLength), chunk]),
  ]);
  const digestInput = new Uint8Array(payload.byteLength);
  digestInput.set(payload);
  const digest = new Uint8Array(
    await globalThis.crypto.subtle.digest("SHA-256", digestInput.buffer)
  );
  return `sha256-${Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")}`;
}

export function createMlsCredentialIdentity(
  input: MlsCredentialIdentityInput
): string {
  const fields = [
    ["accountId", input.accountId],
    ["actorId", input.actorId],
    ["deviceKeyId", input.deviceKeyId],
    ["projectId", input.projectId],
  ] as const;
  for (const [label, value] of fields) {
    assertIdentityField(value, label);
  }
  return [
    "white-box-mls-device/v1",
    input.accountId,
    input.actorId,
    input.deviceKeyId,
    input.projectId,
  ].join("\0");
}

export async function computeMlsCredentialFingerprint(input: {
  publicCredential: Uint8Array;
  signaturePublicKey: Uint8Array;
}): Promise<MlsCredentialFingerprint> {
  return asMlsCredentialFingerprint(
    await sha256Fingerprint("white-box/mls-credential/v1", [
      input.publicCredential,
      input.signaturePublicKey,
    ])
  );
}

export async function computeMlsKeyPackageFingerprint(
  keyPackage: Uint8Array
): Promise<MlsKeyPackageFingerprint> {
  return asMlsKeyPackageFingerprint(
    await sha256Fingerprint("white-box/mls-key-package/v1", [keyPackage])
  );
}

export class OpenMlsDeviceCredentialProvider
  implements MlsDeviceCredentialProvider
{
  readonly #loadModule: ModuleLoader;
  #module: OpenMlsWasmModule | undefined;

  constructor(loadModule: ModuleLoader = () => loadOpenMlsWasm()) {
    this.#loadModule = loadModule;
  }

  async initialize(): Promise<void> {
    this.#module ??= await this.#loadModule();
  }

  async createDeviceCredential(input: {
    identity: string;
    persistence?: "ephemeral" | "durable";
  }): Promise<IssuedMlsDeviceCredential> {
    await this.initialize();
    const persistence = input.persistence ?? "ephemeral";
    this.#module!.assert_persistence_mode(persistence);
    const output = this.#module!.create_device_credential(
      input.identity,
      persistence
    );
    try {
      if (
        output.protocolVersion !== MLS_PROTOCOL_VERSION ||
        output.cipherSuiteId !== MLS_CIPHER_SUITE_ID ||
        output.persistenceCapability !== "ephemeral"
      ) {
        throw new Error("MLS_WASM_PROTOCOL_CONTRACT_MISMATCH");
      }
      const credentialBytes = Uint8Array.from(output.credentialBytes);
      const signaturePublicKey = Uint8Array.from(output.signaturePublicKey);
      const keyPackageBytes = Uint8Array.from(output.keyPackageBytes);
      if (
        credentialBytes.byteLength === 0 ||
        signaturePublicKey.byteLength === 0 ||
        keyPackageBytes.byteLength === 0
      ) {
        throw new Error("MLS_WASM_PUBLIC_MATERIAL_EMPTY");
      }
      const credentialFingerprint = await computeMlsCredentialFingerprint({
        publicCredential: credentialBytes,
        signaturePublicKey,
      });
      const keyPackageFingerprint =
        await computeMlsKeyPackageFingerprint(keyPackageBytes);
      return Object.freeze({
        handle: asMlsDeviceCredentialHandle(output.handle),
        identity: input.identity,
        protocolVersion: MLS_PROTOCOL_VERSION,
        cipherSuiteId: MLS_CIPHER_SUITE_ID,
        persistenceCapability: "ephemeral",
        publicCredential: createOpaqueMlsEncodedMessage(credentialBytes),
        signaturePublicKey:
          createOpaqueMlsEncodedMessage(signaturePublicKey),
        credentialFingerprint,
        keyPackageFingerprint,
        keyPackage: Object.freeze({
          reference: asMlsKeyPackageRef(output.keyPackageReference),
          encoded: createOpaqueMlsEncodedMessage(keyPackageBytes),
        }),
      });
    } finally {
      output.free();
    }
  }

  async dispose(handle: MlsDeviceCredentialHandle): Promise<boolean> {
    await this.initialize();
    return this.#module!.dispose(handle);
  }
}
