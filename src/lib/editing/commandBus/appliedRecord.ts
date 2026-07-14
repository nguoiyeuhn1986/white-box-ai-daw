/**
 * Phase 3A.4 — Serializable applied-transaction record.
 *
 * No handler functions or runtime context.
 */

import type { EditChangeSet, EditCommandSource } from "./types";
import type { EditCommandId, EditRevision, EditTransactionId } from "./ids";

export type AppliedEditTransactionRecord = {
  transactionId: EditTransactionId;
  commandIds: EditCommandId[];
  label?: string;
  source: EditCommandSource;
  beforeRevision: EditRevision;
  afterRevision: EditRevision;
  changeSet: EditChangeSet;
};

export type CreateAppliedEditTransactionRecordInput = {
  transactionId: EditTransactionId;
  commandIds: readonly EditCommandId[];
  source: EditCommandSource;
  beforeRevision: EditRevision;
  afterRevision: EditRevision;
  changeSet: EditChangeSet;
  label?: string;
};

export function createAppliedEditTransactionRecord(
  input: CreateAppliedEditTransactionRecordInput
): AppliedEditTransactionRecord {
  const record: AppliedEditTransactionRecord = {
    transactionId: input.transactionId,
    commandIds: [...input.commandIds],
    source: input.source,
    beforeRevision: input.beforeRevision,
    afterRevision: input.afterRevision,
    changeSet: input.changeSet,
  };
  if (input.label !== undefined) {
    record.label = input.label;
  }
  return record;
}
