/**
 * Phase 3A.7 — UI/store adapter for Current Part pilot commands.
 *
 * Constructs envelopes, runs executeEditTransactionWithHistory, and returns
 * patches for the store. Handlers remain pure; this module is the side-effect
 * boundary for Zustand wiring.
 */

import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type { NotationVoiceDefinition, VoiceOrdinal } from "@/lib/notation/voices/types";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import {
  asInstrumentId,
  asNoteId,
  asStaffId,
  asVoiceId,
  type InstrumentId,
  type NoteId,
  type OrchestralScoreDocument,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import {
  ASSIGN_NOTES_TO_VOICE_V1,
  CURRENT_PART_PILOT_COMMAND_VERSION,
  MOVE_NOTES_TO_STAFF_V1,
  registerCurrentPartPilotHandlers,
  type AssignNotesToVoiceV1Command,
  type MoveNotesToStaffV1Command,
} from "./currentPartPilotCommands";
import {
  getCurrentPartPilotEditRevision,
  recordCurrentPartPilotDevMetadata,
  setCurrentPartPilotEditRevision,
} from "./currentPartPilotDiagnostics";
import { createEditCommandContext } from "./envelope";
import { createEditCommandEnvelope } from "./envelope";
import {
  createInMemoryEditHistoryAdapter,
  type EditHistoryAdapter,
  type EditHistoryAdapterCommitResult,
  type EditHistoryAdapterRestoreResult,
  type EditHistoryEntry,
} from "./historyAdapter";
import {
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "./historyState";
import { asEditRevision, type EditRevision } from "./ids";
import type { EditSystemMapping } from "./invalidationPlan";
import { createEditCommandRegistry } from "./registry";
import {
  createInMemoryEditSideEffectAdapter,
  createInMemoryEditSideEffectState,
  type EditSideEffectAdapter,
  type InMemoryEditSideEffectState,
} from "./sideEffects";
import {
  createEditTransaction,
  type EditTransaction,
} from "./transaction";
import {
  executeEditTransactionWithHistory,
  type CommandBusExecutionResult,
} from "./executeWithHistory";
import { createSequentialEditingIdFactory } from "./envelope";
import type { EditCommandSource } from "./types";

let sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
registerCurrentPartPilotHandlers(sharedRegistry);

export function getCurrentPartPilotRegistry() {
  return sharedRegistry;
}

/** Test helper: reset registry to a fresh instance with pilot handlers. */
export function resetCurrentPartPilotRegistryForTests(): void {
  sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
  registerCurrentPartPilotHandlers(sharedRegistry);
}

export type CurrentPartScoreDocumentSlice = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings"
>;

/**
 * History adapter that only implements commit via the store's notation
 * history capture hook. Undo/Redo remain on the store's NotationHistorySnapshot
 * stacks for mixed edits.
 */
export function createStorePushHistoryAdapter(hooks: {
  captureBeforeMutation: () => void;
}): EditHistoryAdapter {
  const inner = createInMemoryEditHistoryAdapter({ maxPastDepth: 31 });
  return {
    maxPastDepth: inner.maxPastDepth,
    getPastLength: () => inner.getPastLength(),
    getFutureLength: () => inner.getFutureLength(),
    getEntries: () => inner.getEntries(),
    pushLegacySnapshot: (snapshot) => inner.pushLegacySnapshot(snapshot),
    commitApplied(input): EditHistoryAdapterCommitResult {
      hooks.captureBeforeMutation();
      return inner.commitApplied(input);
    },
    undo(currentState): EditHistoryAdapterRestoreResult {
      return inner.undo(currentState);
    },
    redo(currentState): EditHistoryAdapterRestoreResult {
      return inner.redo(currentState);
    },
  };
}

export function commandBusStateFromNotationSnapshot(
  snapshot: NotationHistorySnapshot,
  revision?: EditRevision
): CommandBusHistoryState {
  const rev =
    revision ?? asEditRevision(getCurrentPartPilotEditRevision());
  return withCommandBusHistoryFields(snapshot, rev);
}

export type RunCurrentPartPilotTransactionInput = {
  snapshot: NotationHistorySnapshot;
  scoreDocument: CurrentPartScoreDocumentSlice;
  voiceDefinitions?: readonly NotationVoiceDefinition[];
  transaction: EditTransaction;
  sourceSurface?: "currentPart" | "fullScore" | "headless";
  source?: EditCommandSource;
  activeInstrumentId?: InstrumentId;
  historyAdapter: EditHistoryAdapter;
  sideEffects?: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
  readOnly?: boolean;
};

export function runCurrentPartPilotTransaction(
  input: RunCurrentPartPilotTransactionInput
): CommandBusExecutionResult {
  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const currentState = commandBusStateFromNotationSnapshot(
    input.snapshot,
    revision
  );
  const idFactory = createSequentialEditingIdFactory({
    prefix: "cp-pilot",
    start: getCurrentPartPilotEditRevision() * 1000 + 1,
  });

  const context = createEditCommandContext({
    surface: input.sourceSurface ?? "currentPart",
    currentRevision: revision,
    readOnly: input.readOnly ?? false,
    idFactory,
    activeInstrumentId:
      input.activeInstrumentId ??
      (input.transaction.commands[0]?.payload as { instrumentId?: InstrumentId })
        ?.instrumentId,
    scoreDocument: input.scoreDocument,
    voiceDefinitions: input.voiceDefinitions,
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

  const firstType = input.transaction.commands[0]?.type ?? null;
  const affectedNoteCount = result.transactionResult.changeSet.noteIds.length;
  recordCurrentPartPilotDevMetadata({
    lastCommandType: firstType,
    transactionId: input.transaction.id,
    resultStatus: result.status,
    revision: result.revisionIncremented
      ? result.state.editRevision
      : asEditRevision(getCurrentPartPilotEditRevision()),
    affectedNoteCount,
  });

  return result;
}

export function createMoveNotesToStaffTransaction(input: {
  transactionId: ReturnType<typeof import("./ids").asEditTransactionId>;
  commandId: ReturnType<typeof import("./ids").asEditCommandId>;
  instrumentId: InstrumentId | string;
  noteIds: readonly (NoteId | string)[];
  targetStaffId: StaffId | string;
  source?: EditCommandSource;
}): EditTransaction {
  const command: MoveNotesToStaffV1Command = createEditCommandEnvelope({
    id: input.commandId,
    type: MOVE_NOTES_TO_STAFF_V1,
    version: CURRENT_PART_PILOT_COMMAND_VERSION,
    source: input.source ?? "currentPart",
    payload: {
      instrumentId: asInstrumentId(String(input.instrumentId)),
      noteIds: input.noteIds.map((id) => asNoteId(String(id))),
      targetStaffId: asStaffId(String(input.targetStaffId)),
    },
  });
  return createEditTransaction({
    id: input.transactionId,
    commands: [command],
    label: MOVE_NOTES_TO_STAFF_V1,
  });
}

export function createAssignNotesToVoiceTransaction(input: {
  transactionId: ReturnType<typeof import("./ids").asEditTransactionId>;
  commands: readonly {
    commandId: ReturnType<typeof import("./ids").asEditCommandId>;
    instrumentId: InstrumentId | string;
    noteIds: readonly (NoteId | string)[];
    targetVoiceId: VoiceId | string;
  }[];
  source?: EditCommandSource;
}): EditTransaction {
  const envelopes: AssignNotesToVoiceV1Command[] = input.commands.map((cmd) =>
    createEditCommandEnvelope({
      id: cmd.commandId,
      type: ASSIGN_NOTES_TO_VOICE_V1,
      version: CURRENT_PART_PILOT_COMMAND_VERSION,
      source: input.source ?? "currentPart",
      payload: {
        instrumentId: asInstrumentId(String(cmd.instrumentId)),
        noteIds: cmd.noteIds.map((id) => asNoteId(String(id))),
        targetVoiceId: asVoiceId(String(cmd.targetVoiceId)),
      },
    })
  );
  return createEditTransaction({
    id: input.transactionId,
    commands: envelopes,
    label: ASSIGN_NOTES_TO_VOICE_V1,
  });
}

/**
 * Group selected notes by the Voice N definition on each note's physical staff.
 * Preserves Current Part ordinal semantics with exact VoiceId payloads.
 */
export function groupNotesByVoiceOrdinal(input: {
  noteIds: readonly string[];
  targetOrdinal: VoiceOrdinal;
  instrumentId: string;
  tracks: NotationHistorySnapshot["tracks"];
  noteRouting: NotationHistorySnapshot["noteRouting"];
  voiceDefinitions: readonly NotationVoiceDefinition[];
  scoreDocument: CurrentPartScoreDocumentSlice;
}): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  const sorted = [...input.noteIds].sort((a, b) => a.localeCompare(b));

  for (const noteId of sorted) {
    const note =
      input.tracks.strings.find((n) => n.id === noteId) ??
      input.tracks.woodwinds.find((n) => n.id === noteId) ??
      input.tracks.brass.find((n) => n.id === noteId) ??
      input.tracks.percussion.find((n) => n.id === noteId);
    if (!note) continue;

    const staffId = resolveStaffForNote(
      note,
      input.scoreDocument,
      input.noteRouting
    );
    if (!staffId) continue;

    const voice = input.voiceDefinitions.find(
      (v) =>
        v.enabled &&
        v.ordinal === input.targetOrdinal &&
        String(v.homeStaffId) === String(staffId)
    );
    if (!voice) continue;

    const key = String(voice.id);
    const list = groups.get(key) ?? [];
    list.push(noteId);
    groups.set(key, list);
  }

  return groups;
}

export function createPilotSideEffectRecorder(): {
  state: InMemoryEditSideEffectState;
  adapter: EditSideEffectAdapter;
} {
  const state = createInMemoryEditSideEffectState();
  return {
    state,
    adapter: createInMemoryEditSideEffectAdapter(state),
  };
}

/** @internal expose entry type for tests */
export type { EditHistoryEntry };
