/**
 * Phase 3D.6 — Pure multi-staff / multi-instrument Full Score edit planner.
 *
 * Builds one EditTransaction of existing versioned domain commands.
 * Never mutates score state. Never expands Full Score allowlist.
 * Does not introduce a generic arbitrary-state mutation handler.
 */

import {
  DELETE_FULL_SCORE_NOTES_V1,
  FULL_SCORE_DELETE_COMMAND_VERSION,
  type DeleteFullScoreNotesPayloadV1,
} from "@/lib/editing/commandBus/fullScoreDeleteCommands";
import {
  FULL_SCORE_REPITCH_COMMAND_VERSION,
  REPITCH_FULL_SCORE_NOTES_V1,
  type FullScoreRepitchChangeV1,
  type RepitchFullScoreNotesPayloadV1,
} from "@/lib/editing/commandBus/fullScoreRepitchCommands";
import {
  FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
  MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
  SET_FULL_SCORE_NOTE_DURATION_V1,
  type FullScoreTimeMoveTargetV1,
  type MoveFullScoreNotesInTimePayloadV1,
  type SetFullScoreNoteDurationPayloadV1,
} from "@/lib/editing/commandBus/fullScoreRhythmicCommands";
import {
  FULL_SCORE_REASSIGN_COMMAND_VERSION,
  REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
  REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
  type ReassignFullScoreNotesToStaffPayloadV1,
  type ReassignFullScoreNotesToVoicePayloadV1,
} from "@/lib/editing/commandBus/fullScoreReassignCommands";
import {
  createEditCommandEnvelope,
  createEditTransaction,
} from "@/lib/editing/commandBus";
import type { EditTransaction } from "@/lib/editing/commandBus/transaction";
import type { EditingIdFactory } from "@/lib/editing/commandBus/types";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";
import type { EditRevision } from "@/lib/editing/commandBus/ids";
import type { FullScoreInputDuration, FullScorePitchInput } from "@/lib/fullScoreInput/types";
import {
  asInstrumentId,
  asNoteId,
  type InstrumentId,
  type NoteId,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import {
  MULTI_EDIT_DIAGNOSTIC_CODES,
  multiEditDiagnostic,
} from "./multiEditDiagnostics";
import type { FullScoreMutationTarget } from "./types";

export type FullScoreMultiEditGroupedTarget = {
  instrumentId: InstrumentId;
  noteIds: NoteId[];
};

export type FullScoreEditTransactionPlan = {
  transaction?: EditTransaction;
  groupedTargets: FullScoreMultiEditGroupedTarget[];
  diagnostics: EditCommandDiagnostic[];
};

export type FullScoreMultiScopeDeleteOperation = {
  type: "delete";
  deletionMode: DeleteFullScoreNotesPayloadV1["deletionMode"];
};

export type FullScoreMultiScopeRepitchOperation = {
  type: "repitch";
  /** Must include an unambiguous pitch for every note in the mutation target. */
  changes: FullScoreRepitchChangeV1[];
};

export type FullScoreMultiScopeDurationOperation = {
  type: "duration";
  duration: FullScoreInputDuration;
  chordPolicy: SetFullScoreNoteDurationPayloadV1["chordPolicy"];
};

export type FullScoreMultiScopeTimeMoveOperation = {
  type: "timeMove";
  moves: FullScoreTimeMoveTargetV1[];
  preserveRelativeOffsets: boolean;
};

export type FullScoreMultiScopeReassignStaffOperation = {
  type: "reassignStaff";
  /** Per-instrument destination staff — never shared across unrelated instruments. */
  targetStaffByInstrumentId: Readonly<Record<string, StaffId>>;
};

export type FullScoreMultiScopeReassignVoiceOperation = {
  type: "reassignVoice";
  /** Per-instrument destination VoiceId — never assume global Voice ordinal IDs. */
  targetVoiceByInstrumentId: Readonly<Record<string, VoiceId>>;
};

export type FullScoreMultiScopeOperation =
  | FullScoreMultiScopeDeleteOperation
  | FullScoreMultiScopeRepitchOperation
  | FullScoreMultiScopeDurationOperation
  | FullScoreMultiScopeTimeMoveOperation
  | FullScoreMultiScopeReassignStaffOperation
  | FullScoreMultiScopeReassignVoiceOperation;

export type PlanFullScoreMultiScopeEditInput = {
  mutationTarget: FullScoreMutationTarget;
  operation: FullScoreMultiScopeOperation;
  /** Stamped once as EditTransaction.expectedRevision. */
  currentRevision: EditRevision;
  idFactory: EditingIdFactory;
  /**
   * When provided, compared against mutationTarget.sourceSelectionRevision.
   * Stale selections reject before any envelopes are built.
   */
  currentSelectionRevision?: number;
};

const SUPPORTED_MULTI_EDIT_COMMAND_TYPES = Object.freeze([
  DELETE_FULL_SCORE_NOTES_V1,
  REPITCH_FULL_SCORE_NOTES_V1,
  SET_FULL_SCORE_NOTE_DURATION_V1,
  MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
  REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
  REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
] as const);

export function listSupportedFullScoreMultiEditCommandTypes(): readonly string[] {
  return SUPPORTED_MULTI_EDIT_COMMAND_TYPES;
}

function emptyPlan(
  diagnostics: EditCommandDiagnostic[],
  groupedTargets: FullScoreMultiEditGroupedTarget[] = []
): FullScoreEditTransactionPlan {
  return {
    groupedTargets,
    diagnostics,
  };
}

/**
 * Group mutation-target notes by instrument using deterministic instrument
 * order (mutationTarget.instrumentIds) and stable note order (noteIds).
 */
export function groupFullScoreMutationTargetByInstrument(
  target: FullScoreMutationTarget
): FullScoreMultiEditGroupedTarget[] {
  const noteToInstrument = new Map<string, InstrumentId>();
  for (const entity of target.entities) {
    if (entity.type === "note") {
      if (!noteToInstrument.has(String(entity.noteId))) {
        noteToInstrument.set(String(entity.noteId), entity.instrumentId);
      }
      continue;
    }
    for (const noteId of entity.noteIds) {
      if (!noteToInstrument.has(String(noteId))) {
        noteToInstrument.set(String(noteId), entity.instrumentId);
      }
    }
  }

  const groups: FullScoreMultiEditGroupedTarget[] = [];
  for (const instrumentId of target.instrumentIds) {
    const noteIds: NoteId[] = [];
    for (const noteId of target.noteIds) {
      if (String(noteToInstrument.get(String(noteId))) === String(instrumentId)) {
        noteIds.push(noteId);
      }
    }
    if (noteIds.length > 0) {
      groups.push({ instrumentId, noteIds });
    }
  }
  return groups;
}

function detectDuplicateNotes(
  target: FullScoreMutationTarget
): EditCommandDiagnostic[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const noteId of target.noteIds) {
    const key = String(noteId);
    if (seen.has(key)) dupes.add(key);
    else seen.add(key);
  }

  // Cross-entity: same note claimed under more than one instrument.
  const owners = new Map<string, string>();
  for (const entity of target.entities) {
    const instrumentKey = String(entity.instrumentId);
    const noteKeys =
      entity.type === "note"
        ? [String(entity.noteId)]
        : entity.noteIds.map(String);
    for (const key of noteKeys) {
      const prior = owners.get(key);
      if (prior && prior !== instrumentKey) {
        dupes.add(key);
      } else if (!prior) {
        owners.set(key, instrumentKey);
      }
    }
  }

  if (dupes.size === 0) return [];
  return [
    multiEditDiagnostic(
      MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_DUPLICATE_NOTE,
      "error",
      "Duplicate note IDs across multi-instrument edit groups",
      [...dupes].sort()
    ),
  ];
}

function requireExactNoteCoverage(
  targetNoteIds: readonly NoteId[],
  covered: ReadonlySet<string>,
  label: string
): EditCommandDiagnostic[] {
  const missing: string[] = [];
  const extras: string[] = [];
  for (const id of targetNoteIds) {
    if (!covered.has(String(id))) missing.push(String(id));
  }
  for (const id of covered) {
    if (!targetNoteIds.some((n) => String(n) === id)) extras.push(id);
  }
  if (missing.length === 0 && extras.length === 0) return [];
  return [
    multiEditDiagnostic(
      MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TARGET_MAPPING_AMBIGUOUS,
      "error",
      `${label} mapping does not cover mutation target notes unambiguously`,
      [...missing, ...extras].sort()
    ),
  ];
}

/**
 * Plan one atomic EditTransaction from a multi-scope mutation target.
 * Pure: no score mutation, no history, no allowlist expansion.
 */
export function planFullScoreMultiScopeEdit(
  input: PlanFullScoreMultiScopeEditInput
): FullScoreEditTransactionPlan {
  const diagnostics: EditCommandDiagnostic[] = [];
  const { mutationTarget, operation, currentRevision, idFactory } = input;

  if (
    input.currentSelectionRevision !== undefined &&
    input.currentSelectionRevision !== mutationTarget.sourceSelectionRevision
  ) {
    return emptyPlan([
      multiEditDiagnostic(
        MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_STALE_SELECTION,
        "error",
        `Selection revision ${mutationTarget.sourceSelectionRevision} is stale; current is ${input.currentSelectionRevision}`
      ),
    ]);
  }

  if (
    !mutationTarget.noteIds ||
    mutationTarget.noteIds.length === 0 ||
    !mutationTarget.instrumentIds ||
    mutationTarget.instrumentIds.length === 0
  ) {
    return emptyPlan([
      multiEditDiagnostic(
        MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TARGET_EMPTY,
        "error",
        "Multi-instrument edit target has no notes"
      ),
    ]);
  }

  diagnostics.push(...detectDuplicateNotes(mutationTarget));
  if (diagnostics.length > 0) {
    return emptyPlan(diagnostics);
  }

  const groupedTargets = groupFullScoreMutationTargetByInstrument(mutationTarget);
  if (groupedTargets.length === 0) {
    return emptyPlan([
      multiEditDiagnostic(
        MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TARGET_EMPTY,
        "error",
        "Multi-instrument edit produced no instrument groups"
      ),
    ]);
  }

  for (const group of groupedTargets) {
    if (!group.instrumentId || group.noteIds.length === 0) {
      diagnostics.push(
        multiEditDiagnostic(
          MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_INSTRUMENT_GROUP_INVALID,
          "error",
          "Instrument group is empty or missing instrumentId",
          group.instrumentId ? [String(group.instrumentId)] : undefined
        )
      );
    }
  }
  if (diagnostics.length > 0) {
    return emptyPlan(diagnostics, groupedTargets);
  }

  const commands: EditTransaction["commands"] = [];

  switch (operation.type) {
    case "delete": {
      for (const group of groupedTargets) {
        const payload: DeleteFullScoreNotesPayloadV1 = {
          noteIds: [...group.noteIds],
          expectedInstrumentIds: [group.instrumentId],
          deletionMode: operation.deletionMode,
        };
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: DELETE_FULL_SCORE_NOTES_V1,
            version: FULL_SCORE_DELETE_COMMAND_VERSION,
            source: "fullScore",
            payload,
          })
        );
      }
      break;
    }
    case "repitch": {
      const byNote = new Map(
        (operation.changes ?? []).map((c) => [String(c.noteId), c] as const)
      );
      diagnostics.push(
        ...requireExactNoteCoverage(
          mutationTarget.noteIds,
          new Set(byNote.keys()),
          "Repitch"
        )
      );
      if (diagnostics.length > 0) {
        return emptyPlan(diagnostics, groupedTargets);
      }
      for (const group of groupedTargets) {
        const changes: FullScoreRepitchChangeV1[] = group.noteIds.map((noteId) => {
          const change = byNote.get(String(noteId))!;
          return { noteId, pitch: change.pitch as FullScorePitchInput };
        });
        const payload: RepitchFullScoreNotesPayloadV1 = { changes };
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: REPITCH_FULL_SCORE_NOTES_V1,
            version: FULL_SCORE_REPITCH_COMMAND_VERSION,
            source: "fullScore",
            payload,
          })
        );
      }
      break;
    }
    case "duration": {
      for (const group of groupedTargets) {
        const payload: SetFullScoreNoteDurationPayloadV1 = {
          noteIds: [...group.noteIds],
          duration: operation.duration,
          chordPolicy: operation.chordPolicy,
        };
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: SET_FULL_SCORE_NOTE_DURATION_V1,
            version: FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
            source: "fullScore",
            payload,
          })
        );
      }
      break;
    }
    case "timeMove": {
      const byNote = new Map(
        (operation.moves ?? []).map((m) => [String(m.noteId), m] as const)
      );
      diagnostics.push(
        ...requireExactNoteCoverage(
          mutationTarget.noteIds,
          new Set(byNote.keys()),
          "Time-move"
        )
      );
      if (diagnostics.length > 0) {
        return emptyPlan(diagnostics, groupedTargets);
      }
      for (const group of groupedTargets) {
        const moves = group.noteIds.map((noteId) => byNote.get(String(noteId))!);
        const payload: MoveFullScoreNotesInTimePayloadV1 = {
          moves,
          preserveRelativeOffsets: operation.preserveRelativeOffsets,
        };
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
            version: FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
            source: "fullScore",
            payload,
          })
        );
      }
      break;
    }
    case "reassignStaff": {
      const staffMap = operation.targetStaffByInstrumentId ?? {};
      const usedStaffs = new Map<string, string>();
      for (const group of groupedTargets) {
        const key = String(group.instrumentId);
        const targetStaffId = staffMap[key];
        if (!targetStaffId) {
          diagnostics.push(
            multiEditDiagnostic(
              MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TARGET_MAPPING_AMBIGUOUS,
              "error",
              `Missing instrument-specific staff target for "${key}"`,
              [key]
            )
          );
          continue;
        }
        const staffKey = String(targetStaffId);
        const prior = usedStaffs.get(staffKey);
        if (prior && prior !== key) {
          diagnostics.push(
            multiEditDiagnostic(
              MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TARGET_MAPPING_AMBIGUOUS,
              "error",
              `Staff "${staffKey}" is shared across unrelated instruments`,
              [prior, key, staffKey]
            )
          );
          continue;
        }
        usedStaffs.set(staffKey, key);
      }
      if (diagnostics.length > 0) {
        return emptyPlan(diagnostics, groupedTargets);
      }
      for (const group of groupedTargets) {
        const payload: ReassignFullScoreNotesToStaffPayloadV1 = {
          instrumentId: group.instrumentId,
          noteIds: [...group.noteIds],
          targetStaffId: staffMap[String(group.instrumentId)]!,
        };
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
            version: FULL_SCORE_REASSIGN_COMMAND_VERSION,
            source: "fullScore",
            payload,
          })
        );
      }
      break;
    }
    case "reassignVoice": {
      const voiceMap = operation.targetVoiceByInstrumentId ?? {};
      const usedVoices = new Map<string, string>();
      for (const group of groupedTargets) {
        const key = String(group.instrumentId);
        const targetVoiceId = voiceMap[key];
        if (!targetVoiceId) {
          diagnostics.push(
            multiEditDiagnostic(
              MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TARGET_MAPPING_AMBIGUOUS,
              "error",
              `Missing instrument-specific voice target for "${key}"`,
              [key]
            )
          );
          continue;
        }
        const voiceKey = String(targetVoiceId);
        const prior = usedVoices.get(voiceKey);
        if (prior && prior !== key) {
          diagnostics.push(
            multiEditDiagnostic(
              MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TARGET_MAPPING_AMBIGUOUS,
              "error",
              `Voice "${voiceKey}" is shared across unrelated instruments`,
              [prior, key, voiceKey]
            )
          );
          continue;
        }
        usedVoices.set(voiceKey, key);
      }
      if (diagnostics.length > 0) {
        return emptyPlan(diagnostics, groupedTargets);
      }
      for (const group of groupedTargets) {
        const payload: ReassignFullScoreNotesToVoicePayloadV1 = {
          instrumentId: group.instrumentId,
          noteIds: [...group.noteIds],
          targetVoiceId: voiceMap[String(group.instrumentId)]!,
        };
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
            version: FULL_SCORE_REASSIGN_COMMAND_VERSION,
            source: "fullScore",
            payload,
          })
        );
      }
      break;
    }
    default: {
      return emptyPlan(
        [
          multiEditDiagnostic(
            MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_OPERATION_UNSUPPORTED,
            "error",
            `Unsupported multi-instrument operation "${String(
              (operation as { type?: string }).type
            )}"`
          ),
        ],
        groupedTargets
      );
    }
  }

  if (commands.length === 0) {
    return emptyPlan(
      [
        multiEditDiagnostic(
          MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TARGET_EMPTY,
          "error",
          "Multi-instrument planner produced no commands"
        ),
      ],
      groupedTargets
    );
  }

  for (const command of commands) {
    if (
      !SUPPORTED_MULTI_EDIT_COMMAND_TYPES.includes(
        command.type as (typeof SUPPORTED_MULTI_EDIT_COMMAND_TYPES)[number]
      )
    ) {
      return emptyPlan(
        [
          multiEditDiagnostic(
            MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_OPERATION_UNSUPPORTED,
            "error",
            `Planner emitted unsupported command type "${command.type}"`
          ),
        ],
        groupedTargets
      );
    }
  }

  const transaction = createEditTransaction({
    id: idFactory.nextTransactionId(),
    commands,
    expectedRevision: currentRevision,
    label: `full-score-multi-${operation.type}`,
  });

  return {
    transaction,
    groupedTargets,
    diagnostics: [],
  };
}

/** Annotate a rejected multi-edit execution with the rollback diagnostic. */
export function withMultiEditTransactionRollback(
  diagnostics: readonly EditCommandDiagnostic[]
): EditCommandDiagnostic[] {
  return [
    ...diagnostics,
    multiEditDiagnostic(
      MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TRANSACTION_ROLLBACK,
      "error",
      "Multi-instrument edit transaction rolled back atomically"
    ),
  ];
}

export function asGroupedInstrumentId(id: string): InstrumentId {
  return asInstrumentId(id);
}

export function asGroupedNoteId(id: string): NoteId {
  return asNoteId(id);
}
