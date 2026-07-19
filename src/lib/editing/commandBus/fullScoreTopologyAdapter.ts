/**
 * Phase 3H.2 — UI/store adapter for ADD/REMOVE instrument topology commands.
 */

import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type {
  InstrumentId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import { createAddRemoveInstrumentRegistry } from "@/lib/instrumentTopology/registerAddRemoveInstrumentCommands";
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

function topologyRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  if (!sharedRegistry) {
    sharedRegistry = createAddRemoveInstrumentRegistry();
  }
  return sharedRegistry;
}

export function getFullScoreTopologyRegistry() {
  return topologyRegistry();
}

export function resetFullScoreTopologyRegistryForTests(): void {
  sharedRegistry = createAddRemoveInstrumentRegistry();
}

export type FullScoreTopologyDocumentSlice = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings" | "groups"
> & {
  divisiStructures?: OrchestralScoreDocument["divisiStructures"];
  instrumentDoublings?: OrchestralScoreDocument["instrumentDoublings"];
  instrumentChanges?: OrchestralScoreDocument["instrumentChanges"];
  cueDirectives?: OrchestralScoreDocument["cueDirectives"];
  partDefinitions?: OrchestralScoreDocument["partDefinitions"];
  condensingGroups?: OrchestralScoreDocument["condensingGroups"];
  percussionMaps?: OrchestralScoreDocument["percussionMaps"];
  instrumentTranspositionPolicies?: OrchestralScoreDocument["instrumentTranspositionPolicies"];
  staffClefPolicies?: OrchestralScoreDocument["staffClefPolicies"];
  staffTypePolicies?: OrchestralScoreDocument["staffTypePolicies"];
};

export type RunFullScoreTopologyTransactionInput = {
  snapshot: NotationHistorySnapshot;
  scoreDocument: FullScoreTopologyDocumentSlice;
  transaction: EditTransaction;
  historyAdapter: EditHistoryAdapter;
  sideEffects?: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
  activeInstrumentId?: InstrumentId;
  /** All project instruments — allows REMOVE of non-active parts. */
  availableInstrumentIds?: readonly InstrumentId[];
  /** Measure ids allowed for anchored topology commands (Phase 3H.6). */
  availableMeasureIds?: readonly string[];
  source?: EditCommandSource;
  currentRevision?: ReturnType<typeof asEditRevision>;
  registry?: EditCommandRegistry<CommandBusHistoryState>;
  readOnly?: boolean;
  projectId?: string;
};

export function runFullScoreTopologyTransaction(
  input: RunFullScoreTopologyTransactionInput
): CommandBusExecutionResult {
  const revision =
    input.currentRevision ??
    asEditRevision(getCurrentPartPilotEditRevision());
  const currentState = commandBusStateFromNotationSnapshot(
    input.snapshot,
    revision
  );
  const idFactory = createSequentialEditingIdFactory({
    prefix: "fs-topo",
    start: Number(revision) * 1000 + 1,
  });

  const context = createEditCommandContext({
    surface: "fullScore",
    currentRevision: revision,
    readOnly: input.readOnly ?? false,
    idFactory,
    activeInstrumentId: input.activeInstrumentId,
    availableScope: input.availableInstrumentIds
      ? {
          instrumentIds: [...input.availableInstrumentIds],
          measureIds: [...(input.availableMeasureIds ?? [])],
        }
      : undefined,
    scoreDocument: input.scoreDocument,
  });

  const result = executeEditTransactionWithHistory({
    currentState,
    transaction: input.transaction,
    context,
    registry: input.registry ?? topologyRegistry(),
    historyAdapter: input.historyAdapter,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  if (result.revisionIncremented) {
    setCurrentPartPilotEditRevision(Number(result.state.editRevision));
  }
  return result;
}

export function createTopologyCommandTransaction(input: {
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
      input.commandId ?? `fs-topo-cmd-${String(input.revision)}`
    ),
    type: input.type,
    version: input.version,
    source: input.source ?? "fullScore",
    payload: input.payload,
    expectedRevision: input.revision,
  });
  return createEditTransaction({
    id: asEditTransactionId(
      input.transactionId ?? `fs-topo-tx-${String(input.revision)}`
    ),
    commands: [command],
  });
}

export { createStorePushHistoryAdapter };
