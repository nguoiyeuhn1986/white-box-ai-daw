/**
 * Phase 3C.6 — UI/store adapter for Full Score allowlisted insert commands.
 *
 * Constructs envelopes, runs executeEditTransactionWithHistory, and returns
 * patches. Handlers remain pure; this module is the side-effect boundary.
 */

import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type {
  InstrumentId,
  MeasureId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import type { FullScoreInputRoutingDocument } from "@/lib/fullScoreInput/resolveInputRouting";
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
import {
  FULL_SCORE_CHORD_COMMAND_VERSION,
  INSERT_FULL_SCORE_CHORD_V1,
  type InsertFullScoreChordPayloadV1,
} from "./fullScoreChordCommands";
import {
  FULL_SCORE_INSERT_COMMAND_VERSION,
  INSERT_FULL_SCORE_NOTE_V1,
  registerFullScoreInsertHandlers,
  type InsertFullScoreNotePayloadV1,
} from "./fullScoreInsertCommands";
import type { EditHistoryAdapter } from "./historyAdapter";
import type { CommandBusHistoryState } from "./historyState";
import { asEditCommandId, asEditRevision, asEditTransactionId } from "./ids";
import type { EditSystemMapping } from "./invalidationPlan";
import { createEditCommandRegistry } from "./registry";
import type { EditSideEffectAdapter } from "./sideEffects";
import { createEditTransaction, type EditTransaction } from "./transaction";
import {
  executeEditTransactionWithHistory,
  type CommandBusExecutionResult,
} from "./executeWithHistory";
import type { EditCommandSource } from "./types";

let sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
registerFullScoreInsertHandlers(sharedRegistry);

export function getFullScoreInsertRegistry() {
  return sharedRegistry;
}

/** Test helper: reset registry to a fresh instance with insert handlers. */
export function resetFullScoreInsertRegistryForTests(): void {
  sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreInsertHandlers(sharedRegistry);
}

export type FullScoreInsertDocumentSlice = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings"
>;

export type RunFullScoreInsertTransactionInput = {
  snapshot: NotationHistorySnapshot;
  scoreDocument: FullScoreInsertDocumentSlice | FullScoreInputRoutingDocument;
  voiceDefinitions?: readonly NotationVoiceDefinition[];
  measures?: readonly { id: MeasureId; order: number }[];
  measureBeats?: number;
  transaction: EditTransaction;
  historyAdapter: EditHistoryAdapter;
  sideEffects?: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
  activeInstrumentId?: InstrumentId;
  source?: EditCommandSource;
  currentRevision?: ReturnType<typeof asEditRevision>;
};

export function runFullScoreInsertTransaction(
  input: RunFullScoreInsertTransactionInput
): CommandBusExecutionResult {
  const revision =
    input.currentRevision ??
    asEditRevision(getCurrentPartPilotEditRevision());
  const currentState = commandBusStateFromNotationSnapshot(
    input.snapshot,
    revision
  );
  const idFactory = createSequentialEditingIdFactory({
    prefix: "fs-insert",
    start: Number(revision) * 1000 + 1,
  });

  const payloadInstrument =
    (
      input.transaction.commands[0]?.payload as
        | { instrumentId?: InstrumentId }
        | undefined
    )?.instrumentId ?? undefined;

  const context = createEditCommandContext({
    surface: "fullScore",
    currentRevision: revision,
    readOnly: false,
    idFactory,
    activeInstrumentId: input.activeInstrumentId ?? payloadInstrument,
    scoreDocument: input.scoreDocument as FullScoreInsertDocumentSlice,
    voiceDefinitions: input.voiceDefinitions,
    measures: input.measures,
    measureBeats: input.measureBeats,
  });

  const result = executeEditTransactionWithHistory({
    currentState,
    transaction: input.transaction,
    context,
    registry: sharedRegistry,
    historyAdapter: input.historyAdapter,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  if (result.revisionIncremented) {
    setCurrentPartPilotEditRevision(Number(result.state.editRevision));
  }

  return result;
}

export function createInsertFullScoreNoteTransaction(input: {
  transactionId?: ReturnType<typeof asEditTransactionId>;
  commandId?: ReturnType<typeof asEditCommandId>;
  payload: InsertFullScoreNotePayloadV1;
  source?: EditCommandSource;
  expectedRevision?: ReturnType<typeof asEditRevision>;
}): EditTransaction {
  const command = createEditCommandEnvelope({
    id: input.commandId ?? asEditCommandId(`cmd-fs-note-${String(input.payload.noteId)}`),
    type: INSERT_FULL_SCORE_NOTE_V1,
    version: FULL_SCORE_INSERT_COMMAND_VERSION,
    source: input.source ?? "fullScore",
    payload: input.payload,
    ...(input.expectedRevision !== undefined
      ? { expectedRevision: input.expectedRevision }
      : {}),
  });
  return createEditTransaction({
    id:
      input.transactionId ??
      asEditTransactionId(`tx-fs-note-${String(input.payload.noteId)}`),
    commands: [command],
    label: INSERT_FULL_SCORE_NOTE_V1,
  });
}

export function createInsertFullScoreChordTransaction(input: {
  transactionId?: ReturnType<typeof asEditTransactionId>;
  commandId?: ReturnType<typeof asEditCommandId>;
  payload: InsertFullScoreChordPayloadV1;
  source?: EditCommandSource;
  expectedRevision?: ReturnType<typeof asEditRevision>;
}): EditTransaction {
  const firstId = input.payload.notes[0]?.noteId ?? "chord";
  const command = createEditCommandEnvelope({
    id: input.commandId ?? asEditCommandId(`cmd-fs-chord-${String(firstId)}`),
    type: INSERT_FULL_SCORE_CHORD_V1,
    version: FULL_SCORE_CHORD_COMMAND_VERSION,
    source: input.source ?? "fullScore",
    payload: input.payload,
    ...(input.expectedRevision !== undefined
      ? { expectedRevision: input.expectedRevision }
      : {}),
  });
  return createEditTransaction({
    id:
      input.transactionId ??
      asEditTransactionId(`tx-fs-chord-${String(firstId)}`),
    commands: [command],
    label: INSERT_FULL_SCORE_CHORD_V1,
  });
}

export { createStorePushHistoryAdapter };
