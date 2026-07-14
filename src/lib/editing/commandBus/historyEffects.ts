/**
 * Phase 3A.6 — History undo/redo with invalidation + domain events.
 *
 * Restore is side-effect free until publishHistoryEditEffects runs after a
 * successful adapter restore (mirrors apply-after-commit ordering).
 */

import {
  publishHistoryEditEffects,
  type EditEffectsResult,
} from "./editEffects";
import type { EditHistoryAdapter } from "./historyAdapter";
import type { CommandBusHistoryState } from "./historyState";
import type { EditSystemMapping } from "./invalidationPlan";
import type { EditSideEffectAdapter } from "./sideEffects";
import type { EditCommandDiagnostic } from "./types";

export type ExecuteEditHistoryNavigationInput = {
  currentState: Readonly<CommandBusHistoryState>;
  historyAdapter: EditHistoryAdapter;
  sideEffects: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
};

export type EditHistoryNavigationResult = {
  ok: boolean;
  state: CommandBusHistoryState;
  diagnostics: EditCommandDiagnostic[];
  effects: EditEffectsResult | null;
};

export function executeEditHistoryUndoWithEffects(
  input: ExecuteEditHistoryNavigationInput
): EditHistoryNavigationResult {
  const restored = input.historyAdapter.undo(input.currentState);
  if (!restored.ok) {
    return {
      ok: false,
      state: input.currentState as CommandBusHistoryState,
      diagnostics: [restored.diagnostic],
      effects: null,
    };
  }

  const effects = publishHistoryEditEffects({
    kind: "undo",
    beforeState: input.currentState,
    afterState: restored.state,
    changeSet: restored.entry.record.changeSet,
    revision: restored.entry.record.beforeRevision,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  return {
    ok: true,
    state: restored.state,
    diagnostics: [],
    effects,
  };
}

export function executeEditHistoryRedoWithEffects(
  input: ExecuteEditHistoryNavigationInput
): EditHistoryNavigationResult {
  const restored = input.historyAdapter.redo(input.currentState);
  if (!restored.ok) {
    return {
      ok: false,
      state: input.currentState as CommandBusHistoryState,
      diagnostics: [restored.diagnostic],
      effects: null,
    };
  }

  const effects = publishHistoryEditEffects({
    kind: "redo",
    beforeState: input.currentState,
    afterState: restored.state,
    changeSet: restored.entry.record.changeSet,
    revision: restored.entry.record.afterRevision,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  return {
    ok: true,
    state: restored.state,
    diagnostics: [],
    effects,
  };
}
