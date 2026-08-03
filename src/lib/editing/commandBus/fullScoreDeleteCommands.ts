/**
 * Phase 3D.2 — DELETE_FULL_SCORE_NOTES_V1 pure command handler.
 *
 * Atomic note/chord deletion with deterministic dependency cleanup.
 * No React, Zustand, DOM, VexFlow, or cache access.
 * Full Score surface remains policy-blocked until Phase 3D.7 allowlist.
 * Headless (+ optional Current Part) surfaces may execute via capabilities.
 */

import { pruneVoiceRoutingAssignments } from "@/lib/notation/voices/partVoiceAssignmentCommands";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import {
  normalizeArpeggioMarksAfterNoteDeletion,
  normalizeGlissandosAfterNoteDeletion,
  normalizeTremolosAfterNoteDeletion,
} from "@/lib/notation/performance";
import type { Note, Tracks } from "@/types/music";
import { emptyBeamOverrideState, pruneBeamOverrides } from "@/types/beamOverride";
import {
  emptyCrossStaffBeamState,
  pruneCrossStaffBeams,
} from "@/types/crossStaffBeam";
import {
  emptyCrossStaffPlacementState,
  pruneCrossStaffPlacements,
} from "@/types/crossStaffPlacement";
import {
  emptyExpressiveMarkState,
  pruneExpressiveMarksForNotes,
} from "@/types/expressiveMarks";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  emptyPerformanceMarkState,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
import {
  emptySlurRelationState,
  pruneSlurRelations,
} from "@/types/notationSlur";
import {
  emptyTieRelationState,
  pruneTieRelations,
} from "@/types/notationTie";
import {
  emptyTupletGroupState,
  pruneTupletGroups,
} from "@/types/notationTuplet";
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
import { appliedEditResult, rejectedEditResult } from "./result";
import type {
  EditCommandDiagnostic,
  EditCommandEnvelope,
} from "./types";

export const DELETE_FULL_SCORE_NOTES_V1 = "DELETE_FULL_SCORE_NOTES_V1" as const;
export const FULL_SCORE_DELETE_COMMAND_VERSION = 1 as const;

export const DELETE_NOTES_DIAGNOSTIC_CODES = {
  DELETE_NOTES_TARGET_EMPTY: "DELETE_NOTES_TARGET_EMPTY",
  DELETE_NOTE_NOT_FOUND: "DELETE_NOTE_NOT_FOUND",
  DELETE_NOTE_INSTRUMENT_MISMATCH: "DELETE_NOTE_INSTRUMENT_MISMATCH",
  DELETE_CHORD_MEMBERSHIP_STALE: "DELETE_CHORD_MEMBERSHIP_STALE",
  DELETE_DEPENDENCY_CLEANUP_FAILED: "DELETE_DEPENDENCY_CLEANUP_FAILED",
  DELETE_TUPLET_WOULD_CORRUPT_MEASURE: "DELETE_TUPLET_WOULD_CORRUPT_MEASURE",
  DELETE_BEAM_GROUP_INVALID: "DELETE_BEAM_GROUP_INVALID",
  DELETE_NOTES_PARTIAL_APPLICATION_BLOCKED:
    "DELETE_NOTES_PARTIAL_APPLICATION_BLOCKED",
} as const;

export type DeleteNotesDiagnosticCode =
  (typeof DELETE_NOTES_DIAGNOSTIC_CODES)[keyof typeof DELETE_NOTES_DIAGNOSTIC_CODES];

/**
 * Headless + Current Part + Full Score surface capability.
 * Global Full Score allowlist still rejects until Phase 3D.7.
 */
export const FULL_SCORE_DELETE_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["headless", "currentPart", "fullScore"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

export type DeleteFullScoreNotesPayloadV1 = {
  noteIds: NoteId[];
  expectedInstrumentIds?: InstrumentId[];
  deletionMode: "selectedNotes" | "wholeChord";
};

export type DeleteFullScoreNotesCommandV1 = EditCommandEnvelope<
  typeof DELETE_FULL_SCORE_NOTES_V1,
  DeleteFullScoreNotesPayloadV1
>;

function diag(
  commandId: DeleteFullScoreNotesCommandV1["id"],
  code: DeleteNotesDiagnosticCode,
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

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function sortedUniqueNoteIds(ids: readonly NoteId[]): NoteId[] {
  const seen = new Set<string>();
  const out: NoteId[] = [];
  for (const id of ids) {
    if (!isValidId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(asNoteId(id));
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return out;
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

function removeNotesFromTracks(tracks: Tracks, noteIds: ReadonlySet<string>): Tracks {
  const filter = (notes: Note[]) => notes.filter((n) => !noteIds.has(n.id));
  return {
    strings: filter(tracks.strings),
    woodwinds: filter(tracks.woodwinds),
    brass: filter(tracks.brass),
    percussion: filter(tracks.percussion),
  };
}

function pruneNoteRoutingAssignments(
  noteRouting: CommandBusHistoryState["noteRouting"],
  noteIds: readonly string[]
): CommandBusHistoryState["noteRouting"] {
  const remove = new Set(noteIds.map(String));
  const assignments = { ...(noteRouting?.assignments ?? {}) };
  let changed = false;
  for (const id of Object.keys(assignments)) {
    if (remove.has(id)) {
      delete assignments[id];
      changed = true;
    }
  }
  if (!changed) return noteRouting ?? emptyNoteRoutingState();
  return {
    ...(noteRouting ?? emptyNoteRoutingState()),
    assignments,
  };
}

function removedRecordKeys(
  before: Record<string, unknown>,
  after: Record<string, unknown>
): string[] {
  const out: string[] = [];
  for (const key of Object.keys(before)) {
    if (!(key in after)) out.push(key);
  }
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

/**
 * Detect co-onset peers that should be included for wholeChord deletion.
 * Uses note.time + instrument string + staff from routing when available.
 */
function findChordPeers(
  tracks: Tracks,
  noteRouting: CommandBusHistoryState["noteRouting"],
  voiceRouting: CommandBusHistoryState["voiceRouting"],
  note: Note
): string[] {
  const staffId = noteRouting?.assignments?.[note.id]?.staffId;
  const voiceId = voiceRouting?.assignments?.[note.id]?.voiceId;
  const peers: string[] = [];
  for (const candidate of allNotes(tracks)) {
    if (candidate.velocity === 0) continue;
    if (candidate.instrument !== note.instrument) continue;
    if (candidate.time !== note.time) continue;
    if (staffId) {
      const candStaff = noteRouting?.assignments?.[candidate.id]?.staffId;
      if (candStaff && String(candStaff) !== String(staffId)) continue;
    }
    if (voiceId) {
      const candVoice = voiceRouting?.assignments?.[candidate.id]?.voiceId;
      if (candVoice && String(candVoice) !== String(voiceId)) continue;
    }
    peers.push(candidate.id);
  }
  return peers;
}

function measureIdForNote(
  note: Note,
  measures: readonly { id: MeasureId; order: number }[] | undefined,
  measureBeats: number
): MeasureId | undefined {
  if (!measures || measures.length === 0) return undefined;
  const order = Math.max(0, Math.floor(note.time / measureBeats));
  const match = measures.find((m) => m.order === order);
  return match?.id;
}

function validateTupletSafety(
  commandId: DeleteFullScoreNotesCommandV1["id"],
  tuplets: CommandBusHistoryState["tuplets"],
  deleteSet: ReadonlySet<string>
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const state = tuplets ?? emptyTupletGroupState();
  for (const [tupletId, tuplet] of Object.entries(state.tuplets)) {
    const members = tuplet.noteIds.map(String);
    const deletedCount = members.filter((id) => deleteSet.has(id)).length;
    if (deletedCount === 0) continue;
    const remaining = members.length - deletedCount;
    // Partial delete that would leave ≥2 members risks corrupt rhythm.
    if (deletedCount < members.length && remaining >= 2) {
      diagnostics.push(
        diag(
          commandId,
          DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_TUPLET_WOULD_CORRUPT_MEASURE,
          `Partial deletion would leave tuplet "${tupletId}" rhythmically corrupt`,
          [tupletId, ...members]
        )
      );
    }
  }
  return diagnostics;
}

function applyDependencyCleanup(
  state: CommandBusHistoryState,
  noteIds: readonly string[],
  commandId: DeleteFullScoreNotesCommandV1["id"]
): {
  ok: true;
  next: CommandBusHistoryState;
  relationIds: string[];
  engravingMarkIds: string[];
} | {
  ok: false;
  diagnostics: EditCommandDiagnostic[];
} {
  try {
    const relationIds: string[] = [];
    const engravingMarkIds: string[] = [];

    const beforeTies = state.ties ?? emptyTieRelationState();
    const afterTies = pruneTieRelations(beforeTies, noteIds);
    relationIds.push(
      ...removedRecordKeys(beforeTies.ties, afterTies.ties)
    );

    const beforeSlurs = state.slurs ?? emptySlurRelationState();
    const afterSlurs = pruneSlurRelations(beforeSlurs, noteIds);
    relationIds.push(
      ...removedRecordKeys(beforeSlurs.slurs, afterSlurs.slurs)
    );

    const beforeTuplets = state.tuplets ?? emptyTupletGroupState();
    const afterTuplets = pruneTupletGroups(beforeTuplets, noteIds);
    relationIds.push(
      ...removedRecordKeys(beforeTuplets.tuplets, afterTuplets.tuplets)
    );

    const beforeBeams = state.beamOverrides ?? emptyBeamOverrideState();
    const afterBeams = pruneBeamOverrides(beforeBeams, noteIds);
    for (const [id, override] of Object.entries(afterBeams.overrides)) {
      const minMembers = override.mode === "break" ? 1 : 2;
      if (override.noteIds.length < minMembers) {
        return {
          ok: false,
          diagnostics: [
            diag(
              commandId,
              DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_BEAM_GROUP_INVALID,
              `Beam override "${id}" invalid after delete prune`,
              [id]
            ),
          ],
        };
      }
    }
    relationIds.push(
      ...removedRecordKeys(beforeBeams.overrides, afterBeams.overrides)
    );

    const beforeXBeams = state.crossStaffBeams ?? emptyCrossStaffBeamState();
    const afterXBeams = pruneCrossStaffBeams(beforeXBeams, noteIds);
    relationIds.push(
      ...removedRecordKeys(beforeXBeams.groups, afterXBeams.groups)
    );

    const beforePlacements =
      state.crossStaffPlacements ?? emptyCrossStaffPlacementState();
    const afterPlacements = pruneCrossStaffPlacements(beforePlacements, noteIds);

    const beforeExpressive =
      state.expressiveMarks ?? emptyExpressiveMarkState();
    const afterExpressive = pruneExpressiveMarksForNotes(
      beforeExpressive,
      noteIds
    );
    engravingMarkIds.push(
      ...removedRecordKeys(
        beforeExpressive.articulations,
        afterExpressive.articulations
      )
    );

    const beforePerf =
      state.performanceMarks ?? emptyPerformanceMarkState();
    const afterTremolo = normalizeTremolosAfterNoteDeletion(
      beforePerf,
      noteIds
    );
    const afterArpeggio = normalizeArpeggioMarksAfterNoteDeletion(
      afterTremolo,
      noteIds,
      state.tracks,
      state.noteRouting
    );
    const afterPerf = normalizeGlissandosAfterNoteDeletion(
      afterArpeggio,
      noteIds
    );

    const collectPerfRemoved = (
      before: PerformanceMarkState,
      after: PerformanceMarkState
    ) => {
      engravingMarkIds.push(
        ...removedRecordKeys(before.tremolos, after.tremolos),
        ...removedRecordKeys(before.arpeggios, after.arpeggios),
        ...removedRecordKeys(before.glissandos, after.glissandos)
      );
      // Normalized arpeggios may mint replacement IDs — include them.
      for (const id of Object.keys(after.arpeggios)) {
        if (!(id in before.arpeggios)) engravingMarkIds.push(id);
      }
    };
    collectPerfRemoved(beforePerf, afterPerf);

    const nextRouting = pruneNoteRoutingAssignments(state.noteRouting, noteIds);
    const nextVoice = pruneVoiceRoutingAssignments(
      state.voiceRouting ?? emptyVoiceRoutingState(),
      noteIds
    );

    const next: CommandBusHistoryState = {
      ...state,
      noteRouting: nextRouting,
      voiceRouting: nextVoice,
      ties: afterTies,
      slurs: afterSlurs,
      tuplets: afterTuplets,
      beamOverrides: afterBeams,
      crossStaffBeams: afterXBeams,
      crossStaffPlacements: afterPlacements,
      expressiveMarks: afterExpressive,
      performanceMarks: afterPerf,
    };

    return {
      ok: true,
      next,
      relationIds,
      engravingMarkIds,
    };
  } catch (error) {
    return {
      ok: false,
      diagnostics: [
        diag(
          commandId,
          DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_DEPENDENCY_CLEANUP_FAILED,
          error instanceof Error
            ? error.message
            : "Dependency cleanup failed"
        ),
      ],
    };
  }
}

export const deleteFullScoreNotesV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  DeleteFullScoreNotesCommandV1
> = {
  type: DELETE_FULL_SCORE_NOTES_V1,
  version: FULL_SCORE_DELETE_COMMAND_VERSION,
  capabilities: FULL_SCORE_DELETE_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const diagnostics: EditCommandDiagnostic[] = [];
    const { payload } = command;
    const rawIds = payload.noteIds ?? [];

    if (rawIds.length === 0) {
      diagnostics.push(
        diag(
          command.id,
          DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_NOTES_TARGET_EMPTY,
          "Delete target has no note IDs"
        )
      );
      return diagnostics;
    }

    const unique = sortedUniqueNoteIds(rawIds);
    if (unique.length !== rawIds.length) {
      diagnostics.push(
        diag(
          command.id,
          DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_NOTES_PARTIAL_APPLICATION_BLOCKED,
          "Delete payload contains duplicate note IDs",
          rawIds.map(String)
        )
      );
    }

    if (unique.length === 0) {
      diagnostics.push(
        diag(
          command.id,
          DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_NOTES_TARGET_EMPTY,
          "Delete target empty after normalization"
        )
      );
      return diagnostics;
    }

    const deleteSet = new Set(unique.map(String));
    const found: Note[] = [];
    for (const noteId of unique) {
      const note = findNote(state.tracks, String(noteId));
      if (!note) {
        diagnostics.push(
          diag(
            command.id,
            DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_NOTE_NOT_FOUND,
            `Note "${noteId}" not found`,
            [String(noteId)]
          )
        );
        continue;
      }
      found.push(note);

      if (payload.expectedInstrumentIds && payload.expectedInstrumentIds.length > 0) {
        const expected = new Set(
          payload.expectedInstrumentIds.map((id) => String(id))
        );
        const noteInstrument = String(note.instrument ?? "");
        const matchesCanonicalInstrument = context.scoreDocument?.instruments.some(
          (instrument) =>
            expected.has(String(instrument.id)) &&
            (instrument.templateKey === noteInstrument ||
              instrument.legacyTrackId === noteInstrument)
        );
        if (!expected.has(noteInstrument) && !matchesCanonicalInstrument) {
          diagnostics.push(
            diag(
              command.id,
              DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_NOTE_INSTRUMENT_MISMATCH,
              `Note "${noteId}" instrument "${noteInstrument}" not in expected set`,
              [String(noteId), noteInstrument]
            )
          );
        }
      }
    }

    if (diagnostics.some((d) => d.severity === "error")) {
      return diagnostics;
    }

    if (payload.deletionMode === "wholeChord") {
      for (const note of found) {
        const peers = findChordPeers(
          state.tracks,
          state.noteRouting,
          state.voiceRouting,
          note
        );
        for (const peerId of peers) {
          if (!deleteSet.has(peerId)) {
            diagnostics.push(
              diag(
                command.id,
                DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_CHORD_MEMBERSHIP_STALE,
                `Chord deletion omitted member "${peerId}"`,
                [peerId, note.id]
              )
            );
          }
        }
      }
    }

    diagnostics.push(
      ...validateTupletSafety(command.id, state.tuplets, deleteSet)
    );

    void context;
    return diagnostics;
  },

  execute(state, command, context) {
    const { payload } = command;
    const noteIds = sortedUniqueNoteIds(payload.noteIds ?? []);
    if (noteIds.length === 0) {
      return rejectedEditResult(state, [
        diag(
          command.id,
          DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_NOTES_TARGET_EMPTY,
          "Delete target has no note IDs"
        ),
      ]);
    }

    // Re-validate atomically so execute never partially applies.
    const validation = deleteFullScoreNotesV1Handler.validate(
      state,
      command,
      context
    );
    if (validation.some((d) => d.severity === "error")) {
      return rejectedEditResult(state, [
        ...validation,
        diag(
          command.id,
          DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_NOTES_PARTIAL_APPLICATION_BLOCKED,
          "Delete rejected before application"
        ),
      ]);
    }

    const deleteSet = new Set(noteIds.map(String));
    const staffIds: StaffId[] = [];
    const instrumentIds: InstrumentId[] = [];
    const measureIds: MeasureId[] = [];
    const measureBeats = context.measureBeats ?? 4;

    for (const noteId of noteIds) {
      const note = findNote(state.tracks, String(noteId))!;
      instrumentIds.push(asInstrumentId(String(note.instrument)));
      const staff = state.noteRouting?.assignments?.[String(noteId)]?.staffId;
      if (staff) staffIds.push(asStaffId(String(staff)));
      const measureId = measureIdForNote(note, context.measures, measureBeats);
      if (measureId) measureIds.push(measureId);
    }

    const cleanup = applyDependencyCleanup(state, noteIds.map(String), command.id);
    if (!cleanup.ok) {
      return rejectedEditResult(state, [
        ...cleanup.diagnostics,
        diag(
          command.id,
          DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_NOTES_PARTIAL_APPLICATION_BLOCKED,
          "Delete rejected during dependency cleanup"
        ),
      ]);
    }

    const nextTracks = removeNotesFromTracks(state.tracks, deleteSet);
    const nextBase: CommandBusHistoryState = {
      ...cleanup.next,
      tracks: nextTracks,
    };
    const next = withUpdatedFingerprint(nextBase);

    return appliedEditResult(
      next,
      createEditChangeSet({
        noteIds,
        instrumentIds,
        staffIds,
        measureIds,
        relationIds: cleanup.relationIds,
        engravingMarkIds: cleanup.engravingMarkIds,
        structuralChange: false,
      })
    );
  },
};

export function registerFullScoreDeleteHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  return registerEditCommandHandler(registry, deleteFullScoreNotesV1Handler);
}
