import { createHash, timingSafeEqual } from "node:crypto";
import { DeviceKeyState } from "@/lib/collaboration/deviceTrust";
import type { CiphertextSha256 } from "@/lib/collaboration/encryptedAssets/types";
import { ciphertextContentKey, type EncryptedChunkBlobStore } from "./blobStore";
import {
  DEFAULT_ENCRYPTED_ASSET_STORAGE_POLICY,
  assertCanOpenEncryptedAssetUpload,
  assertCanResumeEncryptedAssetUpload,
  validateBlindUploadDescriptor,
  type EncryptedAssetStoragePolicy,
} from "./policy";
import type { EncryptedAssetRepository } from "./repository";
import {
  EncryptedAssetServiceError,
  asEncryptedAssetPublicationId,
  asEncryptedAssetUploadSessionId,
  type DurableEncryptedAssetPublication,
  type EncryptedAssetAuthorization,
  type EncryptedAssetReceipt,
  type EncryptedAssetUploadSession,
  type EncryptedAssetUploadSessionId,
  type EncryptedAssetUploadStatus,
  type InitializeEncryptedAssetUpload,
} from "./types";

export type EncryptedAssetCiphertextSource =
  | ReadableStream<Uint8Array>
  | AsyncIterable<Uint8Array>;

function scopeKey(input: InitializeEncryptedAssetUpload): string {
  return `${input.authorization.accountId}\u0000${input.authorization.deviceKeyId}\u0000${input.authorization.projectId}\u0000${input.idempotencyKey}`;
}

function canonicalDescriptor(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalDescriptor).join(",")}]`;
  const record = value as Readonly<Record<string, unknown>>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalDescriptor(record[key])}`).join(",")}}`;
}

function descriptorFingerprint(descriptor: unknown): string {
  return createHash("sha256").update(canonicalDescriptor(descriptor)).digest("hex");
}

function digestBytes(value: string): Buffer {
  const match = /^sha256-([0-9a-f]{64})$/u.exec(value);
  if (!match) throw new EncryptedAssetServiceError("ASSET_UPLOAD_DESCRIPTOR_INVALID");
  return Buffer.from(match[1]!, "hex");
}

function assertScope(
  session: EncryptedAssetUploadSession,
  authorization: EncryptedAssetAuthorization
): void {
  if (
    session.accountId !== authorization.accountId ||
    session.actorId !== authorization.actorId ||
    session.deviceKeyId !== authorization.deviceKeyId ||
    session.projectId !== authorization.projectId ||
    session.collaborationSessionId !== authorization.collaborationSessionId
  ) {
    throw new EncryptedAssetServiceError("ASSET_UPLOAD_SCOPE_MISMATCH");
  }
}

function assertOpen(session: EncryptedAssetUploadSession, nowUnixMs: number): void {
  if (session.leaseExpiresAtUnixMs <= nowUnixMs) {
    throw new EncryptedAssetServiceError("ASSET_UPLOAD_SESSION_EXPIRED");
  }
  if (session.state !== "open") {
    throw new EncryptedAssetServiceError("ASSET_UPLOAD_SESSION_INACTIVE");
  }
}

async function* streamSource(
  source: EncryptedAssetCiphertextSource,
  signal?: AbortSignal
): AsyncGenerator<Uint8Array> {
  if ("getReader" in source) {
    const reader = source.getReader();
    try {
      for (;;) {
        if (signal?.aborted) throw new DOMException("Upload aborted", "AbortError");
        const result = await reader.read();
        if (result.done) return;
        yield result.value;
      }
    } catch (error) {
      await reader.cancel(error).catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }
  } else {
    for await (const bytes of source) {
      if (signal?.aborted) throw new DOMException("Upload aborted", "AbortError");
      yield bytes;
    }
  }
}

function statusOf(session: EncryptedAssetUploadSession): EncryptedAssetUploadStatus {
  const receivedIndices = new Set(
    session.receipts.flatMap((receipt) =>
      receipt.kind === "chunk" && receipt.chunkIndex !== undefined ? [receipt.chunkIndex] : []
    )
  );
  return Object.freeze({
    sessionId: session.sessionId,
    state: session.state,
    received: Object.freeze(session.receipts.map((receipt) => Object.freeze({
      kind: receipt.kind,
      opaqueId: receipt.opaqueId,
      ...(receipt.chunkIndex === undefined ? {} : { chunkIndex: receipt.chunkIndex }),
    }))),
    missingChunkIndices: Object.freeze(
      session.descriptor.chunks
        .map((chunk) => chunk.chunkIndex)
        .filter((index) => !receivedIndices.has(index))
    ),
    manifestMissing: !session.receipts.some((receipt) => receipt.kind === "manifest"),
    leaseExpiresAtUnixMs: session.leaseExpiresAtUnixMs,
  });
}

export class EncryptedAssetUploadService {
  readonly #repository: EncryptedAssetRepository;
  readonly #blobStore: EncryptedChunkBlobStore;
  readonly #policy: EncryptedAssetStoragePolicy;
  readonly #now: () => number;
  readonly #createSessionId: () => string;

  constructor(input: {
    repository: EncryptedAssetRepository;
    blobStore: EncryptedChunkBlobStore;
    policy?: EncryptedAssetStoragePolicy;
    now: () => number;
    createSessionId: () => string;
  }) {
    this.#repository = input.repository;
    this.#blobStore = input.blobStore;
    this.#policy = input.policy ?? DEFAULT_ENCRYPTED_ASSET_STORAGE_POLICY;
    this.#now = input.now;
    this.#createSessionId = input.createSessionId;
  }

  async initialize(input: InitializeEncryptedAssetUpload): Promise<EncryptedAssetUploadSession> {
    assertCanOpenEncryptedAssetUpload(
      input.authorization.deviceKeyState,
      input.authorization.projectAuthorized
    );
    validateBlindUploadDescriptor(input.descriptor, this.#policy);
    if (!input.idempotencyKey || input.idempotencyKey.length > 160) {
      throw new EncryptedAssetServiceError("ASSET_UPLOAD_DESCRIPTOR_INVALID");
    }
    const fingerprint = descriptorFingerprint(input.descriptor);
    const nowUnixMs = this.#now();
    return this.#repository.transaction((transaction) => {
      const existing = transaction.findSessionByIdempotency(scopeKey(input));
      if (existing) {
        if (existing.descriptorFingerprint !== fingerprint) {
          throw new EncryptedAssetServiceError("ASSET_UPLOAD_IDEMPOTENCY_CONFLICT");
        }
        return existing;
      }
      if (
        transaction.countOpenSessionsForDevice(
          input.authorization.deviceKeyId,
          nowUnixMs
        ) >= this.#policy.maxConcurrentSessionsPerDevice
      ) {
        throw new EncryptedAssetServiceError("ASSET_UPLOAD_LIMIT_EXCEEDED");
      }
      const session = Object.freeze({
        sessionId: asEncryptedAssetUploadSessionId(this.#createSessionId()),
        accountId: input.authorization.accountId,
        actorId: input.authorization.actorId,
        deviceKeyId: input.authorization.deviceKeyId,
        projectId: input.authorization.projectId,
        collaborationSessionId: input.authorization.collaborationSessionId,
        assetId: input.descriptor.assetId,
        revision: input.descriptor.revision,
        descriptor: input.descriptor,
        descriptorFingerprint: fingerprint,
        idempotencyKey: input.idempotencyKey,
        state: "open" as const,
        createdAtUnixMs: nowUnixMs,
        leaseExpiresAtUnixMs: nowUnixMs + this.#policy.uploadLeaseTtlMs,
        receipts: Object.freeze([]),
      });
      transaction.saveSession(session);
      return session;
    });
  }

  async status(input: {
    sessionId: EncryptedAssetUploadSessionId;
    authorization: EncryptedAssetAuthorization;
  }): Promise<EncryptedAssetUploadStatus> {
    assertCanResumeEncryptedAssetUpload(
      input.authorization.deviceKeyState,
      input.authorization.projectAuthorized
    );
    const session = await this.#repository.getSession(input.sessionId);
    if (!session) throw new EncryptedAssetServiceError("ASSET_UPLOAD_SESSION_NOT_FOUND");
    assertScope(session, input.authorization);
    return statusOf(session);
  }

  async upload(input: {
    sessionId: EncryptedAssetUploadSessionId;
    authorization: EncryptedAssetAuthorization;
    kind: "chunk" | "manifest";
    chunkIndex?: number;
    opaqueId: string;
    ciphertextSha256: CiphertextSha256;
    ciphertextByteLength: number;
    source: EncryptedAssetCiphertextSource;
    signal?: AbortSignal;
  }): Promise<EncryptedAssetReceipt> {
    assertCanResumeEncryptedAssetUpload(
      input.authorization.deviceKeyState,
      input.authorization.projectAuthorized
    );
    const nowUnixMs = this.#now();
    const session = await this.#repository.getSession(input.sessionId);
    if (!session) throw new EncryptedAssetServiceError("ASSET_UPLOAD_SESSION_NOT_FOUND");
    assertScope(session, input.authorization);
    assertOpen(session, nowUnixMs);
    const expected = input.kind === "manifest"
      ? session.descriptor.encryptedManifest
      : session.descriptor.chunks[input.chunkIndex ?? -1];
    if (
      !expected ||
      (input.kind === "chunk" &&
        (!("chunkId" in expected) || expected.chunkIndex !== input.chunkIndex)) ||
      (input.kind === "manifest" && !("manifestId" in expected)) ||
      ("chunkId" in expected ? expected.chunkId : expected.manifestId) !== input.opaqueId ||
      expected.ciphertextSha256 !== input.ciphertextSha256 ||
      expected.ciphertextByteLength !== input.ciphertextByteLength
    ) {
      throw new EncryptedAssetServiceError("ASSET_UPLOAD_PART_CONFLICT");
    }
    const existing = session.receipts.find((receipt) =>
      receipt.kind === input.kind &&
      (input.kind === "manifest" || receipt.chunkIndex === input.chunkIndex)
    );
    if (existing) {
      if (
        existing.opaqueId !== input.opaqueId ||
        existing.ciphertextSha256 !== input.ciphertextSha256 ||
        existing.ciphertextByteLength !== input.ciphertextByteLength
      ) {
        throw new EncryptedAssetServiceError("ASSET_UPLOAD_PART_CONFLICT");
      }
      return existing;
    }

    const temporary = await this.#blobStore.beginTemporaryWrite(nowUnixMs);
    const hash = createHash("sha256");
    let byteLength = 0;
    let promoted: Readonly<{ created: boolean }> | undefined;
    const contentKey = ciphertextContentKey(input.ciphertextSha256);
    try {
      for await (const bytes of streamSource(input.source, input.signal)) {
        if (!(bytes instanceof Uint8Array)) throw new TypeError("ASSET_UPLOAD_BYTES_INVALID");
        byteLength += bytes.byteLength;
        if (!Number.isSafeInteger(byteLength) || byteLength > input.ciphertextByteLength) {
          throw new EncryptedAssetServiceError("ASSET_UPLOAD_SIZE_MISMATCH");
        }
        hash.update(bytes);
        await this.#blobStore.appendTemporary(temporary, bytes);
      }
      if (byteLength !== input.ciphertextByteLength) {
        throw new EncryptedAssetServiceError("ASSET_UPLOAD_SIZE_MISMATCH");
      }
      const actualDigest = hash.digest();
      if (!timingSafeEqual(actualDigest, digestBytes(input.ciphertextSha256))) {
        throw new EncryptedAssetServiceError("ASSET_UPLOAD_DIGEST_MISMATCH");
      }
      promoted = await this.#blobStore.commitTemporaryAsContentAddress(temporary, contentKey);
      return await this.#repository.transaction((transaction) => {
        const current = transaction.getSession(input.sessionId);
        if (!current) throw new EncryptedAssetServiceError("ASSET_UPLOAD_SESSION_NOT_FOUND");
        assertOpen(current, this.#now());
        const concurrent = current.receipts.find((receipt) =>
          receipt.kind === input.kind &&
          (input.kind === "manifest" || receipt.chunkIndex === input.chunkIndex)
        );
        if (concurrent) {
          if (
            concurrent.ciphertextSha256 !== input.ciphertextSha256 ||
            concurrent.ciphertextByteLength !== input.ciphertextByteLength
          ) {
            throw new EncryptedAssetServiceError("ASSET_UPLOAD_PART_CONFLICT");
          }
          return concurrent;
        }
        const receipt = Object.freeze({
          kind: input.kind,
          ...(input.chunkIndex === undefined ? {} : { chunkIndex: input.chunkIndex }),
          opaqueId: input.opaqueId,
          ciphertextSha256: input.ciphertextSha256,
          ciphertextByteLength: input.ciphertextByteLength,
          contentKey,
          receivedAtUnixMs: this.#now(),
        }) as EncryptedAssetReceipt;
        transaction.registerContent(contentKey, this.#now());
        transaction.saveSession(Object.freeze({
          ...current,
          receipts: Object.freeze([...current.receipts, receipt]),
        }));
        return receipt;
      });
    } catch (error) {
      await this.#blobStore.abortTemporaryWrite(temporary);
      if (
        promoted?.created &&
        await this.#repository.contentReferenceCount(contentKey) === 0 &&
        await this.#repository.contentLeaseCount(contentKey) === 0
      ) {
        await this.#blobStore.deleteUnreferenced(contentKey);
      }
      throw error;
    }
  }

  async cancel(input: {
    sessionId: EncryptedAssetUploadSessionId;
    authorization: EncryptedAssetAuthorization;
  }): Promise<EncryptedAssetUploadStatus> {
    assertCanResumeEncryptedAssetUpload(input.authorization.deviceKeyState, input.authorization.projectAuthorized);
    const status = await this.#repository.transaction((transaction) => {
      const session = transaction.getSession(input.sessionId);
      if (!session) throw new EncryptedAssetServiceError("ASSET_UPLOAD_SESSION_NOT_FOUND");
      assertScope(session, input.authorization);
      if (session.state === "completed") throw new EncryptedAssetServiceError("ASSET_UPLOAD_SESSION_INACTIVE");
      const cancelled = session.state === "cancelled" ? session : Object.freeze({ ...session, state: "cancelled" as const });
      transaction.saveSession(cancelled);
      return statusOf(cancelled);
    });
    await this.#deleteReleasedBlobs(input.sessionId);
    return status;
  }

  async expire(sessionId: EncryptedAssetUploadSessionId): Promise<EncryptedAssetUploadStatus> {
    const status = await this.#repository.transaction((transaction) => {
      const session = transaction.getSession(sessionId);
      if (!session) throw new EncryptedAssetServiceError("ASSET_UPLOAD_SESSION_NOT_FOUND");
      if (session.state !== "open" || session.leaseExpiresAtUnixMs > this.#now()) {
        return statusOf(session);
      }
      const expired = Object.freeze({ ...session, state: "expired" as const });
      transaction.saveSession(expired);
      return statusOf(expired);
    });
    if (status.state === "expired") await this.#deleteReleasedBlobs(sessionId);
    return status;
  }

  async finalize(input: {
    sessionId: EncryptedAssetUploadSessionId;
    authorization: EncryptedAssetAuthorization;
  }): Promise<DurableEncryptedAssetPublication> {
    if (!input.authorization.projectAuthorized) {
      throw new EncryptedAssetServiceError("ASSET_AUTHORIZATION_DENIED");
    }
    if (input.authorization.deviceKeyState !== DeviceKeyState.ACTIVE) {
      throw new EncryptedAssetServiceError("ASSET_DEVICE_STATE_DENIED");
    }
    return this.#repository.transaction((transaction) => {
      const session = transaction.getSession(input.sessionId);
      if (!session) throw new EncryptedAssetServiceError("ASSET_UPLOAD_SESSION_NOT_FOUND");
      assertScope(session, input.authorization);
      if (session.state === "completed" && session.publicationId) {
        const existing = transaction.getPublication(session.publicationId);
        if (!existing) throw new Error("ASSET_PUBLICATION_TRANSACTION_CORRUPT");
        return existing;
      }
      assertOpen(session, this.#now());
      const chunkReceipts = session.receipts.filter((receipt) => receipt.kind === "chunk");
      const manifestReceipt = session.receipts.find((receipt) => receipt.kind === "manifest");
      if (chunkReceipts.length !== session.descriptor.chunks.length || !manifestReceipt) {
        throw new EncryptedAssetServiceError("ASSET_UPLOAD_INCOMPLETE");
      }
      const publicationId = asEncryptedAssetPublicationId(`encrypted-publication:${session.sessionId}`);
      const publication = Object.freeze({
        publicationId,
        projectId: session.projectId,
        assetId: session.assetId,
        revision: session.revision,
        descriptor: session.descriptor,
        receipts: session.receipts,
        finalizedAtUnixMs: this.#now(),
      });
      transaction.savePublication(publication);
      for (const receipt of session.receipts) transaction.incrementContentReference(receipt.contentKey);
      transaction.saveSession(Object.freeze({
        ...session,
        state: "completed" as const,
        publicationId,
      }));
      return publication;
    });
  }

  async tombstonePublication(input: {
    publicationId: import("./types").EncryptedAssetPublicationId;
    authorization: EncryptedAssetAuthorization;
  }): Promise<DurableEncryptedAssetPublication | undefined> {
    assertCanResumeEncryptedAssetUpload(
      input.authorization.deviceKeyState,
      input.authorization.projectAuthorized
    );
    return this.#repository.transaction((transaction) => {
      const publication = transaction.getPublication(input.publicationId);
      if (!publication || publication.projectId !== input.authorization.projectId) {
        throw new EncryptedAssetServiceError("ASSET_DOWNLOAD_NOT_FOUND");
      }
      return transaction.tombstonePublication(input.publicationId, this.#now());
    });
  }

  async #deleteReleasedBlobs(sessionId: EncryptedAssetUploadSessionId): Promise<void> {
    const session = await this.#repository.getSession(sessionId);
    if (!session || session.state === "open") return;
    for (const contentKey of new Set(session.receipts.map((receipt) => receipt.contentKey))) {
      if (
        await this.#repository.contentReferenceCount(contentKey) === 0 &&
        await this.#repository.contentLeaseCount(contentKey) === 0
      ) {
        await this.#blobStore.deleteUnreferenced(contentKey);
      }
    }
  }
}
