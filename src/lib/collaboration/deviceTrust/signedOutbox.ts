/**
 * Phase 13.2 — Signed offline operation outbox.
 *
 * Signatures are created before enqueue. Retry metadata is deliberately kept
 * outside the signed envelope so retries reuse the exact signed payload.
 */

import {
  cloneCanonicalJson,
  deepFreezeCanonical,
} from "@/lib/collaboration/canonicalJson";
import type { CollaborationOperation } from "@/lib/collaboration/types";
import {
  assertEnvelopeMatchesOperation,
  type SignedClientOperation,
} from "./webCryptoSigner";

export type SignedOutboxEntry = Readonly<{
  signedOperation: SignedClientOperation;
  operation: CollaborationOperation;
  attempts: number;
  enqueuedAtUnixMs: number;
  nextAttemptAtUnixMs: number;
  lastErrorCode?: string;
}>;

export type SignedOutboxSnapshot = Readonly<{
  entries: readonly SignedOutboxEntry[];
}>;

export type EnqueueSignedOperationResult = "enqueued" | "duplicate";

export type EnqueueSignedOperationInput = Readonly<{
  signedOperation: SignedClientOperation;
  operation: CollaborationOperation;
  nowUnixMs: number;
}>;

function assertSafeTimestamp(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative safe integer`);
  }
}

function freezeEntry(
  input: EnqueueSignedOperationInput,
  metadata: Readonly<{
    attempts?: number;
    enqueuedAtUnixMs?: number;
    nextAttemptAtUnixMs?: number;
    lastErrorCode?: string;
  }> = {}
): SignedOutboxEntry {
  const signedOperation = deepFreezeCanonical(
    cloneCanonicalJson(input.signedOperation)
  ) as SignedClientOperation;
  const operation = deepFreezeCanonical(
    cloneCanonicalJson(input.operation)
  ) as CollaborationOperation;
  return Object.freeze({
    signedOperation,
    operation,
    attempts: metadata.attempts ?? 0,
    enqueuedAtUnixMs: metadata.enqueuedAtUnixMs ?? input.nowUnixMs,
    nextAttemptAtUnixMs: metadata.nextAttemptAtUnixMs ?? input.nowUnixMs,
    ...(metadata.lastErrorCode
      ? { lastErrorCode: metadata.lastErrorCode }
      : {}),
  });
}

function sameSignedOperation(
  left: SignedOutboxEntry,
  right: EnqueueSignedOperationInput
): boolean {
  return (
    left.signedOperation.signature === right.signedOperation.signature &&
    left.signedOperation.envelope.payloadFingerprint ===
      right.signedOperation.envelope.payloadFingerprint &&
    left.operation.contentFingerprint === right.operation.contentFingerprint
  );
}

export class SignedOutbox {
  readonly #maxPending: number;
  #entries: SignedOutboxEntry[] = [];

  constructor(maxPending = 1_000) {
    if (!Number.isSafeInteger(maxPending) || maxPending < 1) {
      throw new TypeError("maxPending must be a positive safe integer");
    }
    this.#maxPending = maxPending;
  }

  static restore(
    snapshot: SignedOutboxSnapshot,
    maxPending = 1_000
  ): SignedOutbox {
    const outbox = new SignedOutbox(maxPending);
    if (snapshot.entries.length > maxPending) {
      throw new Error("Signed outbox snapshot exceeds configured capacity");
    }
    for (const entry of snapshot.entries) {
      assertEnvelopeMatchesOperation(
        entry.signedOperation.envelope,
        entry.operation
      );
      assertSafeTimestamp(entry.enqueuedAtUnixMs, "enqueuedAtUnixMs");
      assertSafeTimestamp(entry.nextAttemptAtUnixMs, "nextAttemptAtUnixMs");
      if (!Number.isSafeInteger(entry.attempts) || entry.attempts < 0) {
        throw new TypeError("attempts must be a non-negative safe integer");
      }
      outbox.#entries.push(
        freezeEntry(
          {
            signedOperation: entry.signedOperation,
            operation: entry.operation,
            nowUnixMs: entry.enqueuedAtUnixMs,
          },
          entry
        )
      );
    }
    return outbox;
  }

  enqueue(input: EnqueueSignedOperationInput): EnqueueSignedOperationResult {
    assertSafeTimestamp(input.nowUnixMs, "nowUnixMs");
    assertEnvelopeMatchesOperation(
      input.signedOperation.envelope,
      input.operation
    );
    const operationId = String(input.operation.id);
    const existing = this.#entries.find(
      (entry) => String(entry.operation.id) === operationId
    );
    if (existing) {
      if (sameSignedOperation(existing, input)) {
        return "duplicate";
      }
      throw new Error(
        `Signed outbox operation fork detected: ${operationId}`
      );
    }
    if (this.#entries.length >= this.#maxPending) {
      throw new Error("Signed outbox reached configured capacity");
    }
    this.#entries.push(freezeEntry(input));
    return "enqueued";
  }

  list(): readonly SignedOutboxEntry[] {
    return Object.freeze([...this.#entries]);
  }

  snapshot(): SignedOutboxSnapshot {
    return Object.freeze({ entries: this.list() });
  }

  listDue(
    nowUnixMs: number,
    limit = this.#entries.length
  ): readonly SignedOutboxEntry[] {
    assertSafeTimestamp(nowUnixMs, "nowUnixMs");
    if (!Number.isSafeInteger(limit) || limit < 0) {
      throw new TypeError("limit must be a non-negative safe integer");
    }
    return Object.freeze(
      this.#entries
        .filter((entry) => entry.nextAttemptAtUnixMs <= nowUnixMs)
        .slice()
        .sort(
          (left, right) =>
            left.nextAttemptAtUnixMs - right.nextAttemptAtUnixMs ||
            left.operation.clientSequence - right.operation.clientSequence ||
            String(left.operation.id).localeCompare(String(right.operation.id))
        )
        .slice(0, limit)
    );
  }

  markAttempt(input: {
    operationId: string;
    nowUnixMs: number;
    errorCode?: string;
    baseDelayMs?: number;
    maxDelayMs?: number;
  }): boolean {
    assertSafeTimestamp(input.nowUnixMs, "nowUnixMs");
    const baseDelayMs = input.baseDelayMs ?? 250;
    const maxDelayMs = input.maxDelayMs ?? 30_000;
    assertSafeTimestamp(baseDelayMs, "baseDelayMs");
    assertSafeTimestamp(maxDelayMs, "maxDelayMs");
    const index = this.#entries.findIndex(
      (entry) => String(entry.operation.id) === input.operationId
    );
    if (index < 0) {
      return false;
    }
    const current = this.#entries[index];
    const attempts = current.attempts + 1;
    const delay = Math.min(
      maxDelayMs,
      baseDelayMs * 2 ** Math.min(attempts - 1, 16)
    );
    this.#entries[index] = Object.freeze({
      ...current,
      attempts,
      nextAttemptAtUnixMs: input.nowUnixMs + delay,
      ...(input.errorCode
        ? { lastErrorCode: input.errorCode }
        : {}),
    });
    return true;
  }

  acknowledge(operationId: string): boolean {
    return this.remove(operationId);
  }

  cancel(operationId: string): boolean {
    return this.remove(operationId);
  }

  clear(): void {
    this.#entries = [];
  }

  private remove(operationId: string): boolean {
    const next = this.#entries.filter(
      (entry) => String(entry.operation.id) !== operationId
    );
    if (next.length === this.#entries.length) {
      return false;
    }
    this.#entries = next;
    return true;
  }
}
