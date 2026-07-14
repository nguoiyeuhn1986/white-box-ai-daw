/**
 * Phase 3A.1 — Command result constructors.
 *
 * rejected / noop must return the identical state reference (no mutation).
 */

import { EMPTY_EDIT_CHANGE_SET } from "./changeSet";
import type {
  EditChangeSet,
  EditCommandDiagnostic,
  EditCommandResult,
} from "./types";

export function appliedEditResult<TState>(
  state: TState,
  changeSet: EditChangeSet,
  diagnostics: readonly EditCommandDiagnostic[] = []
): EditCommandResult<TState> {
  return {
    status: "applied",
    state,
    changeSet,
    diagnostics,
  };
}

export function noopEditResult<TState>(
  state: TState,
  diagnostics: readonly EditCommandDiagnostic[] = []
): EditCommandResult<TState> {
  return {
    status: "noop",
    state,
    changeSet: EMPTY_EDIT_CHANGE_SET,
    diagnostics,
  };
}

export function rejectedEditResult<TState>(
  state: TState,
  diagnostics: readonly EditCommandDiagnostic[]
): EditCommandResult<TState> {
  return {
    status: "rejected",
    state,
    changeSet: EMPTY_EDIT_CHANGE_SET,
    diagnostics,
  };
}
