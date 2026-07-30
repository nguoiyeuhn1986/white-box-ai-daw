import type {
  CollaborationEncryptionMode,
  EncryptedCollaborationEnvelope,
} from "./types";

export const SERVER_INSPECTABLE_ENCRYPTED_FIELDS = Object.freeze([
  "encryptionMode",
  "protocolVersion",
  "cipherSuiteId",
  "projectId",
  "sessionId",
  "groupId",
  "epoch",
  "messageRef",
  "contentType",
  "ciphertextByteLength",
] as const);

export type ServerInspectableEncryptedField =
  (typeof SERVER_INSPECTABLE_ENCRYPTED_FIELDS)[number];

export type ServerVisibleEncryptedMetadata = Readonly<{
  encryptionMode: "mls-e2ee";
  protocolVersion: number;
  cipherSuiteId: number;
  projectId: string;
  sessionId: string;
  groupId: string;
  epoch: number;
  messageRef: string;
  contentType: string;
  ciphertextByteLength: number;
}>;

export function isEncryptionModeCompatible(
  local: CollaborationEncryptionMode,
  remote: CollaborationEncryptionMode
): boolean {
  return local === remote;
}

export function isEncryptionModeTransitionAllowed(
  current: CollaborationEncryptionMode,
  next: CollaborationEncryptionMode
): boolean {
  return !(current === "mls-e2ee" && next === "plaintext");
}

export function assertEncryptionModeTransition(
  current: CollaborationEncryptionMode,
  next: CollaborationEncryptionMode
): void {
  if (!isEncryptionModeTransitionAllowed(current, next)) {
    throw new Error("MLS_E2EE_DOWNGRADE_FORBIDDEN");
  }
}

export function canServerInspectEncryptedField(
  field: string
): field is ServerInspectableEncryptedField {
  return (SERVER_INSPECTABLE_ENCRYPTED_FIELDS as readonly string[]).includes(
    field
  );
}

export function getServerVisibleEncryptedMetadata(
  envelope: EncryptedCollaborationEnvelope
): ServerVisibleEncryptedMetadata {
  const { routing } = envelope;
  return Object.freeze({
    encryptionMode: routing.encryptionMode,
    protocolVersion: routing.protocolVersion,
    cipherSuiteId: routing.cipherSuiteId,
    projectId: String(routing.projectId),
    sessionId: String(routing.sessionId),
    groupId: String(routing.groupId),
    epoch: routing.epoch,
    messageRef: String(routing.messageRef),
    contentType: routing.contentType,
    ciphertextByteLength: envelope.ciphertext.byteLength,
  });
}

export type EncryptedServerProcessingPolicy = Readonly<{
  mayRoute: true;
  mayAuthenticate: true;
  mayInspectPlaintext: false;
  maySemanticProject: false;
  maySemanticMerge: false;
}>;

export const MLS_E2EE_SERVER_PROCESSING_POLICY: EncryptedServerProcessingPolicy =
  Object.freeze({
    mayRoute: true,
    mayAuthenticate: true,
    mayInspectPlaintext: false,
    maySemanticProject: false,
    maySemanticMerge: false,
  });
