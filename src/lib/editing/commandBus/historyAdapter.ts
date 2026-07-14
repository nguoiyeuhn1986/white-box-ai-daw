/**
 * Phase 3A.4 — History adapter for command-bus transactions.
 *
 * Wraps NotationHistorySnapshot semantics (compatible with useMusicStore)
 * without calling Zustand. Store wiring happens in later phases.
 */

import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { AppliedEditTransactionRecord } from "./appliedRecord";
import { asEditCommandId } from "./ids";
import { EDIT_HISTORY_DIAGNOSTIC_CODES } from "./historyDiagnostics";
import {
  cloneNotationHistorySnapshot,
  isValidNotationHistorySnapshot,
  snapshotsEqual,
  toNotationHistorySnapshot,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "./historyState";
import type { EditCommandDiagnostic } from "./types";

export type EditHistoryEntry = {
  before: NotationHistorySnapshot;
  after: NotationHistorySnapshot;
  record: AppliedEditTransactionRecord;
};

export type EditHistoryAdapterCommitResult =
  | { ok: true }
  | { ok: false; diagnostic: EditCommandDiagnostic };

export type EditHistoryAdapterRestoreResult =
  | {
      ok: true;
      state: CommandBusHistoryState;
      /** Entry that was undone/redone — used for equivalent invalidation. */
      entry: EditHistoryEntry;
    }
  | { ok: false; diagnostic: EditCommandDiagnostic };

/**
 * Adapter contract used by executeEditTransactionWithHistory.
 * Implementations may back onto Zustand later; tests use in-memory.
 */
export type EditHistoryAdapter = {
  readonly maxPastDepth: number;
  getPastLength(): number;
  getFutureLength(): number;
  getEntries(): readonly EditHistoryEntry[];
  commitApplied(input: {
    beforeState: Readonly<CommandBusHistoryState>;
    afterState: Readonly<CommandBusHistoryState>;
    record: AppliedEditTransactionRecord;
  }): EditHistoryAdapterCommitResult;
  undo(
    currentState: Readonly<CommandBusHistoryState>
  ): EditHistoryAdapterRestoreResult;
  redo(
    currentState: Readonly<CommandBusHistoryState>
  ): EditHistoryAdapterRestoreResult;
  /**
   * Legacy-compatible push of a bare NotationHistorySnapshot (pre-mutation),
   * matching useMusicStore.pushHistory semantics for coexistence tests.
   */
  pushLegacySnapshot(snapshot: NotationHistorySnapshot): void;
};

export type CreateInMemoryEditHistoryAdapterOptions = {
  /** Max past entries after append (store keeps 31). Default 31. */
  maxPastDepth?: number;
  /** Force commit failure for tests. */
  failNextCommit?: () => boolean;
};

const ADAPTER_COMMAND_ID = asEditCommandId("edit-history-adapter");

export function createInMemoryEditHistoryAdapter(
  options: CreateInMemoryEditHistoryAdapterOptions = {}
): EditHistoryAdapter {
  const maxPastDepth = options.maxPastDepth ?? 31;
  let past: EditHistoryEntry[] = [];
  let future: EditHistoryEntry[] = [];
  let legacyPast: NotationHistorySnapshot[] = [];

  return {
    maxPastDepth,

    getPastLength() {
      return past.length + legacyPast.length;
    },

    getFutureLength() {
      return future.length;
    },

    getEntries() {
      return past;
    },

    pushLegacySnapshot(snapshot) {
      if (!isValidNotationHistorySnapshot(snapshot)) {
        return;
      }
      legacyPast = [
        ...legacyPast.slice(-(maxPastDepth - 1)),
        cloneNotationHistorySnapshot(snapshot),
      ];
      future = [];
    },

    commitApplied({ beforeState, afterState, record }) {
      if (options.failNextCommit?.()) {
        return {
          ok: false,
          diagnostic: {
            code: EDIT_HISTORY_DIAGNOSTIC_CODES.EDIT_HISTORY_COMMIT_FAILED,
            severity: "error",
            commandId: ADAPTER_COMMAND_ID,
            message: "History commit failed",
            entityIds: [String(record.transactionId)],
          },
        };
      }

      const before = toNotationHistorySnapshot(beforeState);
      const after = toNotationHistorySnapshot(afterState);

      if (
        !isValidNotationHistorySnapshot(before) ||
        !isValidNotationHistorySnapshot(after)
      ) {
        return {
          ok: false,
          diagnostic: {
            code: EDIT_HISTORY_DIAGNOSTIC_CODES.EDIT_HISTORY_SNAPSHOT_INVALID,
            severity: "error",
            commandId: ADAPTER_COMMAND_ID,
            message: "Invalid before/after history snapshot",
            entityIds: [String(record.transactionId)],
          },
        };
      }

      const entry: EditHistoryEntry = {
        before: cloneNotationHistorySnapshot(before),
        after: cloneNotationHistorySnapshot(after),
        record: {
          ...record,
          commandIds: [...record.commandIds],
          changeSet: record.changeSet,
        },
      };

      // Atomic replace of stacks — no intermediate publish.
      const nextPast = [...past, entry].slice(-(maxPastDepth));
      past = nextPast;
      future = [];
      legacyPast = [];
      return { ok: true };
    },

    undo(currentState) {
      if (past.length === 0) {
        return {
          ok: false,
          diagnostic: {
            code: EDIT_HISTORY_DIAGNOSTIC_CODES.EDIT_UNDO_STATE_MISMATCH,
            severity: "error",
            commandId: ADAPTER_COMMAND_ID,
            message: "Nothing to undo",
          },
        };
      }

      const entry = past[past.length - 1]!;
      const currentSnap = toNotationHistorySnapshot(currentState);
      if (!snapshotsEqual(currentSnap, entry.after)) {
        return {
          ok: false,
          diagnostic: {
            code: EDIT_HISTORY_DIAGNOSTIC_CODES.EDIT_UNDO_STATE_MISMATCH,
            severity: "error",
            commandId: ADAPTER_COMMAND_ID,
            message: "Current state does not match expected after-state for undo",
            entityIds: [String(entry.record.transactionId)],
          },
        };
      }

      past = past.slice(0, -1);
      future = [entry, ...future];
      return {
        ok: true,
        state: withCommandBusHistoryFields(
          entry.before,
          entry.record.beforeRevision
        ),
        entry,
      };
    },

    redo(currentState) {
      if (future.length === 0) {
        return {
          ok: false,
          diagnostic: {
            code: EDIT_HISTORY_DIAGNOSTIC_CODES.EDIT_REDO_STATE_MISMATCH,
            severity: "error",
            commandId: ADAPTER_COMMAND_ID,
            message: "Nothing to redo",
          },
        };
      }

      const entry = future[0]!;
      const currentSnap = toNotationHistorySnapshot(currentState);
      if (!snapshotsEqual(currentSnap, entry.before)) {
        return {
          ok: false,
          diagnostic: {
            code: EDIT_HISTORY_DIAGNOSTIC_CODES.EDIT_REDO_STATE_MISMATCH,
            severity: "error",
            commandId: ADAPTER_COMMAND_ID,
            message: "Current state does not match expected before-state for redo",
            entityIds: [String(entry.record.transactionId)],
          },
        };
      }

      future = future.slice(1);
      past = [...past, entry];
      return {
        ok: true,
        // Exact after snapshot — stable IDs, no heuristic re-run.
        state: withCommandBusHistoryFields(
          entry.after,
          entry.record.afterRevision
        ),
        entry,
      };
    },
  };
}
