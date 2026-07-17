/**
 * Phase 3G.8 — Command-bus adapter for multi-scope mark transactions.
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
} from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import {
  createStorePushHistoryAdapter,
  commandBusStateFromNotationSnapshot,
} from "@/lib/editing/commandBus/currentPartPilotAdapter";
import {
  createEditCommandContext,
  createSequentialEditingIdFactory,
} from "@/lib/editing/commandBus/envelope";
import { registerFullScoreArticulationDynamicHandlers } from "@/lib/editing/commandBus/fullScoreArticulationDynamicCommands";
import { registerFullScoreHairpinExpressionHandlers } from "@/lib/editing/commandBus/fullScoreHairpinExpressionCommands";
import { registerFullScorePedalOttavaTremoloHandlers } from "@/lib/editing/commandBus/fullScorePedalOttavaTremoloCommands";
import type { EditHistoryAdapter } from "@/lib/editing/commandBus/historyAdapter";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import { asEditRevision } from "@/lib/editing/commandBus/ids";
import type { EditSystemMapping } from "@/lib/editing/commandBus/invalidationPlan";
import {
  createEditCommandRegistry,
  type EditCommandRegistry,
} from "@/lib/editing/commandBus/registry";
import type { EditSideEffectAdapter } from "@/lib/editing/commandBus/sideEffects";
import type { EditCommandSource } from "@/lib/editing/commandBus/types";
import {
  executeMultiScopeNotationMutation,
  type ExecuteMultiScopeNotationMutationResult,
} from "@/lib/fullScoreMultiScopeMarks/executeMultiScopeNotationMutation";
import type { MultiScopeNotationPlanResult } from "@/lib/fullScoreMultiScopeMarks/types";

let sharedRegistry: EditCommandRegistry<CommandBusHistoryState> | null = null;

function multiScopeMarksRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  if (!sharedRegistry) {
    sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
    registerFullScoreArticulationDynamicHandlers(sharedRegistry);
    registerFullScoreHairpinExpressionHandlers(sharedRegistry);
    registerFullScorePedalOttavaTremoloHandlers(sharedRegistry);
  }
  return sharedRegistry;
}

export function getFullScoreMultiScopeMarksRegistry() {
  return multiScopeMarksRegistry();
}

export function resetFullScoreMultiScopeMarksRegistryForTests(): void {
  sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreArticulationDynamicHandlers(sharedRegistry);
  registerFullScoreHairpinExpressionHandlers(sharedRegistry);
  registerFullScorePedalOttavaTremoloHandlers(sharedRegistry);
}

export type RunFullScoreMultiScopeMarksTransactionInput = {
  snapshot: NotationHistorySnapshot;
  scoreDocument: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings" | "timeline"
  >;
  measures?: readonly { id: MeasureId; order: number }[];
  measureBeats?: number;
  plan: MultiScopeNotationPlanResult;
  historyAdapter: EditHistoryAdapter;
  sideEffects?: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
  activeInstrumentId?: InstrumentId;
  source?: EditCommandSource;
  currentRevision?: ReturnType<typeof asEditRevision>;
  registry?: EditCommandRegistry<CommandBusHistoryState>;
};

export function runFullScoreMultiScopeMarksTransaction(
  input: RunFullScoreMultiScopeMarksTransactionInput
): ExecuteMultiScopeNotationMutationResult {
  const revision =
    input.currentRevision ??
    asEditRevision(getCurrentPartPilotEditRevision());
  const currentState = commandBusStateFromNotationSnapshot(
    input.snapshot,
    revision
  );

  const context = createEditCommandContext({
    surface: "fullScore",
    currentRevision: revision,
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({
      prefix: "fs-msm",
      start: Number(revision) * 1000 + 1,
    }),
    activeInstrumentId: input.activeInstrumentId,
    scoreDocument: input.scoreDocument,
    measures: input.measures,
    measureBeats: input.measureBeats,
  });

  const result = executeMultiScopeNotationMutation({
    currentState,
    plan: input.plan,
    context,
    registry: input.registry ?? multiScopeMarksRegistry(),
    historyAdapter: input.historyAdapter,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  if (result.revisionIncremented) {
    setCurrentPartPilotEditRevision(Number(result.state.editRevision));
  }
  return result;
}

export { createStorePushHistoryAdapter, createSequentialEditingIdFactory };
