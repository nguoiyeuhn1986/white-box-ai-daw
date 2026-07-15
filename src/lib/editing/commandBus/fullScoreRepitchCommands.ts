/**
 * Phase 3D.3 — REPITCH_FULL_SCORE_NOTES_V1 pure command handler.
 *
 * Changes pitch/spelling only. Never mutates staff, voice, onset, duration,
 * routing, or clef. Never reruns pitch-split or voice heuristics.
 * Full Score surface remains policy-blocked until Phase 3D.7.
 */

import { noteUpdatesForPartRepitch } from "@/lib/notation/partStaffAwareRepitch";
import { validateTieRelation } from "@/lib/notation/relations/validateNotationRelations";
import type { FullScorePitchInput } from "@/lib/fullScoreInput/types";
import { fullScorePitchToString } from "@/lib/fullScoreInput/durationPitch";
import type { Note, Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import {
  asInstrumentId,
  asNoteId,
  asStaffId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
  type StaffId,
} from "@/types/orchestralScore";
import { createEditChangeSet } from "./changeSet";
import type { CommandBusHistoryState } from "./historyState";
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
import type {
  EditCommandDiagnostic,
  EditCommandEnvelope,
} from "./types";

export const REPITCH_FULL_SCORE_NOTES_V1 = "REPITCH_FULL_SCORE_NOTES_V1" as const;
export const FULL_SCORE_REPITCH_COMMAND_VERSION = 1 as const;

export const REPITCH_NOTES_DIAGNOSTIC_CODES = {
  REPITCH_TARGET_EMPTY: "REPITCH_TARGET_EMPTY",
  REPITCH_NOTE_NOT_FOUND: "REPITCH_NOTE_NOT_FOUND",
  REPITCH_PITCH_INVALID: "REPITCH_PITCH_INVALID",
  REPITCH_DUPLICATE_NOTE: "REPITCH_DUPLICATE_NOTE",
  REPITCH_TIE_CONFLICT: "REPITCH_TIE_CONFLICT",
  REPITCH_GLISSANDO_CONFLICT: "REPITCH_GLISSANDO_CONFLICT",
  REPITCH_RELATION_REVALIDATION_FAILED: "REPITCH_RELATION_REVALIDATION_FAILED",
  REPITCH_PARTIAL_APPLICATION_BLOCKED: "REPITCH_PARTIAL_APPLICATION_BLOCKED",
} as const;

export type RepitchNotesDiagnosticCode =
  (typeof REPITCH_NOTES_DIAGNOSTIC_CODES)[keyof typeof REPITCH_NOTES_DIAGNOSTIC_CODES];

/**
 * Headless + Current Part + Full Score surface capability.
 * Global Full Score allowlist still rejects until Phase 3D.7.
 */
export const FULL_SCORE_REPITCH_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["headless", "currentPart", "fullScore"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

export type FullScoreRepitchChangeV1 = {
  noteId: NoteId;
  pitch: FullScorePitchInput;
};

export type RepitchFullScoreNotesPayloadV1 = {
  changes: FullScoreRepitchChangeV1[];
};

export type RepitchFullScoreNotesCommandV1 = EditCommandEnvelope<
  typeof REPITCH_FULL_SCORE_NOTES_V1,
  RepitchFullScoreNotesPayloadV1
>;

function diag(
  commandId: RepitchFullScoreNotesCommandV1["id"],
  code: RepitchNotesDiagnosticCode,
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
  return allNotes(tracks).find((note) => note.id === noteId);
}

function buildNotesById(tracks: Tracks): Map<string, Note> {
  const map = new Map<string, Note>();
  for (const note of allNotes(tracks)) {
    map.set(note.id, note);
  }
  return map;
}

function applyPitchPatches(
  tracks: Tracks,
  patches: ReadonlyMap<string, string>
): Tracks {
  const mapFamily = (notes: Note[]) =>
    notes.map((note) => {
      const nextPitch = patches.get(note.id);
      if (nextPitch === undefined || nextPitch === note.pitch) return note;
      const { notePatch } = noteUpdatesForPartRepitch({
        note,
        nextPitch,
        noteRouting: emptyNoteRoutingState(),
      });
      return { ...note, pitch: notePatch.pitch };
    });
  return {
    strings: mapFamily(tracks.strings),
    woodwinds: mapFamily(tracks.woodwinds),
    brass: mapFamily(tracks.brass),
    percussion: mapFamily(tracks.percussion),
  };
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

type ResolvedChange = {
  noteId: NoteId;
  note: Note;
  nextPitch: string;
};

function resolveChanges(
  state: CommandBusHistoryState,
  command: Readonly<RepitchFullScoreNotesCommandV1>
): { ok: true; changes: ResolvedChange[] } | {
  ok: false;
  diagnostics: EditCommandDiagnostic[];
} {
  const diagnostics: EditCommandDiagnostic[] = [];
  const raw = command.payload.changes ?? [];

  if (raw.length === 0) {
    return {
      ok: false,
      diagnostics: [
        diag(
          command.id,
          REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_TARGET_EMPTY,
          "Repitch target has no changes"
        ),
      ],
    };
  }

  const seen = new Set<string>();
  const changes: ResolvedChange[] = [];

  for (const change of raw) {
    const noteId = asNoteId(String(change.noteId));
    if (seen.has(String(noteId))) {
      diagnostics.push(
        diag(
          command.id,
          REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_DUPLICATE_NOTE,
          `Duplicate note ID in repitch payload: "${noteId}"`,
          [String(noteId)]
        )
      );
      continue;
    }
    seen.add(String(noteId));

    const nextPitch = fullScorePitchToString(change.pitch);
    if (!nextPitch) {
      diagnostics.push(
        diag(
          command.id,
          REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_PITCH_INVALID,
          `Invalid pitch for note "${noteId}"`,
          [String(noteId)]
        )
      );
      continue;
    }

    const note = findNote(state.tracks, String(noteId));
    if (!note) {
      diagnostics.push(
        diag(
          command.id,
          REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_NOTE_NOT_FOUND,
          `Note "${noteId}" not found`,
          [String(noteId)]
        )
      );
      continue;
    }

    changes.push({ noteId, note, nextPitch });
  }

  if (diagnostics.length > 0) {
    return { ok: false, diagnostics };
  }
  return { ok: true, changes };
}

/**
 * Conservative relation policy for Phase 3D.3:
 * - reject when a tie would become pitch-incompatible
 * - allow glissando endpoint pitch updates when pitches still differ
 * - reject same-pitch glissando
 * Never silently deletes relations.
 */
function revalidatePitchRelations(
  commandId: RepitchFullScoreNotesCommandV1["id"],
  state: CommandBusHistoryState,
  projectedTracks: Tracks,
  changedNoteIds: ReadonlySet<string>
): {
  ok: true;
  affectedRelationIds: string[];
} | {
  ok: false;
  diagnostics: EditCommandDiagnostic[];
} {
  const diagnostics: EditCommandDiagnostic[] = [];
  const affectedRelationIds: string[] = [];
  const notesById = buildNotesById(projectedTracks);
  const voiceIdByNoteId = new Map<string, string>();
  for (const [noteId, assignment] of Object.entries(
    state.voiceRouting?.assignments ?? {}
  )) {
    voiceIdByNoteId.set(noteId, String(assignment.voiceId));
  }
  const ctx = {
    notesById,
    voiceIdByNoteId,
  };

  try {
    const ties = state.ties ?? emptyTieRelationState();
    for (const [tieId, tie] of Object.entries(ties.ties)) {
      const involves =
        changedNoteIds.has(String(tie.fromNoteId)) ||
        changedNoteIds.has(String(tie.toNoteId));
      if (!involves) continue;
      affectedRelationIds.push(tieId);
      const issues = validateTieRelation(tie, ctx);
      if (issues.some((d) => d.code === "TIE_PITCH_MISMATCH")) {
        diagnostics.push(
          diag(
            commandId,
            REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_TIE_CONFLICT,
            `Repitch would invalidate tie "${tieId}"`,
            [tieId, String(tie.fromNoteId), String(tie.toNoteId)]
          )
        );
      } else if (issues.length > 0) {
        diagnostics.push(
          diag(
            commandId,
            REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_RELATION_REVALIDATION_FAILED,
            `Tie "${tieId}" failed revalidation after repitch`,
            [tieId, ...issues.map((d) => d.code)]
          )
        );
      }
    }

    const glissandos =
      state.performanceMarks ?? emptyPerformanceMarkState();
    for (const [markId, mark] of Object.entries(glissandos.glissandos)) {
      const involves =
        changedNoteIds.has(String(mark.fromNoteId)) ||
        changedNoteIds.has(String(mark.toNoteId));
      if (!involves) continue;
      affectedRelationIds.push(markId);
      const from = notesById.get(String(mark.fromNoteId));
      const to = notesById.get(String(mark.toNoteId));
      if (!from || !to) {
        diagnostics.push(
          diag(
            commandId,
            REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_RELATION_REVALIDATION_FAILED,
            `Glissando "${markId}" missing endpoint after projected repitch`,
            [markId]
          )
        );
        continue;
      }
      if (from.pitch === to.pitch) {
        diagnostics.push(
          diag(
            commandId,
            REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_GLISSANDO_CONFLICT,
            `Repitch would make glissando "${markId}" same-pitch`,
            [markId, String(mark.fromNoteId), String(mark.toNoteId)]
          )
        );
      }
    }
  } catch (error) {
    return {
      ok: false,
      diagnostics: [
        diag(
          commandId,
          REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_RELATION_REVALIDATION_FAILED,
          error instanceof Error
            ? error.message
            : "Relation revalidation failed"
        ),
      ],
    };
  }

  if (diagnostics.length > 0) {
    return { ok: false, diagnostics };
  }
  return {
    ok: true,
    affectedRelationIds: [...new Set(affectedRelationIds)].sort(),
  };
}

export const repitchFullScoreNotesV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RepitchFullScoreNotesCommandV1
> = {
  type: REPITCH_FULL_SCORE_NOTES_V1,
  version: FULL_SCORE_REPITCH_COMMAND_VERSION,
  capabilities: FULL_SCORE_REPITCH_HANDLER_CAPABILITIES,

  validate(state, command) {
    const resolved = resolveChanges(state, command);
    if (!resolved.ok) return resolved.diagnostics;

    const patches = new Map<string, string>();
    for (const change of resolved.changes) {
      patches.set(String(change.noteId), change.nextPitch);
    }
    const projected = applyPitchPatches(state.tracks, patches);
    const changedIds = new Set(resolved.changes.map((c) => String(c.noteId)));
    const relations = revalidatePitchRelations(
      command.id,
      state,
      projected,
      changedIds
    );
    if (!relations.ok) return relations.diagnostics;
    return [];
  },

  execute(state, command, context) {
    const resolved = resolveChanges(state, command);
    if (!resolved.ok) {
      return rejectedEditResult(state, [
        ...resolved.diagnostics,
        diag(
          command.id,
          REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_PARTIAL_APPLICATION_BLOCKED,
          "Repitch rejected before application"
        ),
      ]);
    }

    const patches = new Map<string, string>();
    let anyChange = false;
    for (const change of resolved.changes) {
      patches.set(String(change.noteId), change.nextPitch);
      if (change.note.pitch !== change.nextPitch) anyChange = true;
    }

    if (!anyChange) {
      return noopEditResult(state);
    }

    const projectedTracks = applyPitchPatches(state.tracks, patches);
    const changedIds = new Set(
      resolved.changes
        .filter((c) => c.note.pitch !== c.nextPitch)
        .map((c) => String(c.noteId))
    );
    const relations = revalidatePitchRelations(
      command.id,
      state,
      projectedTracks,
      changedIds
    );
    if (!relations.ok) {
      return rejectedEditResult(state, [
        ...relations.diagnostics,
        diag(
          command.id,
          REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_PARTIAL_APPLICATION_BLOCKED,
          "Repitch rejected during relation revalidation"
        ),
      ]);
    }

    const noteIds: NoteId[] = [];
    const instrumentIds: InstrumentId[] = [];
    const staffIds: StaffId[] = [];
    const measureIds: MeasureId[] = [];
    const measureBeats = context.measureBeats ?? 4;

    for (const change of resolved.changes) {
      if (change.note.pitch === change.nextPitch) continue;
      noteIds.push(change.noteId);
      instrumentIds.push(asInstrumentId(String(change.note.instrument)));
      const staff =
        state.noteRouting?.assignments?.[String(change.noteId)]?.staffId;
      if (staff) staffIds.push(asStaffId(String(staff)));
      const measureId = measureIdForNote(
        change.note,
        context.measures,
        measureBeats
      );
      if (measureId) measureIds.push(measureId);
    }

    // Preserve routing / clef / unrelated metadata by reference.
    const next: CommandBusHistoryState = {
      ...state,
      tracks: projectedTracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting,
    };

    return appliedEditResult(
      next,
      createEditChangeSet({
        noteIds,
        instrumentIds,
        staffIds,
        measureIds,
        relationIds: relations.affectedRelationIds,
        structuralChange: false,
      })
    );
  },
};

export function registerFullScoreRepitchHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  return registerEditCommandHandler(registry, repitchFullScoreNotesV1Handler);
}
