/**
 * Phase 3E.5 — DELETE_RANGE_V1 / DUPLICATE_RANGE_V1 / TRANSPOSE_RANGE_V1.
 *
 * Built on Phase 3D multi-scope delete/repitch and Phase 3E clipboard paste.
 * No measure insert/delete, no time collapse, no UI wiring.
 */

import {
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createSequentialEditingIdFactory,
  EMPTY_EDIT_CHANGE_SET,
  EMPTY_EDIT_INVALIDATION_PLAN,
  registerFullScoreDeleteHandlers,
  registerFullScoreRepitchHandlers,
  type CommandBusHistoryState,
  type EditChangeSet,
  type EditCommandContext,
  type EditCommandDiagnostic,
  type EditCommandEnvelope,
  type EditCommandId,
  type EditCommandRegistry,
  type EditCommandSource,
  type EditHistoryAdapter,
  type EditInvalidationPlan,
  type EditSystemMapping,
} from "@/lib/editing/commandBus";
import { isUnpitchedPercussionInstrument } from "@/lib/engraving/systemStartKeySignaturePolicy";
import { buildRepitchChangesFromTransposeInterval } from "@/lib/fullScoreEdit/pitchEdit";
import {
  executeFullScoreMultiScopeEdit,
  planFullScoreMultiScopeEdit,
} from "@/lib/fullScoreEditing";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type { MeasureId, NoteId } from "@/types/orchestralScore";
import type { Note } from "@/types/music";
import { buildClipboardFragmentFromScope } from "./buildFragmentFromScope";
import {
  executePasteClipboardV1,
  type PasteClipboardResult,
} from "./pasteCommands";
import type { ClipboardPasteContext } from "./pasteTypes";
import {
  normalizeMutationSelectionForRange,
  selectionToClipboardScope,
  type RangeSelectionDiagnostic,
} from "./rangeSelection";
import {
  RANGE_COMMAND_VERSION,
  RANGE_DIAGNOSTIC_CODES,
  type DeleteRangePayloadV1,
  type DuplicateRangePayloadV1,
  type NormalizedMutationSelection,
  type TransposeRangePayloadV1,
} from "./rangeTypes";
import { mutationTargetFromClipboardSelectionScope } from "./selectionScope";
import type { EditCommandScoreDocumentSlice } from "@/lib/editing/commandBus/types";
import { clipboardStaleSelectionDiagnostic } from "./clipboardHistorySync";

export const DELETE_RANGE_V1 = "DELETE_RANGE_V1" as const;
export const DUPLICATE_RANGE_V1 = "DUPLICATE_RANGE_V1" as const;
export const TRANSPOSE_RANGE_V1 = "TRANSPOSE_RANGE_V1" as const;

export type DeleteRangeCommandV1 = EditCommandEnvelope<
  typeof DELETE_RANGE_V1,
  DeleteRangePayloadV1
>;
export type DuplicateRangeCommandV1 = EditCommandEnvelope<
  typeof DUPLICATE_RANGE_V1,
  DuplicateRangePayloadV1
>;
export type TransposeRangeCommandV1 = EditCommandEnvelope<
  typeof TRANSPOSE_RANGE_V1,
  TransposeRangePayloadV1
>;

export type RangeCommandMeasures = readonly {
  id: MeasureId;
  order: number;
}[];

type RangeCommandBaseResult = {
  status: "applied" | "rejected";
  state: CommandBusHistoryState;
  changeSet: EditChangeSet;
  diagnostics: EditCommandDiagnostic[];
  historyEntryCreated: boolean;
  revisionIncremented: boolean;
  invalidationPlan: EditInvalidationPlan;
};

export type DeleteRangeResult = RangeCommandBaseResult & {
  command: DeleteRangeCommandV1;
  /** Note IDs that were targeted for deletion. */
  deletedNoteIds: NoteId[];
};

export type DuplicateRangeResult = RangeCommandBaseResult & {
  command: DuplicateRangeCommandV1;
  /** Newly generated destination note IDs (empty on reject). */
  generatedNoteIds: NoteId[];
  /** Source note IDs that remain unchanged. */
  sourceNoteIds: NoteId[];
};

export type TransposeRangeResult = RangeCommandBaseResult & {
  command: TransposeRangeCommandV1;
  /** Same canonical note IDs as selection (pitch-only). */
  transposedNoteIds: NoteId[];
};

function toEditDiagnostics(
  commandId: EditCommandId,
  diagnostics: readonly RangeSelectionDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId,
    message: d.message,
    entityIds: d.entityIds,
  }));
}

function rejectedBase(
  state: CommandBusHistoryState,
  diagnostics: EditCommandDiagnostic[]
): Omit<RangeCommandBaseResult, never> {
  return {
    status: "rejected",
    state,
    changeSet: EMPTY_EDIT_CHANGE_SET,
    diagnostics,
    historyEntryCreated: false,
    revisionIncremented: false,
    invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
  };
}

function createDeleteEnvelope(
  payload: DeleteRangePayloadV1,
  source: EditCommandSource,
  idFactory = createSequentialEditingIdFactory({ prefix: "del-range" })
): DeleteRangeCommandV1 {
  return createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: DELETE_RANGE_V1,
    version: RANGE_COMMAND_VERSION,
    source,
    payload,
  });
}

function createDuplicateEnvelope(
  payload: DuplicateRangePayloadV1,
  source: EditCommandSource,
  idFactory = createSequentialEditingIdFactory({ prefix: "dup-range" })
): DuplicateRangeCommandV1 {
  return createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: DUPLICATE_RANGE_V1,
    version: RANGE_COMMAND_VERSION,
    source,
    payload,
  });
}

function createTransposeEnvelope(
  payload: TransposeRangePayloadV1,
  source: EditCommandSource,
  idFactory = createSequentialEditingIdFactory({ prefix: "xpose-range" })
): TransposeRangeCommandV1 {
  return createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: TRANSPOSE_RANGE_V1,
    version: RANGE_COMMAND_VERSION,
    source,
    payload,
  });
}

function defaultDeleteRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  const registered = registerFullScoreDeleteHandlers(registry);
  if (!registered.ok) {
    throw new Error("Failed to register delete handlers for DELETE_RANGE_V1");
  }
  return registry;
}

function defaultRepitchRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  const registered = registerFullScoreRepitchHandlers(registry);
  if (!registered.ok) {
    throw new Error(
      "Failed to register repitch handlers for TRANSPOSE_RANGE_V1"
    );
  }
  return registry;
}

function collectPitchesByNoteId(
  state: CommandBusHistoryState,
  noteIds: readonly NoteId[]
): Map<string, string> | null {
  const wanted = new Set(noteIds.map(String));
  const map = new Map<string, string>();
  for (const notes of Object.values(state.tracks)) {
    for (const note of (notes ?? []) as Note[]) {
      if (!wanted.has(String(note.id))) continue;
      map.set(String(note.id), note.pitch);
    }
  }
  for (const id of wanted) {
    if (!map.has(id)) return null;
  }
  return map;
}

function validateTransposeInterval(
  interval: TransposeRangePayloadV1["interval"]
): RangeSelectionDiagnostic | null {
  if (interval.type === "chromatic") {
    if (!Number.isInteger(interval.semitones) || interval.semitones === 0) {
      return {
        code: RANGE_DIAGNOSTIC_CODES.RANGE_TRANSPOSE_INTERVAL_INVALID,
        severity: "error",
        message: "Chromatic transpose requires a non-zero integer semitone delta",
      };
    }
    return null;
  }
  if (
    !Number.isInteger(interval.steps) ||
    interval.steps <= 0 ||
    (interval.direction !== "up" && interval.direction !== "down")
  ) {
    return {
      code: RANGE_DIAGNOSTIC_CODES.RANGE_TRANSPOSE_INTERVAL_INVALID,
      severity: "error",
      message: "Diatonic transpose requires positive steps and up|down direction",
    };
  }
  return null;
}

function rejectUnpitchedInstruments(
  selection: NormalizedMutationSelection
): RangeSelectionDiagnostic[] {
  const out: RangeSelectionDiagnostic[] = [];
  for (const instrumentId of selection.instrumentIds) {
    if (isUnpitchedPercussionInstrument(String(instrumentId))) {
      out.push({
        code: RANGE_DIAGNOSTIC_CODES.RANGE_UNPITCHED_TRANSPOSE_REJECTED,
        severity: "error",
        message: `Cannot transpose unpitched instrument "${instrumentId}"`,
        entityIds: [String(instrumentId)],
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// DELETE_RANGE_V1
// ---------------------------------------------------------------------------

export type ExecuteDeleteRangeInput = {
  state: Readonly<CommandBusHistoryState>;
  payload: DeleteRangePayloadV1;
  source?: EditCommandSource;
  measures?: RangeCommandMeasures;
  measureBeats?: number;
  context?: Readonly<EditCommandContext>;
  registry?: EditCommandRegistry<CommandBusHistoryState>;
  historyAdapter: EditHistoryAdapter;
  systemMapping?: EditSystemMapping;
  command?: DeleteRangeCommandV1;
  /** Live UI selection revision for stale rejection. */
  currentSelectionRevision?: number;
};

export function executeDeleteRangeV1(
  input: ExecuteDeleteRangeInput
): DeleteRangeResult {
  const idFactory = createSequentialEditingIdFactory({ prefix: "del-range" });
  const command =
    input.command ??
    createDeleteEnvelope(input.payload, input.source ?? "system", idFactory);
  const state = input.state as CommandBusHistoryState;

  const normalized = normalizeMutationSelectionForRange({
    selection: input.payload.selection,
    state,
    measures: input.measures,
  });
  if (!normalized.ok || !normalized.scope || !normalized.selection) {
    return {
      ...rejectedBase(state, toEditDiagnostics(command.id, normalized.diagnostics)),
      command,
      deletedNoteIds: [],
    };
  }

  const mutationTarget = mutationTargetFromClipboardSelectionScope(
    normalized.scope
  );
  const context =
    input.context ??
    createEditCommandContext({
      surface: "headless",
      currentRevision: state.editRevision,
      readOnly: false,
      idFactory,
      measures: input.measures ? [...input.measures] : undefined,
      measureBeats: input.measureBeats,
    });

  const plan = planFullScoreMultiScopeEdit({
    mutationTarget,
    operation: {
      type: "delete",
      deletionMode: input.payload.deletionMode ?? "selectedNotes",
    },
    currentRevision: asEditRevision(Number(state.editRevision)),
    idFactory,
    currentSelectionRevision:
      input.currentSelectionRevision ??
      normalized.selection.sourceSelectionRevision,
  });

  const registry = input.registry ?? defaultDeleteRegistry();
  const result = executeFullScoreMultiScopeEdit({
    plan,
    currentState: state,
    context,
    registry,
    historyAdapter: input.historyAdapter,
    systemMapping: input.systemMapping,
  });

  if (result.status !== "applied") {
    const stale = result.diagnostics.some(
      (d) => d.code === "MULTI_EDIT_STALE_SELECTION"
    )
      ? [
          {
            ...clipboardStaleSelectionDiagnostic(
              Number(normalized.selection.sourceSelectionRevision ?? -1),
              Number(state.editRevision)
            ),
            commandId: command.id,
          },
        ]
      : [];
    return {
      ...rejectedBase(state, [
        {
          code: RANGE_DIAGNOSTIC_CODES.RANGE_DELETE_FAILED,
          severity: "error",
          commandId: command.id,
          message: "Range delete failed; score left unchanged",
        },
        ...toEditDiagnostics(command.id, normalized.diagnostics),
        ...stale,
        ...result.diagnostics,
      ]),
      command,
      deletedNoteIds: [],
    };
  }

  return {
    status: "applied",
    state: result.state,
    changeSet: result.transactionResult.changeSet,
    diagnostics: [
      ...toEditDiagnostics(command.id, normalized.diagnostics),
      ...result.diagnostics,
    ],
    historyEntryCreated: result.historyEntryCreated,
    revisionIncremented: result.revisionIncremented,
    invalidationPlan: result.invalidationPlan,
    command,
    deletedNoteIds: [...normalized.selection.noteIds],
  };
}

// ---------------------------------------------------------------------------
// DUPLICATE_RANGE_V1
// ---------------------------------------------------------------------------

export type ExecuteDuplicateRangeInput = {
  state: Readonly<CommandBusHistoryState>;
  payload: DuplicateRangePayloadV1;
  pasteContext: ClipboardPasteContext;
  scoreDocument: EditCommandScoreDocumentSlice;
  voiceDefinitions?: readonly NotationVoiceDefinition[];
  measures?: RangeCommandMeasures;
  measureBeats?: number;
  source?: EditCommandSource;
  historyAdapter: EditHistoryAdapter;
  systemMapping?: EditSystemMapping;
  command?: DuplicateRangeCommandV1;
};

export function executeDuplicateRangeV1(
  input: ExecuteDuplicateRangeInput
): DuplicateRangeResult {
  const idFactory = createSequentialEditingIdFactory({ prefix: "dup-range" });
  const command =
    input.command ??
    createDuplicateEnvelope(input.payload, input.source ?? "system", idFactory);
  const state = input.state as CommandBusHistoryState;

  if (!input.payload.destination) {
    return {
      ...rejectedBase(state, [
        {
          code: RANGE_DIAGNOSTIC_CODES.RANGE_DUPLICATE_DESTINATION_REQUIRED,
          severity: "error",
          commandId: command.id,
          message: "Duplicate range requires an explicit destination",
        },
      ]),
      command,
      generatedNoteIds: [],
      sourceNoteIds: [],
    };
  }

  const normalized = normalizeMutationSelectionForRange({
    selection: input.payload.selection,
    state,
    measures: input.measures ?? input.pasteContext.measures,
  });
  if (!normalized.ok || !normalized.scope || !normalized.selection) {
    return {
      ...rejectedBase(state, toEditDiagnostics(command.id, normalized.diagnostics)),
      command,
      generatedNoteIds: [],
      sourceNoteIds: [],
    };
  }

  const sourceNoteIds = [...normalized.selection.noteIds];
  const built = buildClipboardFragmentFromScope({
    state,
    scope: selectionToClipboardScope(normalized.selection),
    includeSupportedMetadata: input.payload.includeSupportedMetadata ?? false,
    metadataPolicy: input.payload.metadataPolicy,
    measures: input.measures ?? input.pasteContext.measures,
    measureBeats: input.measureBeats ?? input.pasteContext.measureBeats,
  });

  if (!built.ok || !built.fragment) {
    return {
      ...rejectedBase(state, [
        ...toEditDiagnostics(command.id, normalized.diagnostics),
        ...built.diagnostics.map((d) => ({
          code: d.code,
          severity: d.severity,
          commandId: command.id,
          message: d.message,
          entityIds: d.entityIds,
        })),
      ]),
      command,
      generatedNoteIds: [],
      sourceNoteIds,
    };
  }

  const pasteResult: PasteClipboardResult = executePasteClipboardV1({
    state,
    payload: {
      destination: input.payload.destination,
      options: input.payload.options,
      fragmentSnapshot: built.fragment,
    },
    pasteContext: input.pasteContext,
    scoreDocument: input.scoreDocument,
    voiceDefinitions: input.voiceDefinitions,
    measures: input.measures ?? input.pasteContext.measures,
    measureBeats: input.measureBeats ?? input.pasteContext.measureBeats,
    source: input.source ?? "system",
    historyAdapter: input.historyAdapter,
    systemMapping: input.systemMapping,
  });

  if (pasteResult.status !== "applied") {
    const overflow = pasteResult.diagnostics.some(
      (d) =>
        d.code === "PASTE_DURATION_OVERFLOW" ||
        d.code === "PASTE_TIMELINE_OVERFLOW" ||
        String(d.code).includes("OVERFLOW")
    );
    return {
      ...rejectedBase(state, [
        {
          code: overflow
            ? RANGE_DIAGNOSTIC_CODES.RANGE_DUPLICATE_OVERFLOW
            : RANGE_DIAGNOSTIC_CODES.RANGE_DUPLICATE_FAILED,
          severity: "error",
          commandId: command.id,
          message: overflow
            ? "Duplicate range rejected: destination overflow"
            : "Duplicate range paste failed; score left unchanged",
        },
        ...toEditDiagnostics(command.id, normalized.diagnostics),
        ...pasteResult.diagnostics,
      ]),
      command,
      generatedNoteIds: [],
      sourceNoteIds,
    };
  }

  // Source notes must still exist with original IDs.
  const live = new Set<string>();
  for (const notes of Object.values(pasteResult.state.tracks)) {
    for (const note of notes ?? []) {
      if (note?.id) live.add(String(note.id));
    }
  }
  for (const id of sourceNoteIds) {
    if (!live.has(String(id))) {
      return {
        ...rejectedBase(state, [
          {
            code: RANGE_DIAGNOSTIC_CODES.RANGE_DUPLICATE_FAILED,
            severity: "error",
            commandId: command.id,
            message: "Duplicate unexpectedly mutated source notes",
            entityIds: [String(id)],
          },
        ]),
        command,
        generatedNoteIds: [],
        sourceNoteIds,
      };
    }
  }

  return {
    status: "applied",
    state: pasteResult.state,
    changeSet: pasteResult.changeSet,
    diagnostics: [
      ...toEditDiagnostics(command.id, normalized.diagnostics),
      ...pasteResult.diagnostics,
    ],
    historyEntryCreated: pasteResult.historyEntryCreated,
    revisionIncremented: pasteResult.revisionIncremented,
    invalidationPlan: pasteResult.invalidationPlan,
    command,
    generatedNoteIds: pasteResult.plan?.generatedNoteIds ?? [],
    sourceNoteIds,
  };
}

// ---------------------------------------------------------------------------
// TRANSPOSE_RANGE_V1
// ---------------------------------------------------------------------------

export type ExecuteTransposeRangeInput = {
  state: Readonly<CommandBusHistoryState>;
  payload: TransposeRangePayloadV1;
  source?: EditCommandSource;
  measures?: RangeCommandMeasures;
  measureBeats?: number;
  context?: Readonly<EditCommandContext>;
  registry?: EditCommandRegistry<CommandBusHistoryState>;
  historyAdapter: EditHistoryAdapter;
  systemMapping?: EditSystemMapping;
  scoreDocument?: EditCommandScoreDocumentSlice;
  voiceDefinitions?: readonly NotationVoiceDefinition[];
  command?: TransposeRangeCommandV1;
};

export function executeTransposeRangeV1(
  input: ExecuteTransposeRangeInput
): TransposeRangeResult {
  const idFactory = createSequentialEditingIdFactory({ prefix: "xpose-range" });
  const command =
    input.command ??
    createTransposeEnvelope(input.payload, input.source ?? "system", idFactory);
  const state = input.state as CommandBusHistoryState;

  const intervalDiag = validateTransposeInterval(input.payload.interval);
  if (intervalDiag) {
    return {
      ...rejectedBase(state, toEditDiagnostics(command.id, [intervalDiag])),
      command,
      transposedNoteIds: [],
    };
  }

  const normalized = normalizeMutationSelectionForRange({
    selection: input.payload.selection,
    state,
    measures: input.measures,
  });
  if (!normalized.ok || !normalized.scope || !normalized.selection) {
    return {
      ...rejectedBase(state, toEditDiagnostics(command.id, normalized.diagnostics)),
      command,
      transposedNoteIds: [],
    };
  }

  const unpitched = rejectUnpitchedInstruments(normalized.selection);
  if (unpitched.length > 0) {
    return {
      ...rejectedBase(state, toEditDiagnostics(command.id, [
        ...normalized.diagnostics,
        ...unpitched,
      ])),
      command,
      transposedNoteIds: [],
    };
  }

  const pitches = collectPitchesByNoteId(state, normalized.selection.noteIds);
  if (!pitches) {
    return {
      ...rejectedBase(state, [
        {
          code: RANGE_DIAGNOSTIC_CODES.RANGE_ENTITY_MISSING,
          severity: "error",
          commandId: command.id,
          message: "Could not resolve pitches for all selected notes",
        },
      ]),
      command,
      transposedNoteIds: [],
    };
  }

  const changes = buildRepitchChangesFromTransposeInterval({
    noteIds: normalized.selection.noteIds.map(String),
    pitchesByNoteId: pitches,
    interval: input.payload.interval,
    preserveSpellingPolicy: input.payload.preserveSpellingPolicy,
  });
  if (!changes) {
    return {
      ...rejectedBase(state, [
        {
          code: RANGE_DIAGNOSTIC_CODES.RANGE_TRANSPOSE_FAILED,
          severity: "error",
          commandId: command.id,
          message: "Failed to compute transpose pitch changes",
        },
      ]),
      command,
      transposedNoteIds: [],
    };
  }

  const mutationTarget = mutationTargetFromClipboardSelectionScope(
    normalized.scope
  );
  const context =
    input.context ??
    createEditCommandContext({
      surface: "headless",
      currentRevision: state.editRevision,
      readOnly: false,
      idFactory,
      scoreDocument: input.scoreDocument,
      voiceDefinitions: input.voiceDefinitions,
      measures: input.measures ? [...input.measures] : undefined,
      measureBeats: input.measureBeats,
    });

  const plan = planFullScoreMultiScopeEdit({
    mutationTarget,
    operation: { type: "repitch", changes },
    currentRevision: asEditRevision(Number(state.editRevision)),
    idFactory,
    currentSelectionRevision: normalized.selection.sourceSelectionRevision,
  });

  const registry = input.registry ?? defaultRepitchRegistry();
  const result = executeFullScoreMultiScopeEdit({
    plan,
    currentState: state,
    context,
    registry,
    historyAdapter: input.historyAdapter,
    systemMapping: input.systemMapping,
  });

  if (result.status !== "applied") {
    return {
      ...rejectedBase(state, [
        {
          code: RANGE_DIAGNOSTIC_CODES.RANGE_TRANSPOSE_FAILED,
          severity: "error",
          commandId: command.id,
          message: "Range transpose failed; score left unchanged",
        },
        ...toEditDiagnostics(command.id, normalized.diagnostics),
        ...result.diagnostics,
      ]),
      command,
      transposedNoteIds: [],
    };
  }

  return {
    status: "applied",
    state: result.state,
    changeSet: result.transactionResult.changeSet,
    diagnostics: [
      ...toEditDiagnostics(command.id, normalized.diagnostics),
      ...result.diagnostics,
    ],
    historyEntryCreated: result.historyEntryCreated,
    revisionIncremented: result.revisionIncremented,
    invalidationPlan: result.invalidationPlan,
    command,
    transposedNoteIds: [...normalized.selection.noteIds],
  };
}

export function createDeleteRangeCommand(
  payload: DeleteRangePayloadV1,
  source: EditCommandSource = "system"
): DeleteRangeCommandV1 {
  return createDeleteEnvelope(payload, source);
}

export function createDuplicateRangeCommand(
  payload: DuplicateRangePayloadV1,
  source: EditCommandSource = "system"
): DuplicateRangeCommandV1 {
  return createDuplicateEnvelope(payload, source);
}

export function createTransposeRangeCommand(
  payload: TransposeRangePayloadV1,
  source: EditCommandSource = "system"
): TransposeRangeCommandV1 {
  return createTransposeEnvelope(payload, source);
}
