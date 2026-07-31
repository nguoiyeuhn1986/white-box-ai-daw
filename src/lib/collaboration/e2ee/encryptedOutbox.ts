import type { EncryptedOperationEnvelope } from "./encryptedOperationPipeline";

export type EncryptedOutboxEntry = Readonly<{
  envelope: EncryptedOperationEnvelope;
  attempts: number;
}>;

function retryKey(envelope: EncryptedOperationEnvelope): string {
  return `${envelope.routing.operationId}:${String(
    envelope.routing.clientSequence
  )}`;
}

function exactEnvelope(
  left: EncryptedOperationEnvelope,
  right: EncryptedOperationEnvelope
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export class EncryptedOutbox {
  readonly #entries = new Map<string, EncryptedOutboxEntry>();

  enqueue(envelope: EncryptedOperationEnvelope): EncryptedOutboxEntry {
    const key = retryKey(envelope);
    const existing = this.#entries.get(key);
    if (existing) {
      if (!exactEnvelope(existing.envelope, envelope)) {
        throw new Error("E2EE_CONFLICTING_RETRY");
      }
      return existing;
    }
    const entry = Object.freeze({ envelope, attempts: 0 });
    this.#entries.set(key, entry);
    return entry;
  }

  find(
    operationId: string,
    clientSequence: number
  ): EncryptedOutboxEntry | undefined {
    return this.#entries.get(`${operationId}:${String(clientSequence)}`);
  }

  retry(operationId: string, clientSequence: number): EncryptedOutboxEntry {
    const key = `${operationId}:${String(clientSequence)}`;
    const existing = this.#entries.get(key);
    if (!existing) {
      throw new Error("E2EE_OUTBOX_ENTRY_NOT_FOUND");
    }
    const retried = Object.freeze({
      envelope: existing.envelope,
      attempts: existing.attempts + 1,
    });
    this.#entries.set(key, retried);
    return retried;
  }

  remove(operationId: string, clientSequence: number): boolean {
    return this.#entries.delete(`${operationId}:${String(clientSequence)}`);
  }

  entries(): readonly EncryptedOutboxEntry[] {
    return Object.freeze([...this.#entries.values()]);
  }
}
