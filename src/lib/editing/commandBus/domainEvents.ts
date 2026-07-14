/**
 * Phase 3A.6 — Serializable editing domain events.
 *
 * Handlers must not emit these. The orchestration adapter emits after
 * successful store commit (or on rejection for the rejected event).
 */

import type { EditRevision, EditTransactionId } from "./ids";
import type { EditChangeSet, EditCommandDiagnostic } from "./types";

export type EditingDomainEvent =
  | {
      type: "EDIT_TRANSACTION_APPLIED";
      transactionId: EditTransactionId;
      revision: EditRevision;
      changeSet: EditChangeSet;
    }
  | {
      type: "EDIT_TRANSACTION_REJECTED";
      transactionId: EditTransactionId;
      diagnostics: EditCommandDiagnostic[];
    }
  | {
      type: "EDIT_HISTORY_UNDO";
      revision: EditRevision;
      changeSet: EditChangeSet;
    }
  | {
      type: "EDIT_HISTORY_REDO";
      revision: EditRevision;
      changeSet: EditChangeSet;
    };
