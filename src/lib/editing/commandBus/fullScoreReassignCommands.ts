/**
 * Phase 3D.5 — Full Score staff + voice reassignment commands.
 *
 * REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1 / REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1
 * Staff and voice remain independent. Reuses Phase 2F pure helpers —
 * no duplicated routing algorithms. Full Score surface blocked until 3D.7.
 */

import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { moveNotesToPartStaff } from "@/lib/notation/partStaffMoveCommands";
import { validateArpeggioMark } from "@/lib/notation/performance/validatePerformanceMarks";
import {
  validateBeamOverride,
  validateSlurRelation,
  validateTieRelation,
} from "@/lib/notation/relations/validateNotationRelations";
import { assignNotesToVoice } from "@/lib/notation/voices/partVoiceAssignmentCommands";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import {
  isTwoStaffInstrument,
  resolveStaffForNote,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { TWO_STAFF_TEMPLATE_KEYS } from "@/lib/orchestralScore/templates/instrumentStaffTemplates";
import type { Note, Tracks } from "@/types/music";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asVoiceId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import { createEditChangeSet } from "./changeSet";
import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "./historyState";
import type {
  EditCommandHandler,
  EditCommandHandlerCapabilities,
} from "./handler";
import {
  registerEditCommandHandler,
  type EditCommandRegistry,
} from "./registry";
import {
  appliedEditResult,
  noopEditResult,
  rejectedEditResult,
} from "./result";
import type { EditCommandId } from "./ids";
import type {
  EditCommandContext,
  EditCommandDiagnostic,
  EditCommandEnvelope,
} from "./types";

export const REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1 =
  "REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1" as const;
export const REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1 =
  "REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1" as const;
export const FULL_SCORE_REASSIGN_COMMAND_VERSION = 1 as const;

export const REASSIGN_DIAGNOSTIC_CODES = {
  REASSIGN_STAFF_TARGET_EMPTY: "REASSIGN_STAFF_TARGET_EMPTY",
  REASSIGN_STAFF_INVALID: "REASSIGN_STAFF_INVALID",
  REASSIGN_STAFF_INSTRUMENT_MISMATCH: "REASSIGN_STAFF_INSTRUMENT_MISMATCH",
  REASSIGN_STAFF_RELATION_CONFLICT: "REASSIGN_STAFF_RELATION_CONFLICT",
  REASSIGN_VOICE_TARGET_EMPTY: "REASSIGN_VOICE_TARGET_EMPTY",
  REASSIGN_VOICE_INVALID: "REASSIGN_VOICE_INVALID",
  REASSIGN_VOICE_INSTRUMENT_MISMATCH: "REASSIGN_VOICE_INSTRUMENT_MISMATCH",
  REASSIGN_VOICE_RELATION_CONFLICT: "REASSIGN_VOICE_RELATION_CONFLICT",
  REASSIGN_PARTIAL_APPLICATION_BLOCKED: "REASSIGN_PARTIAL_APPLICATION_BLOCKED",
} as const;

export type ReassignDiagnosticCode =
  (typeof REASSIGN_DIAGNOSTIC_CODES)[keyof typeof REASSIGN_DIAGNOSTIC_CODES];

export const FULL_SCORE_REASSIGN_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["headless", "currentPart", "fullScore"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

export type ReassignFullScoreNotesToStaffPayloadV1 = {
  instrumentId: InstrumentId;
  noteIds: NoteId[];
  targetStaffId: StaffId;
};

export type ReassignFullScoreNotesToStaffCommandV1 = EditCommandEnvelope<
  typeof REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
  ReassignFullScoreNotesToStaffPayloadV1
>;

export type ReassignFullScoreNotesToVoicePayloadV1 = {
  instrumentId: InstrumentId;
  noteIds: NoteId[];
  targetVoiceId: VoiceId;
};

export type ReassignFullScoreNotesToVoiceCommandV1 = EditCommandEnvelope<
  typeof REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
  ReassignFullScoreNotesToVoicePayloadV1
>;

function diag(
  commandId: EditCommandId,
  code: ReassignDiagnosticCode,
  message: string,
  entityIds?: string[]
): EditCommandDiagnostic {
  return {
    code,
    severity: "error",
    commandId,
    message,
    ...(entityIds && entityIds.length > 0 ? { entityIds } : {}),
  };
}

function allNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function findNote(tracks: Tracks, noteId: string): Note | undefined {
  return allNotes(tracks).find((n) => n.id === noteId);
}

function sortedUniqueIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return out;
}

function withUpdatedFingerprint(
  state: CommandBusHistoryState
): CommandBusHistoryState {
  return {
    ...state,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(
      toNotationHistorySnapshot(state)
    ),
  };
}

function findInstrumentDefinition(
  document: NonNullable<EditCommandContext["scoreDocument"]>,
  instrumentId: string
) {
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  return document.instruments.find(
    (instrument) =>
      String(instrument.id) === instrumentId ||
      instrument.legacyTrackId === instrumentId ||
      instrument.templateKey === instrumentId ||
      instrument.legacyTrackId === canonical ||
      instrument.templateKey === canonical
  );
}

function staffBelongsToInstrument(
  document: NonNullable<EditCommandContext["scoreDocument"]>,
  instrumentId: string,
  staffId: StaffId
): boolean {
  const instrument = findInstrumentDefinition(document, instrumentId);
  const staff = document.staves.find((s) => String(s.id) === String(staffId));
  if (!staff) return false;
  if (!instrument) return false;
  return String(staff.instrumentId) === String(instrument.id);
}

function isPairedInstrument(
  document: NonNullable<EditCommandContext["scoreDocument"]>,
  instrumentId: string
): boolean {
  const instrument = findInstrumentDefinition(document, instrumentId);
  if (isTwoStaffInstrument(instrument)) return true;
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  return (
    TWO_STAFF_TEMPLATE_KEYS.has(instrumentId) ||
    TWO_STAFF_TEMPLATE_KEYS.has(canonical)
  );
}

function noteBelongsToInstrument(
  note: Note,
  instrumentId: string,
  document?: EditCommandContext["scoreDocument"]
): boolean {
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  const noteCanonical = resolveCanonicalInstrumentId(note.instrument);
  const instrument = document
    ? findInstrumentDefinition(document, instrumentId)
    : undefined;
  return (
    note.instrument === instrumentId ||
    note.instrument === canonical ||
    noteCanonical === instrumentId ||
    noteCanonical === canonical ||
    (instrument !== undefined &&
      (note.instrument === instrument.legacyTrackId ||
        note.instrument === instrument.templateKey))
  );
}

function measureIdForNote(
  note: Note,
  measures: readonly { id: MeasureId; order: number }[] | undefined,
  measureBeats: number
): MeasureId | undefined {
  if (!measures || measures.length === 0) return undefined;
  const order = Math.max(0, Math.floor(note.time / measureBeats));
  return measures.find((m) => m.order === order)?.id;
}

function buildVoiceMap(
  state: CommandBusHistoryState
): Map<string, string> {
  const map = new Map<string, string>();
  for (const [id, a] of Object.entries(state.voiceRouting?.assignments ?? {})) {
    map.set(id, String(a.voiceId));
  }
  return map;
}

function buildStaffMap(
  state: CommandBusHistoryState,
  document: NonNullable<EditCommandContext["scoreDocument"]>
): Map<string, string> {
  const map = new Map<string, string>();
  for (const note of allNotes(state.tracks)) {
    const staff = resolveStaffForNote(note, document, state.noteRouting);
    if (staff) map.set(note.id, String(staff));
  }
  return map;
}

function validateStaffRelations(
  commandId: EditCommandId,
  state: CommandBusHistoryState,
  projectedRouting: CommandBusHistoryState["noteRouting"],
  document: NonNullable<EditCommandContext["scoreDocument"]>,
  changedIds: ReadonlySet<string>
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const projectedState: CommandBusHistoryState = {
    ...state,
    noteRouting: projectedRouting,
  };
  const staffMap = buildStaffMap(projectedState, document);
  const notesById = new Map(allNotes(state.tracks).map((n) => [n.id, n] as const));

  const marks = state.performanceMarks ?? emptyPerformanceMarkState();
  for (const [markId, mark] of Object.entries(marks.arpeggios)) {
    const involves = mark.targetNoteIds.some((id) =>
      changedIds.has(String(id))
    );
    if (!involves) continue;
    const issues = validateArpeggioMark(mark, {
      notesById,
      staffIdByNoteId: staffMap,
      instrumentIdByNoteId: new Map(
        [...notesById.entries()].map(([id, n]) => [id, n.instrument])
      ),
    });
    if (issues.length > 0) {
      diagnostics.push(
        diag(
          commandId,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_RELATION_CONFLICT,
          `Arpeggio "${markId}" staff policy conflict after reassignment`,
          [markId, ...issues.map((i) => i.code)]
        )
      );
    }
  }

  const xbeams = state.crossStaffBeams ?? emptyCrossStaffBeamState();
  const voiceMap = buildVoiceMap(state);
  for (const [groupId, group] of Object.entries(xbeams.groups)) {
    const involves = group.noteIds.some((id) => changedIds.has(String(id)));
    if (!involves) continue;
    for (const noteId of group.noteIds) {
      const note = notesById.get(String(noteId));
      if (!note) {
        diagnostics.push(
          diag(
            commandId,
            REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_RELATION_CONFLICT,
            `Cross-staff beam "${groupId}" missing note`,
            [groupId, String(noteId)]
          )
        );
        continue;
      }
      const staff = staffMap.get(String(noteId));
      if (!staff) {
        diagnostics.push(
          diag(
            commandId,
            REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_RELATION_CONFLICT,
            `Cross-staff beam "${groupId}" note lacks staff`,
            [groupId, String(noteId)]
          )
        );
      }
      const voice = voiceMap.get(String(noteId));
      if (voice != null && voice !== String(group.voiceId)) {
        diagnostics.push(
          diag(
            commandId,
            REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_RELATION_CONFLICT,
            `Cross-staff beam "${groupId}" voice mismatch`,
            [groupId, String(noteId)]
          )
        );
      }
    }
  }

  return diagnostics;
}

function validateVoiceRelations(
  commandId: EditCommandId,
  state: CommandBusHistoryState,
  projectedVoiceRouting: NonNullable<CommandBusHistoryState["voiceRouting"]>,
  changedIds: ReadonlySet<string>
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const notesById = new Map(allNotes(state.tracks).map((n) => [n.id, n] as const));
  const voiceMap = new Map<string, string>();
  for (const [id, a] of Object.entries(projectedVoiceRouting.assignments)) {
    voiceMap.set(id, String(a.voiceId));
  }
  // Preserve unresolved notes from prior assignments when not in changed set —
  // resolve from projected, falling back to original.
  for (const [id, a] of Object.entries(state.voiceRouting?.assignments ?? {})) {
    if (!voiceMap.has(id)) voiceMap.set(id, String(a.voiceId));
  }
  const ctx = { notesById, voiceIdByNoteId: voiceMap };

  const ties = state.ties ?? emptyTieRelationState();
  for (const [tieId, tie] of Object.entries(ties.ties)) {
    const involves =
      changedIds.has(String(tie.fromNoteId)) ||
      changedIds.has(String(tie.toNoteId));
    if (!involves) continue;
    const issues = validateTieRelation(tie, ctx);
    if (issues.some((d) => d.code === "TIE_VOICE_MISMATCH")) {
      diagnostics.push(
        diag(
          commandId,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_RELATION_CONFLICT,
          `Tie "${tieId}" voice identity conflict`,
          [tieId]
        )
      );
    }
  }

  const beams = state.beamOverrides ?? emptyBeamOverrideState();
  for (const [beamId, beam] of Object.entries(beams.overrides)) {
    if (beam.mode === "break") continue;
    const involves = beam.noteIds.some((id) => changedIds.has(String(id)));
    if (!involves) continue;
    const issues = validateBeamOverride(beam, ctx);
    if (issues.some((d) => d.code === "BEAM_OVERRIDE_VOICE_MISMATCH")) {
      diagnostics.push(
        diag(
          commandId,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_RELATION_CONFLICT,
          `Beam "${beamId}" voice identity conflict`,
          [beamId]
        )
      );
    }
  }

  const slurs = state.slurs ?? emptySlurRelationState();
  for (const [slurId, slur] of Object.entries(slurs.slurs)) {
    const involves =
      changedIds.has(String(slur.startNoteId)) ||
      changedIds.has(String(slur.endNoteId));
    if (!involves) continue;
    const issues = validateSlurRelation(slur, ctx);
    if (issues.some((d) => d.code === "SLUR_VOICE_MISMATCH")) {
      diagnostics.push(
        diag(
          commandId,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_RELATION_CONFLICT,
          `Slur "${slurId}" voice identity conflict`,
          [slurId]
        )
      );
    }
  }

  const marks = state.performanceMarks ?? emptyPerformanceMarkState();
  for (const [markId, mark] of Object.entries(marks.tremolos)) {
    if (mark.mark !== "betweenTremolo") continue;
    const firstIds =
      mark.firstTarget.type === "note"
        ? [String(mark.firstTarget.noteId)]
        : mark.firstTarget.noteIds.map(String);
    const secondIds =
      mark.secondTarget.type === "note"
        ? [String(mark.secondTarget.noteId)]
        : mark.secondTarget.noteIds.map(String);
    const members = [...firstIds, ...secondIds];
    const involves = members.some((id) => changedIds.has(id));
    if (!involves) continue;
    for (const noteId of members) {
      const voice = voiceMap.get(noteId);
      if (voice != null && voice !== String(mark.voiceId)) {
        diagnostics.push(
          diag(
            commandId,
            REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_RELATION_CONFLICT,
            `Tremolo "${markId}" voice identity conflict`,
            [markId, noteId]
          )
        );
        break;
      }
    }
  }

  // Cross-staff beams also require same-voice identity.
  const xbeams = state.crossStaffBeams ?? emptyCrossStaffBeamState();
  for (const [groupId, group] of Object.entries(xbeams.groups)) {
    const involves = group.noteIds.some((id) => changedIds.has(String(id)));
    if (!involves) continue;
    for (const noteId of group.noteIds) {
      const voice = voiceMap.get(String(noteId));
      if (voice != null && voice !== String(group.voiceId)) {
        diagnostics.push(
          diag(
            commandId,
            REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_RELATION_CONFLICT,
            `Cross-staff beam "${groupId}" voice identity conflict`,
            [groupId, String(noteId)]
          )
        );
        break;
      }
    }
  }

  return diagnostics;
}

const STAFF_HELPER_HARD = new Set([
  "STAFF_MOVE_UNSUPPORTED_INSTRUMENT",
  "STAFF_MOVE_NOTE_NOT_FOUND",
  "STAFF_MOVE_WRONG_INSTRUMENT",
  "STAFF_MOVE_TARGET_NOT_FOUND",
]);

function mapStaffHelperCode(
  code: string
): ReassignDiagnosticCode {
  switch (code) {
    case "STAFF_MOVE_WRONG_INSTRUMENT":
      return REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_INSTRUMENT_MISMATCH;
    case "STAFF_MOVE_NOTE_NOT_FOUND":
      return REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_TARGET_EMPTY;
    default:
      return REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_INVALID;
  }
}

const VOICE_HELPER_HARD = new Set([
  "VOICE_ASSIGNMENT_NOTE_NOT_FOUND",
  "VOICE_ASSIGNMENT_WRONG_INSTRUMENT",
  "VOICE_ASSIGNMENT_STAFF_NOT_FOUND",
  "VOICE_ASSIGNMENT_TARGET_NOT_FOUND",
  "VOICE_ASSIGNMENT_TARGET_DISABLED",
  "VOICE_ASSIGNMENT_UNSUPPORTED_INSTRUMENT",
]);

function mapVoiceHelperCode(code: string): ReassignDiagnosticCode {
  switch (code) {
    case "VOICE_ASSIGNMENT_WRONG_INSTRUMENT":
    case "VOICE_ASSIGNMENT_UNSUPPORTED_INSTRUMENT":
      return REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_INSTRUMENT_MISMATCH;
    case "VOICE_ASSIGNMENT_NOTE_NOT_FOUND":
      return REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_TARGET_EMPTY;
    default:
      return REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_INVALID;
  }
}

export const reassignFullScoreNotesToStaffV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  ReassignFullScoreNotesToStaffCommandV1
> = {
  type: REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
  version: FULL_SCORE_REASSIGN_COMMAND_VERSION,
  capabilities: FULL_SCORE_REASSIGN_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    return planStaffReassign(state, command, context).diagnostics;
  },

  execute(state, command, context) {
    const check = planStaffReassign(state, command, context);
    if (check.diagnostics.length > 0) {
      return rejectedEditResult(state, [
        ...check.diagnostics,
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_PARTIAL_APPLICATION_BLOCKED,
          "Staff reassignment rejected before application"
        ),
      ]);
    }

    if (!check.plan || check.plan.kind === "noop") {
      return noopEditResult(state);
    }

    const nextBase: CommandBusHistoryState = {
      ...state,
      tracks: check.plan.tracks,
      noteRouting: check.plan.noteRouting,
      voiceRouting: state.voiceRouting,
    };

    const measureBeats = context.measureBeats ?? 4;
    const measureIds: MeasureId[] = [];
    const priorStaffIds: StaffId[] = [];
    for (const id of check.plan.movedNoteIds) {
      const note = findNote(state.tracks, id);
      if (!note) continue;
      const mid = measureIdForNote(note, context.measures, measureBeats);
      if (mid) measureIds.push(asMeasureId(String(mid)));
      const prior = state.noteRouting?.assignments?.[id]?.staffId;
      if (prior) priorStaffIds.push(asStaffId(String(prior)));
    }

    return appliedEditResult(
      nextBase,
      createEditChangeSet({
        noteIds: check.plan.movedNoteIds.map((id) => asNoteId(id)),
        instrumentIds: [asInstrumentId(String(command.payload.instrumentId))],
        staffIds: [
          asStaffId(String(command.payload.targetStaffId)),
          ...priorStaffIds,
        ],
        measureIds,
        structuralChange: false,
      })
    );
  },
};

type StaffPlan =
  | { kind: "noop" }
  | {
      kind: "apply";
      tracks: Tracks;
      noteRouting: NonNullable<CommandBusHistoryState["noteRouting"]>;
      movedNoteIds: string[];
    };

function planStaffReassign(
  state: CommandBusHistoryState,
  command: Readonly<ReassignFullScoreNotesToStaffCommandV1>,
  context: Readonly<EditCommandContext>
): { diagnostics: EditCommandDiagnostic[]; plan?: StaffPlan } {
  const diagnostics: EditCommandDiagnostic[] = [];
  const noteIds = sortedUniqueIds((command.payload.noteIds ?? []).map(String));

  if (noteIds.length === 0) {
    return {
      diagnostics: [
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_TARGET_EMPTY,
          "Staff reassignment target has no note IDs"
        ),
      ],
    };
  }

  if (
    sortedUniqueIds((command.payload.noteIds ?? []).map(String)).length !==
    (command.payload.noteIds ?? []).length
  ) {
    diagnostics.push(
      diag(
        command.id,
        REASSIGN_DIAGNOSTIC_CODES.REASSIGN_PARTIAL_APPLICATION_BLOCKED,
        "Duplicate note IDs in staff reassignment payload",
        (command.payload.noteIds ?? []).map(String)
      )
    );
  }

  const scoreDocument = context.scoreDocument;
  if (!scoreDocument) {
    return {
      diagnostics: [
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_INVALID,
          "scoreDocument is required for staff reassignment"
        ),
      ],
    };
  }

  const instrumentId = String(command.payload.instrumentId);
  const targetStaffId = asStaffId(String(command.payload.targetStaffId));

  if (!staffBelongsToInstrument(scoreDocument, instrumentId, targetStaffId)) {
    return {
      diagnostics: [
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_INVALID,
          `Target staff "${targetStaffId}" is invalid for instrument "${instrumentId}"`,
          [String(targetStaffId)]
        ),
      ],
    };
  }

  for (const id of noteIds) {
    const note = findNote(state.tracks, id);
    if (!note) {
      diagnostics.push(
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_TARGET_EMPTY,
          `Note "${id}" not found`,
          [id]
        )
      );
      continue;
    }
    if (!noteBelongsToInstrument(note, instrumentId, scoreDocument)) {
      diagnostics.push(
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_INSTRUMENT_MISMATCH,
          `Note "${id}" does not belong to instrument "${instrumentId}"`,
          [id]
        )
      );
    }
  }

  if (diagnostics.length > 0) return { diagnostics };

  const noteRouting = state.noteRouting ?? emptyNoteRoutingState();
  let allAlreadyOnTarget = true;
  for (const id of noteIds) {
    const note = findNote(state.tracks, id)!;
    const current = resolveStaffForNote(note, scoreDocument, noteRouting);
    if (String(current) !== String(targetStaffId)) {
      allAlreadyOnTarget = false;
      break;
    }
  }

  if (allAlreadyOnTarget) {
    return { diagnostics: [], plan: { kind: "noop" } };
  }

  if (!isPairedInstrument(scoreDocument, instrumentId)) {
    return {
      diagnostics: [
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_INVALID,
          `Instrument "${instrumentId}" cannot reassign between staves`,
          [instrumentId]
        ),
      ],
    };
  }

  const moved = moveNotesToPartStaff({
    noteIds,
    instrumentId,
    targetStaffId,
    tracks: state.tracks,
    noteRouting,
    document: scoreDocument,
  });

  const hard = moved.diagnostics.filter((d) => STAFF_HELPER_HARD.has(d.code));
  if (hard.length > 0) {
    return {
      diagnostics: hard.map((d) =>
        diag(
          command.id,
          mapStaffHelperCode(d.code),
          d.message,
          d.noteId ? [d.noteId] : undefined
        )
      ),
    };
  }

  if (!moved.changed) {
    return { diagnostics: [], plan: { kind: "noop" } };
  }

  // Atomicity: every requested note must either move or already be on target.
  const movedSet = new Set(moved.movedNoteIds);
  for (const id of noteIds) {
    if (movedSet.has(id)) continue;
    const note = findNote(state.tracks, id)!;
    const current = resolveStaffForNote(note, scoreDocument, noteRouting);
    if (String(current) !== String(targetStaffId)) {
      return {
        diagnostics: [
          diag(
            command.id,
            REASSIGN_DIAGNOSTIC_CODES.REASSIGN_PARTIAL_APPLICATION_BLOCKED,
            `Staff reassignment could not apply for note "${id}"`,
            [id]
          ),
        ],
      };
    }
  }

  const relationDiagnostics = validateStaffRelations(
    command.id,
    state,
    moved.noteRouting,
    scoreDocument,
    new Set(moved.movedNoteIds)
  );
  if (relationDiagnostics.length > 0) {
    return { diagnostics: relationDiagnostics };
  }

  return {
    diagnostics: [],
    plan: {
      kind: "apply",
      tracks: moved.tracks,
      noteRouting: moved.noteRouting,
      movedNoteIds: moved.movedNoteIds,
    },
  };
}

export const reassignFullScoreNotesToVoiceV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  ReassignFullScoreNotesToVoiceCommandV1
> = {
  type: REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
  version: FULL_SCORE_REASSIGN_COMMAND_VERSION,
  capabilities: FULL_SCORE_REASSIGN_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    return planVoiceReassign(state, command, context).diagnostics;
  },

  execute(state, command, context) {
    const check = planVoiceReassign(state, command, context);
    if (check.diagnostics.length > 0) {
      return rejectedEditResult(state, [
        ...check.diagnostics,
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_PARTIAL_APPLICATION_BLOCKED,
          "Voice reassignment rejected before application"
        ),
      ]);
    }

    if (!check.plan || check.plan.kind === "noop") {
      return noopEditResult(state);
    }

    const nextBase: CommandBusHistoryState = {
      ...state,
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: check.plan.voiceRouting,
    };
    const next = withUpdatedFingerprint(nextBase);

    const measureBeats = context.measureBeats ?? 4;
    const measureIds: MeasureId[] = [];
    const staffIds: StaffId[] = [];
    for (const id of check.plan.changedNoteIds) {
      const note = findNote(state.tracks, String(id));
      if (!note) continue;
      const mid = measureIdForNote(note, context.measures, measureBeats);
      if (mid) measureIds.push(asMeasureId(String(mid)));
      const staff = state.noteRouting?.assignments?.[String(id)]?.staffId;
      if (staff) staffIds.push(asStaffId(String(staff)));
    }

    return appliedEditResult(
      next,
      createEditChangeSet({
        noteIds: check.plan.changedNoteIds,
        instrumentIds: [asInstrumentId(String(command.payload.instrumentId))],
        staffIds,
        measureIds,
        structuralChange: false,
      })
    );
  },
};

type VoicePlan =
  | { kind: "noop" }
  | {
      kind: "apply";
      voiceRouting: NonNullable<CommandBusHistoryState["voiceRouting"]>;
      changedNoteIds: NoteId[];
    };

function planVoiceReassign(
  state: CommandBusHistoryState,
  command: Readonly<ReassignFullScoreNotesToVoiceCommandV1>,
  context: Readonly<EditCommandContext>
): { diagnostics: EditCommandDiagnostic[]; plan?: VoicePlan } {
  const diagnostics: EditCommandDiagnostic[] = [];
  const noteIds = sortedUniqueIds((command.payload.noteIds ?? []).map(String));

  if (noteIds.length === 0) {
    return {
      diagnostics: [
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_TARGET_EMPTY,
          "Voice reassignment target has no note IDs"
        ),
      ],
    };
  }

  if (
    sortedUniqueIds((command.payload.noteIds ?? []).map(String)).length !==
    (command.payload.noteIds ?? []).length
  ) {
    diagnostics.push(
      diag(
        command.id,
        REASSIGN_DIAGNOSTIC_CODES.REASSIGN_PARTIAL_APPLICATION_BLOCKED,
        "Duplicate note IDs in voice reassignment payload",
        (command.payload.noteIds ?? []).map(String)
      )
    );
  }

  const voiceDefinitions = context.voiceDefinitions;
  if (!voiceDefinitions || voiceDefinitions.length === 0) {
    return {
      diagnostics: [
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_INVALID,
          "voiceDefinitions are required for voice reassignment"
        ),
      ],
    };
  }

  const instrumentId = String(command.payload.instrumentId);
  const targetVoiceId = asVoiceId(String(command.payload.targetVoiceId));
  const target = voiceDefinitions.find(
    (v) => String(v.id) === String(targetVoiceId)
  );
  if (!target) {
    return {
      diagnostics: [
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_INVALID,
          `Target voice "${targetVoiceId}" is not in the part catalog`,
          [String(targetVoiceId)]
        ),
      ],
    };
  }
  if (!target.enabled) {
    return {
      diagnostics: [
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_INVALID,
          `Target voice "${targetVoiceId}" is disabled`,
          [String(targetVoiceId)]
        ),
      ],
    };
  }

  const scoreDocument = context.scoreDocument;
  const partInstrument = scoreDocument
    ? findInstrumentDefinition(scoreDocument, instrumentId)
    : undefined;
  if (
    partInstrument &&
    String(target.instrumentId) !== String(partInstrument.id)
  ) {
    return {
      diagnostics: [
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_INSTRUMENT_MISMATCH,
          `Target voice does not belong to instrument "${instrumentId}"`,
          [String(targetVoiceId)]
        ),
      ],
    };
  }
  if (!partInstrument) {
    // Fall back: catalog voice must still share instrumentId with definitions
    // resolved for this payload (already filtered by voiceDefinitions finder).
    const catalogOk = voiceDefinitions.some(
      (v) => String(v.instrumentId) === String(target.instrumentId)
    );
    if (!catalogOk) {
      return {
        diagnostics: [
          diag(
            command.id,
            REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_INSTRUMENT_MISMATCH,
            `Target voice does not belong to instrument "${instrumentId}"`,
            [String(targetVoiceId)]
          ),
        ],
      };
    }
  }

  for (const id of noteIds) {
    const note = findNote(state.tracks, id);
    if (!note) {
      diagnostics.push(
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_TARGET_EMPTY,
          `Note "${id}" not found`,
          [id]
        )
      );
      continue;
    }
    if (!noteBelongsToInstrument(note, instrumentId, scoreDocument)) {
      diagnostics.push(
        diag(
          command.id,
          REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_INSTRUMENT_MISMATCH,
          `Note "${id}" does not belong to instrument "${instrumentId}"`,
          [id]
        )
      );
    }
  }

  if (diagnostics.length > 0) return { diagnostics };

  const assigned = assignNotesToVoice({
    noteIds,
    targetVoiceId,
    instrumentId,
    tracks: state.tracks,
    noteRouting: state.noteRouting ?? emptyNoteRoutingState(),
    voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
    voiceDefinitions,
    document: scoreDocument,
  });

  const hard = assigned.diagnostics.filter((d) =>
    VOICE_HELPER_HARD.has(d.code)
  );
  if (hard.length > 0) {
    return {
      diagnostics: hard.map((d) =>
        diag(
          command.id,
          mapVoiceHelperCode(d.code),
          d.message,
          d.noteId ? [d.noteId] : undefined
        )
      ),
    };
  }

  if (!assigned.changed) {
    return { diagnostics: [], plan: { kind: "noop" } };
  }

  const changedSet = new Set(assigned.changedNoteIds.map(String));
  for (const id of noteIds) {
    if (changedSet.has(id)) continue;
    const already = assigned.unchangedNoteIds.some((x) => String(x) === id);
    if (!already) {
      return {
        diagnostics: [
          diag(
            command.id,
            REASSIGN_DIAGNOSTIC_CODES.REASSIGN_PARTIAL_APPLICATION_BLOCKED,
            `Voice reassignment could not apply for note "${id}"`,
            [id]
          ),
        ],
      };
    }
  }

  const relationDiagnostics = validateVoiceRelations(
    command.id,
    state,
    assigned.voiceRouting,
    changedSet
  );
  if (relationDiagnostics.length > 0) {
    return { diagnostics: relationDiagnostics };
  }

  return {
    diagnostics: [],
    plan: {
      kind: "apply",
      voiceRouting: assigned.voiceRouting,
      changedNoteIds: assigned.changedNoteIds,
    },
  };
}

export function registerFullScoreReassignHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const staff = registerEditCommandHandler(
    registry,
    reassignFullScoreNotesToStaffV1Handler
  );
  if (!staff.ok) return staff;
  return registerEditCommandHandler(
    registry,
    reassignFullScoreNotesToVoiceV1Handler
  );
}
