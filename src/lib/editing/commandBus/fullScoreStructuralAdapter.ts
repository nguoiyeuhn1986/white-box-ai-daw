/**
 * Phase 3F.9 — UI/store adapter for Full Score structural measure commands.
 *
 * Constructs envelopes, runs executeEditTransactionWithHistory on surface
 * `"fullScore"`. Domain handlers remain pure; this module is the side-effect
 * boundary for history + revision. Does not change structural domain logic.
 *
 * Imports createStructuralMeasureRegistry from the concrete module (not the
 * structuralEditing barrel) and lazy-inits the registry to avoid circular
 * init with commandBus/index ↔ structuralEditing.
 */

import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type {
  InstrumentId,
  MeasureId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import { createStructuralMeasureRegistry } from "@/lib/structuralEditing/measureRangeCommands";
import {
  getCurrentPartPilotEditRevision,
  setCurrentPartPilotEditRevision,
} from "./currentPartPilotDiagnostics";
import {
  createStorePushHistoryAdapter,
  commandBusStateFromNotationSnapshot,
} from "./currentPartPilotAdapter";
import {
  createEditCommandContext,
  createEditCommandEnvelope,
  createSequentialEditingIdFactory,
} from "./envelope";
import type { EditHistoryAdapter } from "./historyAdapter";
import type { CommandBusHistoryState } from "./historyState";
import { asEditCommandId, asEditRevision, asEditTransactionId } from "./ids";
import type { EditSystemMapping } from "./invalidationPlan";
import type { EditCommandRegistry } from "./registry";
import type { EditSideEffectAdapter } from "./sideEffects";
import { createEditTransaction, type EditTransaction } from "./transaction";
import {
  executeEditTransactionWithHistory,
  type CommandBusExecutionResult,
} from "./executeWithHistory";
import type { EditCommandSource } from "./types";

let sharedRegistry: EditCommandRegistry<CommandBusHistoryState> | null = null;

function structuralRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  if (!sharedRegistry) {
    sharedRegistry = createStructuralMeasureRegistry();
  }
  return sharedRegistry;
}

export function getFullScoreStructuralRegistry() {
  return structuralRegistry();
}

/** Test helper: reset registry to a fresh structural measure registry. */
export function resetFullScoreStructuralRegistryForTests(): void {
  sharedRegistry = createStructuralMeasureRegistry();
}

export type FullScoreStructuralDocumentSlice = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings"
>;

export type RunFullScoreStructuralTransactionInput = {
  snapshot: NotationHistorySnapshot;
  scoreDocument: FullScoreStructuralDocumentSlice;
  measures?: readonly { id: MeasureId; order: number }[];
  measureBeats?: number;
  transaction: EditTransaction;
  historyAdapter: EditHistoryAdapter;
  sideEffects?: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
  activeInstrumentId?: InstrumentId;
  source?: EditCommandSource;
  currentRevision?: ReturnType<typeof asEditRevision>;
  registry?: EditCommandRegistry<CommandBusHistoryState>;
  readOnly?: boolean;
};

/**
 * Execute one structural EditTransaction on surface `"fullScore"`.
 * Rejected / failed commits leave history and revision untouched.
 */
export function runFullScoreStructuralTransaction(
  input: RunFullScoreStructuralTransactionInput
): CommandBusExecutionResult {
  const revision =
    input.currentRevision ??
    asEditRevision(getCurrentPartPilotEditRevision());
  const currentState = commandBusStateFromNotationSnapshot(
    input.snapshot,
    revision
  );
  const idFactory = createSequentialEditingIdFactory({
    prefix: "fs-struct",
    start: Number(revision) * 1000 + 1,
  });

  const context = createEditCommandContext({
    surface: "fullScore",
    currentRevision: revision,
    readOnly: input.readOnly ?? false,
    idFactory,
    activeInstrumentId: input.activeInstrumentId,
    scoreDocument: input.scoreDocument,
    measures: input.measures,
    measureBeats: input.measureBeats,
  });

  const result = executeEditTransactionWithHistory({
    currentState,
    transaction: input.transaction,
    context,
    registry: input.registry ?? structuralRegistry(),
    historyAdapter: input.historyAdapter,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  if (result.revisionIncremented) {
    setCurrentPartPilotEditRevision(Number(result.state.editRevision));
  }
  return result;
}

export function createStructuralCommandTransaction(input: {
  type: string;
  version: number;
  payload: unknown;
  revision: ReturnType<typeof asEditRevision>;
  source?: EditCommandSource;
  commandId?: string;
  transactionId?: string;
}): EditTransaction {
  const command = createEditCommandEnvelope({
    id: asEditCommandId(
      input.commandId ?? `fs-struct-cmd-${String(input.revision)}`
    ),
    type: input.type,
    version: input.version,
    source: input.source ?? "fullScore",
    payload: input.payload,
    expectedRevision: input.revision,
  });
  return createEditTransaction({
    id: asEditTransactionId(
      input.transactionId ?? `fs-struct-tx-${String(input.revision)}`
    ),
    commands: [command],
  });
}

export { createStorePushHistoryAdapter };
