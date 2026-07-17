/**
 * Phase 3G.7 — UI/store adapter for Full Score arpeggio and glissando commands.
 */

import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type {
  InstrumentId,
  MeasureId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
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
import { registerFullScoreArpeggioGlissandoHandlers } from "./fullScoreArpeggioGlissandoCommands";
import type { EditHistoryAdapter } from "./historyAdapter";
import type { CommandBusHistoryState } from "./historyState";
import { asEditCommandId, asEditRevision, asEditTransactionId } from "./ids";
import type { EditSystemMapping } from "./invalidationPlan";
import {
  createEditCommandRegistry,
  type EditCommandRegistry,
} from "./registry";
import type { EditSideEffectAdapter } from "./sideEffects";
import { createEditTransaction, type EditTransaction } from "./transaction";
import {
  executeEditTransactionWithHistory,
  type CommandBusExecutionResult,
} from "./executeWithHistory";
import type { EditCommandSource } from "./types";

let sharedRegistry: EditCommandRegistry<CommandBusHistoryState> | null = null;

function arpeggioGlissandoRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  if (!sharedRegistry) {
    sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
    registerFullScoreArpeggioGlissandoHandlers(sharedRegistry);
  }
  return sharedRegistry;
}

export function getFullScoreArpeggioGlissandoRegistry() {
  return arpeggioGlissandoRegistry();
}

export function resetFullScoreArpeggioGlissandoRegistryForTests(): void {
  sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreArpeggioGlissandoHandlers(sharedRegistry);
}

export type RunFullScoreArpeggioGlissandoTransactionInput = {
  snapshot: NotationHistorySnapshot;
  scoreDocument: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings" | "timeline"
  >;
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
};

export function runFullScoreArpeggioGlissandoTransaction(
  input: RunFullScoreArpeggioGlissandoTransactionInput
): CommandBusExecutionResult {
  const revision =
    input.currentRevision ??
    asEditRevision(getCurrentPartPilotEditRevision());
  const currentState = commandBusStateFromNotationSnapshot(
    input.snapshot,
    revision
  );
  const idFactory = createSequentialEditingIdFactory({
    prefix: "fs-ag",
    start: Number(revision) * 1000 + 1,
  });

  const context = createEditCommandContext({
    surface: "fullScore",
    currentRevision: revision,
    readOnly: false,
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
    registry: input.registry ?? arpeggioGlissandoRegistry(),
    historyAdapter: input.historyAdapter,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  if (result.revisionIncremented) {
    setCurrentPartPilotEditRevision(Number(result.state.editRevision));
  }
  return result;
}

export function createArpeggioGlissandoCommandTransaction(input: {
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
      input.commandId ?? `fs-ag-cmd-${String(input.revision)}`
    ),
    type: input.type,
    version: input.version,
    source: input.source ?? "fullScore",
    payload: input.payload,
    expectedRevision: input.revision,
  });
  return createEditTransaction({
    id: asEditTransactionId(
      input.transactionId ?? `fs-ag-tx-${String(input.revision)}`
    ),
    commands: [command],
  });
}

export { createStorePushHistoryAdapter };
