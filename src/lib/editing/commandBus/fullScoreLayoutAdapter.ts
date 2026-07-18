/**
 * Phase 3J.9 — UI/store adapter for Full Score / Current Part layout commands.
 */

import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { createEngravingLayoutEditingRegistry } from "@/lib/engravingLayoutEditing";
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

function layoutRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  if (!sharedRegistry) {
    sharedRegistry = createEngravingLayoutEditingRegistry();
  }
  return sharedRegistry;
}

export function getFullScoreLayoutRegistry() {
  return layoutRegistry();
}

export function resetFullScoreLayoutRegistryForTests(): void {
  sharedRegistry = createEngravingLayoutEditingRegistry();
}

export type FullScoreLayoutDocumentSlice = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings" | "groups" | "timeline"
>;

export type RunFullScoreLayoutTransactionInput = {
  snapshot: NotationHistorySnapshot;
  scoreDocument: FullScoreLayoutDocumentSlice;
  transaction: EditTransaction;
  historyAdapter: EditHistoryAdapter;
  sideEffects?: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
  source?: EditCommandSource;
  surface?: "fullScore" | "currentPart" | "headless";
  currentRevision?: ReturnType<typeof asEditRevision>;
  registry?: EditCommandRegistry<CommandBusHistoryState>;
  readOnly?: boolean;
};

export function runFullScoreLayoutTransaction(
  input: RunFullScoreLayoutTransactionInput
): CommandBusExecutionResult {
  const revision =
    input.currentRevision ??
    asEditRevision(getCurrentPartPilotEditRevision());
  const currentState = commandBusStateFromNotationSnapshot(
    input.snapshot,
    revision
  );
  const idFactory = createSequentialEditingIdFactory({
    prefix: "fs-lay",
    start: Number(revision) * 1000 + 1,
  });

  const context = createEditCommandContext({
    surface: input.surface ?? "fullScore",
    currentRevision: revision,
    readOnly: input.readOnly ?? false,
    idFactory,
    scoreDocument: input.scoreDocument,
  });

  const result = executeEditTransactionWithHistory({
    currentState,
    transaction: input.transaction,
    context,
    registry: input.registry ?? layoutRegistry(),
    historyAdapter: input.historyAdapter,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  if (result.revisionIncremented) {
    setCurrentPartPilotEditRevision(Number(result.state.editRevision));
  }
  return result;
}

export function createLayoutCommandTransaction(input: {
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
      input.commandId ?? `fs-lay-cmd-${String(input.revision)}`
    ),
    type: input.type,
    version: input.version,
    source: input.source ?? "fullScore",
    payload: input.payload,
    expectedRevision: input.revision,
  });
  return createEditTransaction({
    id: asEditTransactionId(
      input.transactionId ?? `fs-lay-tx-${String(input.revision)}`
    ),
    commands: [command],
  });
}

export { createStorePushHistoryAdapter };
