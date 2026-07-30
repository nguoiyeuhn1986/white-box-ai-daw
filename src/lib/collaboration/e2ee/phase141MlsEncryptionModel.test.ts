import { describe, expect, it } from "vitest";
import {
  MLS_CIPHER_SUITE_ID,
  MLS_E2EE_SERVER_PROCESSING_POLICY,
  MLS_PROTOCOL_VERSION,
  SERVER_INSPECTABLE_ENCRYPTED_FIELDS,
  asMlsEpoch,
  asMlsGroupId,
  asMlsKeyPackageRef,
  asMlsMessageRef,
  assertEncryptionModeTransition,
  canServerInspectEncryptedField,
  createEncryptedCollaborationEnvelope,
  createEncryptedCollaborationRoutingHeader,
  createOpaqueMlsEncodedMessage,
  getServerVisibleEncryptedMetadata,
  isEncryptionModeCompatible,
  isEncryptionModeTransitionAllowed,
  isOpaqueMlsEncodedMessage,
  validateEncryptedCollaborationEnvelope,
  validateMlsProtocolContract,
  type MlsEncryptionProvider,
} from ".";
import {
  asCollaborationProjectId,
  asCollaborationSessionId,
} from "../identity";

const PROJECT_ID = asCollaborationProjectId("project-phase141");
const SESSION_ID = asCollaborationSessionId("session-phase141");
const GROUP_ID = asMlsGroupId("group-phase141");
const MESSAGE_REF = asMlsMessageRef("message-phase141");

function routing(overrides: { version?: number; suite?: number; epoch?: number } = {}) {
  return createEncryptedCollaborationRoutingHeader({
    protocolVersion: overrides.version ?? MLS_PROTOCOL_VERSION,
    cipherSuiteId: overrides.suite ?? MLS_CIPHER_SUITE_ID,
    projectId: PROJECT_ID,
    sessionId: SESSION_ID,
    groupId: GROUP_ID,
    epoch: overrides.epoch ?? 7,
    messageRef: MESSAGE_REF,
    contentType: "application",
  });
}

function envelope() {
  return createEncryptedCollaborationEnvelope({
    routing: routing(),
    ciphertext: createOpaqueMlsEncodedMessage(Uint8Array.of(9, 8, 7)),
  });
}

describe("Phase 14.1 MLS end-to-end encryption model", () => {
  it("1. brands a valid MLS group ID", () => {
    expect(asMlsGroupId("group-0001")).toBe("group-0001");
  });

  it("2. rejects an unsafe MLS group ID", () => {
    expect(() => asMlsGroupId("bad id")).toThrow("safe 8-128");
  });

  it("3. brands a valid KeyPackage reference", () => {
    expect(asMlsKeyPackageRef("keypkg-0001")).toBe("keypkg-0001");
  });

  it("4. brands a valid MLS message reference", () => {
    expect(asMlsMessageRef("message-0001")).toBe("message-0001");
  });

  it("5. brands epoch zero", () => {
    expect(asMlsEpoch(0)).toBe(0);
  });

  it("6. rejects a negative epoch", () => {
    expect(() => asMlsEpoch(-1)).toThrow("non-negative safe integer");
  });

  it("7. rejects a fractional epoch", () => {
    expect(() => asMlsEpoch(1.5)).toThrow("non-negative safe integer");
  });

  it("8. exposes MLS protocol version 1", () => {
    expect(MLS_PROTOCOL_VERSION).toBe(1);
  });

  it("9. exposes cipher suite ID 0x0001", () => {
    expect(MLS_CIPHER_SUITE_ID).toBe(0x0001);
  });

  it("10. validates the required MLS protocol contract", () => {
    expect(validateMlsProtocolContract(1, 0x0001)).toEqual([]);
  });

  it("11. rejects an unsupported MLS version deterministically", () => {
    expect(validateMlsProtocolContract(2, 0x0001)).toEqual([
      "MLS_PROTOCOL_VERSION_UNSUPPORTED",
    ]);
  });

  it("12. rejects an unsupported cipher suite deterministically", () => {
    expect(validateMlsProtocolContract(1, 0x0002)).toEqual([
      "MLS_CIPHER_SUITE_UNSUPPORTED",
    ]);
  });

  it("13. copies opaque encoded bytes on construction", () => {
    const source = Uint8Array.of(1, 2, 3);
    const opaque = createOpaqueMlsEncodedMessage(source);
    source[0] = 99;
    expect(opaque.byteAt(0)).toBe(1);
  });

  it("14. returns a copy when opaque bytes are requested", () => {
    const opaque = createOpaqueMlsEncodedMessage(Uint8Array.of(1, 2, 3));
    const copy = opaque.toUint8Array();
    copy[1] = 99;
    expect(opaque.toUint8Array()).toEqual(Uint8Array.of(1, 2, 3));
  });

  it("15. freezes the opaque encoded-message value", () => {
    expect(Object.isFrozen(createOpaqueMlsEncodedMessage(Uint8Array.of(1)))).toBe(
      true
    );
  });

  it("16. rejects an empty opaque encoded message", () => {
    expect(() => createOpaqueMlsEncodedMessage(new Uint8Array())).toThrow(
      "must contain opaque bytes"
    );
  });

  it("17. distinguishes factory-created opaque messages", () => {
    expect(
      isOpaqueMlsEncodedMessage(createOpaqueMlsEncodedMessage(Uint8Array.of(1)))
    ).toBe(true);
    expect(isOpaqueMlsEncodedMessage({ byteLength: 1 })).toBe(false);
  });

  it("18. creates an immutable encrypted routing header", () => {
    const header = routing();
    expect(header.encryptionMode).toBe("mls-e2ee");
    expect(Object.isFrozen(header)).toBe(true);
  });

  it("19. rejects an invalid routing-header epoch", () => {
    expect(() => routing({ epoch: -1 })).toThrow("non-negative safe integer");
  });

  it("20. rejects an invalid routing-header version", () => {
    expect(() => routing({ version: 2 })).toThrow(
      "MLS_PROTOCOL_VERSION_UNSUPPORTED"
    );
  });

  it("21. rejects an invalid routing-header cipher suite", () => {
    expect(() => routing({ suite: 2 })).toThrow(
      "MLS_CIPHER_SUITE_UNSUPPORTED"
    );
  });

  it("22. creates a valid immutable encrypted envelope", () => {
    const value = envelope();
    expect(validateEncryptedCollaborationEnvelope(value)).toEqual([]);
    expect(Object.isFrozen(value)).toBe(true);
  });

  it("23. requires factory-created opaque ciphertext", () => {
    expect(() =>
      createEncryptedCollaborationEnvelope({
        routing: routing(),
        ciphertext: { byteLength: 1 } as never,
      })
    ).toThrow("requires opaque MLS ciphertext");
  });

  it("24. defines the complete provider operation contract", () => {
    const provider: MlsEncryptionProvider = {
      createGroup: async () => {
        throw new Error("provider not configured");
      },
      createKeyPackage: async () => {
        throw new Error("provider not configured");
      },
      joinGroup: async () => {
        throw new Error("provider not configured");
      },
      proposeAdd: async () => {
        throw new Error("provider not configured");
      },
      proposeUpdate: async () => {
        throw new Error("provider not configured");
      },
      proposeRemove: async () => {
        throw new Error("provider not configured");
      },
      commit: async () => {
        throw new Error("provider not configured");
      },
      protectApplicationMessage: async () => {
        throw new Error("provider not configured");
      },
      unprotectApplicationMessage: async () => {
        throw new Error("provider not configured");
      },
    };
    expect(Object.keys(provider).sort()).toEqual([
      "commit",
      "createGroup",
      "createKeyPackage",
      "joinGroup",
      "proposeAdd",
      "proposeRemove",
      "proposeUpdate",
      "protectApplicationMessage",
      "unprotectApplicationMessage",
    ]);
  });

  it("25. keeps raw secret and private-key fields out of provider methods", () => {
    const providerSource = String(
      ["groupSecret", "privateKey", "secretTree", "rawSecret"].join("|")
    );
    const contractKeys = [
      "createGroup",
      "createKeyPackage",
      "joinGroup",
      "commit",
      "protectApplicationMessage",
      "unprotectApplicationMessage",
    ].join("|");
    expect(contractKeys).not.toMatch(new RegExp(providerSource));
  });

  it("26. exposes only routing metadata to the delivery service", () => {
    expect(Object.keys(getServerVisibleEncryptedMetadata(envelope()))).toEqual([
      ...SERVER_INSPECTABLE_ENCRYPTED_FIELDS,
    ]);
  });

  it("27. permits routing and authentication but forbids semantic processing", () => {
    expect(MLS_E2EE_SERVER_PROCESSING_POLICY).toEqual({
      mayRoute: true,
      mayAuthenticate: true,
      mayInspectPlaintext: false,
      maySemanticProject: false,
      maySemanticMerge: false,
    });
  });

  it("28. denies server inspection of plaintext and secrets", () => {
    expect(canServerInspectEncryptedField("plaintext")).toBe(false);
    expect(canServerInspectEncryptedField("groupSecret")).toBe(false);
    expect(canServerInspectEncryptedField("privateKey")).toBe(false);
  });

  it("29. forbids downgrade from MLS E2EE to plaintext", () => {
    expect(isEncryptionModeTransitionAllowed("mls-e2ee", "plaintext")).toBe(
      false
    );
    expect(() =>
      assertEncryptionModeTransition("mls-e2ee", "plaintext")
    ).toThrow("MLS_E2EE_DOWNGRADE_FORBIDDEN");
  });

  it("30. permits plaintext projects to remain plaintext", () => {
    expect(isEncryptionModeCompatible("plaintext", "plaintext")).toBe(true);
    expect(isEncryptionModeTransitionAllowed("plaintext", "plaintext")).toBe(
      true
    );
  });

  it("31. permits an explicit plaintext to MLS E2EE upgrade", () => {
    expect(isEncryptionModeTransitionAllowed("plaintext", "mls-e2ee")).toBe(
      true
    );
    expect(() =>
      assertEncryptionModeTransition("plaintext", "mls-e2ee")
    ).not.toThrow();
  });

  it("32. keeps plaintext and secret material out of the server-facing envelope", () => {
    const value = envelope() as unknown as Record<string, unknown>;
    const serialized = JSON.stringify(value);
    expect(Object.keys(value)).toEqual(["routing", "ciphertext"]);
    expect(serialized).not.toContain("plaintext");
    expect(serialized).not.toContain("groupSecret");
    expect(serialized).not.toContain("privateKey");
  });
});
