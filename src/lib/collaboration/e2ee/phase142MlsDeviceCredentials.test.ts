import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import {
  DeviceKeyState,
  WebCryptoSigner,
  asDeviceKeyId,
} from "../deviceTrust";
import {
  asCollaborationActorId,
  asCollaborationProjectId,
} from "../identity";
import {
  DEVICE_KEY_PACKAGE_ATTESTATION_VERSION,
  MLS_CIPHER_SUITE_ID,
  MLS_PROTOCOL_VERSION,
  OpenMlsDeviceCredentialProvider,
  asMlsDeviceCredentialHandle,
  asMlsKeyPackageRef,
  computeMlsCredentialFingerprint,
  computeMlsKeyPackageFingerprint,
  createCanonicalDeviceKeyPackageAttestationPayload,
  createDeviceKeyPackageAttestation,
  createMlsCredentialIdentity,
  createOpaqueMlsEncodedMessage,
  validateDeviceKeyPackageAttestation,
  type DeviceKeyPackageAttestation,
  type DeviceKeyPackageAttestationPayload,
  type IssuedMlsDeviceCredential,
} from ".";
import {
  loadOpenMlsWasm,
  resetOpenMlsWasmLoaderForTests,
  type OpenMlsWasmModule,
} from "./openMlsWasmLoader";

const ACCOUNT_ID = "account.phase142";
const ACTOR_ID = asCollaborationActorId("actor.phase142");
const DEVICE_KEY_ID = asDeviceKeyId("device_key_phase142");
const PROJECT_ID = asCollaborationProjectId("project.phase142");
const ISSUED_AT = 1_800_000_000_000;
const EXPIRES_AT = ISSUED_AT + 86_400_000;
const VALID_REFERENCE = asMlsKeyPackageRef(`mlskp_${"a".repeat(64)}`);

let signer: WebCryptoSigner;
let fixture: IssuedMlsDeviceCredential;
let attestation: DeviceKeyPackageAttestation;

async function createPhase142ModelFixture(
  marker = 1
): Promise<IssuedMlsDeviceCredential> {
  const credentialBytes = Uint8Array.of(1, 0, marker);
  const signaturePublicKey = Uint8Array.from(
    { length: 32 },
    (_, index) => (index + marker) % 256
  );
  const keyPackageBytes = Uint8Array.from(
    { length: 96 },
    (_, index) => (index * 3 + marker) % 256
  );
  return Object.freeze({
    handle: asMlsDeviceCredentialHandle(
      `mlscred_${marker.toString(16).padStart(32, "0")}`
    ),
    identity: createMlsCredentialIdentity({
      accountId: ACCOUNT_ID,
      actorId: ACTOR_ID,
      deviceKeyId: DEVICE_KEY_ID,
      projectId: PROJECT_ID,
    }),
    protocolVersion: MLS_PROTOCOL_VERSION,
    cipherSuiteId: MLS_CIPHER_SUITE_ID,
    persistenceCapability: "ephemeral",
    publicCredential: createOpaqueMlsEncodedMessage(credentialBytes),
    signaturePublicKey:
      createOpaqueMlsEncodedMessage(signaturePublicKey),
    credentialFingerprint: await computeMlsCredentialFingerprint({
      publicCredential: credentialBytes,
      signaturePublicKey,
    }),
    keyPackageFingerprint:
      await computeMlsKeyPackageFingerprint(keyPackageBytes),
    keyPackage: Object.freeze({
      reference: VALID_REFERENCE,
      encoded: createOpaqueMlsEncodedMessage(keyPackageBytes),
    }),
  });
}

function expectedBindings() {
  return {
    accountId: ACCOUNT_ID,
    actorId: ACTOR_ID,
    deviceKeyId: DEVICE_KEY_ID,
    projectId: PROJECT_ID,
  } as const;
}

function tamper(
  value: DeviceKeyPackageAttestation,
  overrides: Partial<DeviceKeyPackageAttestation>
): DeviceKeyPackageAttestation {
  return Object.freeze({ ...value, ...overrides });
}

async function validate(
  value = attestation,
  input?: {
    credential?: IssuedMlsDeviceCredential;
    state?: DeviceKeyState;
    now?: number;
    expected?: ReturnType<typeof expectedBindings>;
  }
) {
  return validateDeviceKeyPackageAttestation({
    attestation: value,
    credential: input?.credential ?? fixture,
    expected: input?.expected ?? expectedBindings(),
    deviceState: input?.state ?? DeviceKeyState.ACTIVE,
    verifier: signer,
    publicKeyJwk: signer.exportPublicKeyJwk(),
    now: input?.now ?? ISSUED_AT + 1,
  });
}

function createNamedLoaderHarness() {
  let imports = 0;
  let initializes = 0;
  const wasmBindings: OpenMlsWasmModule = {
    initialize_openmls() {
      initializes += 1;
    },
    persistence_capability: () => "ephemeral",
    assert_persistence_mode(persistence) {
      if (persistence === "durable") {
        throw new Error("MLS_DURABLE_PERSISTENCE_UNAVAILABLE");
      }
    },
    create_device_credential() {
      throw new Error("phase142 loader harness does not create credentials");
    },
    dispose: () => false,
  };
  return {
    importer: async () => {
      imports += 1;
      return wasmBindings;
    },
    counts: () => ({ imports, initializes }),
  };
}

function realRuntimeProvider(): OpenMlsDeviceCredentialProvider {
  return new OpenMlsDeviceCredentialProvider(() =>
    loadOpenMlsWasm({
      allowNodeTestRuntime: true,
      importer: importRealOpenMlsWasmForNodeTests,
    })
  );
}

async function importRealOpenMlsWasmForNodeTests(): Promise<OpenMlsWasmModule> {
  const wasmBindings = await import(
    "./openmls-wasm/pkg/white_box_openmls_device_credentials.js"
  );
  const bytes = await readFile(
    new URL(
      "./openmls-wasm/pkg/white_box_openmls_device_credentials_bg.wasm",
      import.meta.url
    )
  );
  await wasmBindings.default({ module_or_path: bytes });
  return wasmBindings;
}

beforeAll(async () => {
  signer = await WebCryptoSigner.generate(DEVICE_KEY_ID);
  fixture = await createPhase142ModelFixture();
  attestation = await createDeviceKeyPackageAttestation({
    ...expectedBindings(),
    credential: fixture,
    deviceState: DeviceKeyState.ACTIVE,
    signer,
    issuedAt: ISSUED_AT,
    expiresAt: EXPIRES_AT,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetOpenMlsWasmLoaderForTests();
});

describe("Phase 14.2 OpenMLS device credentials", () => {
  it("1. creates a domain-separated MLS credential identity", () => {
    expect(fixture.identity).toBe(
      [
        "white-box-mls-device/v1",
        ACCOUNT_ID,
        ACTOR_ID,
        DEVICE_KEY_ID,
        PROJECT_ID,
      ].join("\0")
    );
  });

  it("2. rejects unsafe credential identity fields", () => {
    expect(() =>
      createMlsCredentialIdentity({
        ...expectedBindings(),
        accountId: "bad account",
      })
    ).toThrow("accountId");
  });

  it("3. brands only opaque MLS credential handles", () => {
    expect(
      asMlsDeviceCredentialHandle(`mlscred_${"0".repeat(32)}`)
    ).toMatch(/^mlscred_/u);
    expect(() => asMlsDeviceCredentialHandle("credential-raw")).toThrow(
      "handle is invalid"
    );
  });

  it("4. brands only safe KeyPackage references", () => {
    expect(asMlsKeyPackageRef(VALID_REFERENCE)).toBe(VALID_REFERENCE);
    expect(() => asMlsKeyPackageRef("bad ref")).toThrow("safe 8-128");
  });

  it("5. canonicalizes every attestation field except signature", () => {
    const json = new TextDecoder().decode(
      createCanonicalDeviceKeyPackageAttestationPayload(attestation)
    );
    expect(json).toContain(`"accountId":"${ACCOUNT_ID}"`);
    expect(json).toContain(`"keyPackageReference":"${VALID_REFERENCE}"`);
    expect(json).not.toContain("signature");
  });

  it("6. produces deterministic canonical attestation bytes", () => {
    const first =
      createCanonicalDeviceKeyPackageAttestationPayload(attestation);
    const reordered = {
      ...attestation,
    } as DeviceKeyPackageAttestationPayload;
    expect(
      createCanonicalDeviceKeyPackageAttestationPayload(reordered)
    ).toEqual(first);
  });

  it("7. signs an attestation with canonical Device Trust Ed25519", () => {
    expect(attestation.signature).toMatch(/^[A-Za-z0-9_-]+$/u);
  });

  it("8. verifies an untampered Device Trust attestation", async () => {
    await expect(validate()).resolves.toEqual({ valid: true, codes: [] });
  });

  it("9. creates an immutable signed attestation", () => {
    expect(Object.isFrozen(attestation)).toBe(true);
  });

  it("10. binds the signature to the complete canonical payload", async () => {
    const payload =
      createCanonicalDeviceKeyPackageAttestationPayload(attestation);
    expect(
      await signer.verifyCanonicalPayload({
        payload,
        signature: attestation.signature,
      })
    ).toBe(true);
  });

  it("11. refuses a Device Trust signer for another device", async () => {
    const other = await WebCryptoSigner.generate(
      asDeviceKeyId("device_key_other142")
    );
    await expect(
      createDeviceKeyPackageAttestation({
        ...expectedBindings(),
        credential: fixture,
        deviceState: DeviceKeyState.ACTIVE,
        signer: other,
        issuedAt: ISSUED_AT,
        expiresAt: EXPIRES_AT,
      })
    ).rejects.toThrow("does not match");
  });

  it("12. refuses to issue with a retiring Device Trust key", async () => {
    await expect(
      createDeviceKeyPackageAttestation({
        ...expectedBindings(),
        credential: fixture,
        deviceState: DeviceKeyState.RETIRING,
        signer,
        issuedAt: ISSUED_AT,
        expiresAt: EXPIRES_AT,
      })
    ).rejects.toThrow("ISSUANCE_FORBIDDEN");
  });

  it("13. verifies with the exported Device Trust public key", async () => {
    const verifier = await WebCryptoSigner.generate(
      asDeviceKeyId("device_key_verifier142")
    );
    const result = await validateDeviceKeyPackageAttestation({
      attestation,
      credential: fixture,
      expected: expectedBindings(),
      deviceState: DeviceKeyState.ACTIVE,
      verifier,
      publicKeyJwk: signer.exportPublicKeyJwk(),
      now: ISSUED_AT + 1,
    });
    expect(result.valid).toBe(true);
  });

  it("14. rejects a divergent Device Trust signature", async () => {
    const replacement = attestation.signature[0] === "A" ? "B" : "A";
    const result = await validate(
      tamper(attestation, {
        signature: `${replacement}${attestation.signature.slice(1)}`,
      })
    );
    expect(result.codes).toContain("DEVICE_TRUST_SIGNATURE_INVALID");
  });

  it("15. detects account binding tampering", async () => {
    const result = await validate(
      tamper(attestation, { accountId: "account.attacker" })
    );
    expect(result.codes).toEqual([
      "ACCOUNT_BINDING_MISMATCH",
      "DEVICE_TRUST_SIGNATURE_INVALID",
    ]);
  });

  it("16. detects actor binding tampering", async () => {
    const result = await validate(
      tamper(attestation, {
        actorId: asCollaborationActorId("actor.attacker"),
      })
    );
    expect(result.codes).toContain("ACTOR_BINDING_MISMATCH");
  });

  it("17. detects device binding tampering", async () => {
    const result = await validate(
      tamper(attestation, {
        deviceKeyId: asDeviceKeyId("device_key_attacker"),
      })
    );
    expect(result.codes).toContain("DEVICE_BINDING_MISMATCH");
  });

  it("18. detects project binding tampering", async () => {
    const result = await validate(
      tamper(attestation, {
        projectId: asCollaborationProjectId("project.attacker"),
      })
    );
    expect(result.codes).toContain("PROJECT_BINDING_MISMATCH");
  });

  it("19. detects KeyPackage reference tampering", async () => {
    const result = await validate(
      tamper(attestation, {
        keyPackageReference: asMlsKeyPackageRef(
          `mlskp_${"b".repeat(64)}`
        ),
      })
    );
    expect(result.codes).toContain("DEVICE_TRUST_SIGNATURE_INVALID");
  });

  it("20. detects KeyPackage fingerprint tampering", async () => {
    const result = await validate(
      tamper(attestation, {
        keyPackageFingerprint: `sha256-${"b".repeat(64)}` as never,
      })
    );
    expect(result.codes).toContain("KEY_PACKAGE_FINGERPRINT_MISMATCH");
  });

  it("21. allows an active device attestation", async () => {
    expect((await validate()).valid).toBe(true);
  });

  it("22. verifies an unexpired historical attestation for a retiring device", async () => {
    expect(
      (await validate(attestation, { state: DeviceKeyState.RETIRING })).valid
    ).toBe(true);
  });

  it("23. rejects every attestation from a revoked device", async () => {
    const result = await validate(attestation, {
      state: DeviceKeyState.REVOKED,
    });
    expect(result.codes).toContain("DEVICE_KEY_REVOKED");
  });

  it("24. rejects every attestation from a lost device", async () => {
    const result = await validate(attestation, {
      state: DeviceKeyState.LOST,
    });
    expect(result.codes).toContain("DEVICE_KEY_LOST");
  });

  it("25. rejects expired and not-yet-valid attestations deterministically", async () => {
    expect(
      (await validate(attestation, { now: EXPIRES_AT })).codes
    ).toContain("ATTESTATION_EXPIRED");
    expect(
      (await validate(attestation, { now: ISSUED_AT - 1 })).codes
    ).toContain("ATTESTATION_NOT_YET_VALID");
  });

  it("26. rejects a cipher suite other than 0x0001", async () => {
    const result = await validate(
      tamper(attestation, { cipherSuiteId: 2 as never })
    );
    expect(result.codes[0]).toBe("MLS_CIPHER_SUITE_UNSUPPORTED");
  });

  it("27. rejects an MLS protocol version other than 1", async () => {
    const result = await validate(
      tamper(attestation, { protocolVersion: 2 as never })
    );
    expect(result.codes[0]).toBe("MLS_PROTOCOL_VERSION_UNSUPPORTED");
  });

  it("28. keeps KeyPackage bytes opaque, copied, and immutable", () => {
    const first = fixture.keyPackage.encoded.toUint8Array();
    const original = fixture.keyPackage.encoded.byteAt(0);
    first[0] ^= 0xff;
    expect(fixture.keyPackage.encoded.byteAt(0)).toBe(original);
    expect(Object.isFrozen(fixture.keyPackage.encoded)).toBe(true);
  });

  it("29. reports invalid reference and fingerprint formats in stable order", async () => {
    const result = await validate(
      tamper(attestation, {
        keyPackageReference: "bad ref" as never,
        credentialFingerprint: "bad-credential" as never,
        keyPackageFingerprint: "bad-key-package" as never,
      })
    );
    expect(result.codes.slice(0, 3)).toEqual([
      "KEY_PACKAGE_REFERENCE_INVALID",
      "CREDENTIAL_FINGERPRINT_INVALID",
      "KEY_PACKAGE_FINGERPRINT_INVALID",
    ]);
  });

  it("30. detects a substituted KeyPackage by recomputing its fingerprint", async () => {
    const replacement = await createPhase142ModelFixture(2);
    const result = await validate(attestation, { credential: replacement });
    expect(result.codes).toEqual([
      "CREDENTIAL_FINGERPRINT_MISMATCH",
      "KEY_PACKAGE_FINGERPRINT_MISMATCH",
    ]);
  });

  it("31. guards SSR before importing the WASM module", async () => {
    const harness = createNamedLoaderHarness();
    await expect(
      loadOpenMlsWasm({ importer: harness.importer })
    ).rejects.toThrow("BROWSER_RUNTIME_REQUIRED");
    expect(harness.counts()).toEqual({ imports: 0, initializes: 0 });
  });

  it("32. imports and initializes WASM lazily exactly once", async () => {
    const harness = createNamedLoaderHarness();
    await loadOpenMlsWasm({
      allowNodeTestRuntime: true,
      importer: harness.importer,
    });
    await loadOpenMlsWasm({
      allowNodeTestRuntime: true,
      importer: harness.importer,
    });
    expect(harness.counts()).toEqual({ imports: 1, initializes: 1 });
  });

  it("33. fails closed before import when secure randomness is unavailable", async () => {
    const harness = createNamedLoaderHarness();
    vi.stubGlobal("crypto", undefined);
    await expect(
      loadOpenMlsWasm({
        allowNodeTestRuntime: true,
        importer: harness.importer,
      })
    ).rejects.toThrow("SECURE_RANDOM_UNAVAILABLE");
    expect(harness.counts().imports).toBe(0);
  });

  it("34. allows explicit client initialization without eager SSR loading", async () => {
    const harness = createNamedLoaderHarness();
    vi.stubGlobal("window", {});
    expect(harness.counts().imports).toBe(0);
    await loadOpenMlsWasm({ importer: harness.importer });
    expect(harness.counts()).toEqual({ imports: 1, initializes: 1 });
  });

  it("35. real WASM creates an opaque device credential and KeyPackage", async () => {
    const credential = await realRuntimeProvider().createDeviceCredential({
      identity: fixture.identity,
    });
    expect(credential.publicCredential.byteLength).toBeGreaterThan(0);
    expect(credential.signaturePublicKey.byteLength).toBe(32);
    expect(credential.keyPackage.encoded.byteLength).toBeGreaterThan(0);
  });

  it("36. real WASM creates two distinct credentials and KeyPackages", async () => {
    const provider = realRuntimeProvider();
    const first = await provider.createDeviceCredential({
      identity: `${fixture.identity}\0first`,
    });
    const second = await provider.createDeviceCredential({
      identity: `${fixture.identity}\0second`,
    });
    expect(first.handle).not.toBe(second.handle);
    expect(first.credentialFingerprint).not.toBe(
      second.credentialFingerprint
    );
    expect(first.keyPackageFingerprint).not.toBe(
      second.keyPackageFingerprint
    );
  });

  it("37. real WASM pins every credential to suite 0x0001 and MLS 1", async () => {
    const credential = await realRuntimeProvider().createDeviceCredential({
      identity: `${fixture.identity}\0suite`,
    });
    expect(credential).toMatchObject({
      protocolVersion: 1,
      cipherSuiteId: 0x0001,
      persistenceCapability: "ephemeral",
    });
  });

  it("38. real WASM returns non-empty references and disposes opaque handles", async () => {
    const provider = realRuntimeProvider();
    const credential = await provider.createDeviceCredential({
      identity: `${fixture.identity}\0dispose`,
    });
    expect(credential.keyPackage.reference).toMatch(/^mlskp_[a-f0-9]+$/u);
    await expect(provider.dispose(credential.handle)).resolves.toBe(true);
    await expect(provider.dispose(credential.handle)).resolves.toBe(false);
  });

  it("39. real WASM public API exposes no private key or group/exporter secret", async () => {
    const wasmBindings = await loadOpenMlsWasm({
      allowNodeTestRuntime: true,
      importer: importRealOpenMlsWasmForNodeTests,
    });
    const publicNames = Object.keys(wasmBindings).sort().join("|");
    expect(publicNames).not.toMatch(
      /private.?key|group.?secret|exporter.?secret|secret.?tree/iu
    );
  });

  it("40. real WASM fails closed for durable persistence in Phase 14.2", async () => {
    await expect(
      realRuntimeProvider().createDeviceCredential({
        identity: `${fixture.identity}\0durable`,
        persistence: "durable",
      })
    ).rejects.toThrow("DURABLE_PERSISTENCE_UNAVAILABLE");
    expect(DEVICE_KEY_PACKAGE_ATTESTATION_VERSION).toBe(1);
  });
});
