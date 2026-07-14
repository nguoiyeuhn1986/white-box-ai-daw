/**
 * Phase 3A.7 — Development-only metadata for Current Part pilot commands.
 *
 * Never stores raw payloads or large state objects.
 */

import type { EditRevision, EditTransactionId } from "./ids";
import type { EditCommandStatus } from "./types";

export type CurrentPartPilotDevMetadata = {
  lastCommandType: string | null;
  transactionId: EditTransactionId | null;
  resultStatus: EditCommandStatus | null;
  revision: EditRevision | null;
  affectedNoteCount: number;
};

const EMPTY: CurrentPartPilotDevMetadata = Object.freeze({
  lastCommandType: null,
  transactionId: null,
  resultStatus: null,
  revision: null,
  affectedNoteCount: 0,
});

let current: CurrentPartPilotDevMetadata = { ...EMPTY };
let revisionCounter = 0;

export function getCurrentPartPilotDevMetadata(): Readonly<CurrentPartPilotDevMetadata> {
  return current;
}

export function getCurrentPartPilotEditRevision(): number {
  return revisionCounter;
}

export function resetCurrentPartPilotDevMetadataForTests(): void {
  current = { ...EMPTY };
  revisionCounter = 0;
}

export function recordCurrentPartPilotDevMetadata(
  meta: CurrentPartPilotDevMetadata
): void {
  current = {
    lastCommandType: meta.lastCommandType,
    transactionId: meta.transactionId,
    resultStatus: meta.resultStatus,
    revision: meta.revision,
    affectedNoteCount: meta.affectedNoteCount,
  };
  if (typeof meta.revision === "number") {
    revisionCounter = Number(meta.revision);
  } else if (meta.revision != null) {
    revisionCounter = Number(meta.revision);
  }
}

export function bumpCurrentPartPilotEditRevision(): number {
  revisionCounter += 1;
  return revisionCounter;
}

export function setCurrentPartPilotEditRevision(revision: number): void {
  revisionCounter = revision;
}
