const MAX_FUTURE_EPOCH_DELTA = 2;
const MAX_MESSAGES_PER_GROUP = 64;
const MAX_BYTES_PER_GROUP = 4 * 1024 * 1024;
const MESSAGE_TTL_MS = 5 * 60 * 1000;

export type QuarantinedEpochMessage<T> = Readonly<{
  groupId: string;
  epoch: number;
  sequence: number;
  messageId: string;
  fingerprint: string;
  encodedBytes: Uint8Array;
  value: T;
}>;

export type EpochQuarantineResult = "queued" | "duplicate";

type Entry<T> = QuarantinedEpochMessage<T> &
  Readonly<{ receivedAt: number }>;

export class EpochRecoveryQueue<T> {
  readonly #now: () => number;
  readonly #groups = new Map<string, Entry<T>[]>();
  readonly #seen = new Map<string, string>();

  constructor(input?: { now?: () => number }) {
    this.#now = input?.now ?? Date.now;
  }

  quarantine(
    currentEpoch: number,
    message: QuarantinedEpochMessage<T>
  ): EpochQuarantineResult {
    this.cleanup(message.groupId);
    if (message.epoch <= currentEpoch) {
      throw new Error("MLS_STALE_EPOCH_MESSAGE");
    }
    if (message.epoch > currentEpoch + MAX_FUTURE_EPOCH_DELTA) {
      throw new Error("MLS_FUTURE_EPOCH_TOO_FAR");
    }
    const seenKey = `${message.groupId}\0${message.messageId}`;
    const seenFingerprint = this.#seen.get(seenKey);
    if (seenFingerprint === message.fingerprint) {
      return "duplicate";
    }
    if (seenFingerprint) {
      throw new Error("MLS_CONFLICTING_DUPLICATE_REJOIN_REQUIRED");
    }
    const group = this.#groups.get(message.groupId) ?? [];
    const bytes =
      group.reduce((total, entry) => total + entry.encodedBytes.byteLength, 0) +
      message.encodedBytes.byteLength;
    if (
      group.length >= MAX_MESSAGES_PER_GROUP ||
      bytes > MAX_BYTES_PER_GROUP
    ) {
      this.#groups.delete(message.groupId);
      throw new Error("MLS_EPOCH_QUARANTINE_OVERFLOW");
    }
    group.push(
      Object.freeze({
        ...message,
        encodedBytes: Uint8Array.from(message.encodedBytes),
        receivedAt: this.#now(),
      })
    );
    this.#groups.set(message.groupId, group);
    this.#seen.set(seenKey, message.fingerprint);
    return "queued";
  }

  drain(groupId: string, committedEpoch: number): readonly T[] {
    this.cleanup(groupId);
    const group = this.#groups.get(groupId) ?? [];
    const ready = group
      .filter((entry) => entry.epoch <= committedEpoch)
      .sort((left, right) => left.sequence - right.sequence);
    const pending = group.filter((entry) => entry.epoch > committedEpoch);
    if (pending.length === 0) {
      this.#groups.delete(groupId);
    } else {
      this.#groups.set(groupId, pending);
    }
    return Object.freeze(ready.map((entry) => entry.value));
  }

  cleanup(groupId: string): number {
    const now = this.#now();
    const group = this.#groups.get(groupId) ?? [];
    const retained = group.filter(
      (entry) => now - entry.receivedAt < MESSAGE_TTL_MS
    );
    if (retained.length === 0) {
      this.#groups.delete(groupId);
    } else {
      this.#groups.set(groupId, retained);
    }
    return group.length - retained.length;
  }

  size(groupId: string): number {
    this.cleanup(groupId);
    return this.#groups.get(groupId)?.length ?? 0;
  }
}
