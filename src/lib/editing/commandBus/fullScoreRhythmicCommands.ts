/**
 * Phase 3D.4 — Full Score duration + in-time move commands.
 *
 * SET_FULL_SCORE_NOTE_DURATION_V1 / MOVE_FULL_SCORE_NOTES_IN_TIME_V1
 * Pure handlers. Rational capacity checks. No measure create/delete.
 * Full Score surface remains policy-blocked until Phase 3D.7.
 */

import {
  fullScoreAbsoluteBeat,
  fullScoreDurationToBeats,
  fullScoreDurationToNotation,
  fullScorePositionToBeatInMeasure,
} from "@/lib/fullScoreInput/durationPitch";
import { fullScoreDurationToWholeNoteOffset } from "@/lib/fullScoreInput/inputGrid";
import { normalizeFullScoreInputDuration } from "@/lib/fullScoreInput/session";
import type { FullScoreInputDuration } from "@/lib/fullScoreInput/types";
import { notesCollidingInActiveVoice } from "@/lib/notation/voices/partVoiceAwareInput";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { canPlaceAtVoice, noteStaffClef } from "@/lib/notationUtils";
import { validateTieRelation } from "@/lib/notation/relations/validateNotationRelations";
import {
  addRational,
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { Note, TrackFamily, Tracks } from "@/types/music";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
  type StaffId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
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
import { appliedEditResult, rejectedEditResult } from "./result";
import type {
  EditCommandContext,
  EditCommandDiagnostic,
  EditCommandEnvelope,
} from "./types";

export const SET_FULL_SCORE_NOTE_DURATION_V1 =
  "SET_FULL_SCORE_NOTE_DURATION_V1" as const;
export const MOVE_FULL_SCORE_NOTES_IN_TIME_V1 =
  "MOVE_FULL_SCORE_NOTES_IN_TIME_V1" as const;
export const FULL_SCORE_RHYTHMIC_COMMAND_VERSION = 1 as const;

export const RHYTHMIC_EDIT_DIAGNOSTIC_CODES = {
  DURATION_TARGET_EMPTY: "DURATION_TARGET_EMPTY",
  DURATION_VALUE_INVALID: "DURATION_VALUE_INVALID",
  DURATION_MEASURE_OVERFULL: "DURATION_MEASURE_OVERFULL",
  DURATION_OVERLAP_CONFLICT: "DURATION_OVERLAP_CONFLICT",
  DURATION_TUPLET_CONFLICT: "DURATION_TUPLET_CONFLICT",
  DURATION_TIE_CONFLICT: "DURATION_TIE_CONFLICT",
  DURATION_BEAM_CONFLICT: "DURATION_BEAM_CONFLICT",
  TIME_MOVE_TARGET_EMPTY: "TIME_MOVE_TARGET_EMPTY",
  TIME_MOVE_POSITION_INVALID: "TIME_MOVE_POSITION_INVALID",
  TIME_MOVE_DESTINATION_MISSING: "TIME_MOVE_DESTINATION_MISSING",
  TIME_MOVE_OVERLAP_CONFLICT: "TIME_MOVE_OVERLAP_CONFLICT",
  TIME_MOVE_RELATION_CONFLICT: "TIME_MOVE_RELATION_CONFLICT",
  RHYTHMIC_EDIT_PARTIAL_APPLICATION_BLOCKED:
    "RHYTHMIC_EDIT_PARTIAL_APPLICATION_BLOCKED",
} as const;

export type RhythmicEditDiagnosticCode =
  (typeof RHYTHMIC_EDIT_DIAGNOSTIC_CODES)[keyof typeof RHYTHMIC_EDIT_DIAGNOSTIC_CODES];

export const FULL_SCORE_RHYTHMIC_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["headless", "currentPart", "fullScore"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

export type SetFullScoreNoteDurationPayloadV1 = {
  noteIds: NoteId[];
  duration: FullScoreInputDuration;
  chordPolicy: "selectedNotes" | "wholeChord";
};

export type SetFullScoreNoteDurationCommandV1 = EditCommandEnvelope<
  typeof SET_FULL_SCORE_NOTE_DURATION_V1,
  SetFullScoreNoteDurationPayloadV1
>;

export type FullScoreTimeMoveTargetV1 = {
  noteId: NoteId;
  measureId: MeasureId;
  position: Rational;
};

export type MoveFullScoreNotesInTimePayloadV1 = {
  moves: FullScoreTimeMoveTargetV1[];
  preserveRelativeOffsets: boolean;
};

export type MoveFullScoreNotesInTimeCommandV1 = EditCommandEnvelope<
  typeof MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
  MoveFullScoreNotesInTimePayloadV1
>;

function diag(
  commandId: string,
  code: RhythmicEditDiagnosticCode,
  message: string,
  entityIds?: string[]
): EditCommandDiagnostic {
  return {
    code,
    severity: "error",
    commandId: commandId as never,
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

function measureCapacityWhole(measureBeats: number): Rational {
  return normalizeRational({
    numerator: measureBeats,
    denominator: 4,
  });
}

function measureOrderOf(note: Note, measureBeats: number): number {
  return Math.max(0, Math.floor((note.time + 1e-9) / measureBeats));
}

function onsetWholeFromNote(note: Note, measureBeats: number): Rational {
  const order = measureOrderOf(note, measureBeats);
  const localBeat = note.time - order * measureBeats;
  // Exact halves use small-denominator rationals when possible.
  const scaled = Math.round(localBeat * 16);
  return normalizeRational({ numerator: scaled, denominator: 64 });
}

function fitsInMeasure(
  onset: Rational,
  duration: Rational,
  capacity: Rational
): boolean {
  try {
    const end = addRational(normalizeRational(onset), normalizeRational(duration));
    return compareRational(end, normalizeRational(capacity)) <= 0;
  } catch {
    return false;
  }
}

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

function patchNotesInTracks(
  tracks: Tracks,
  patchById: ReadonlyMap<string, Partial<Note>>
): Tracks {
  const mapFamily = (notes: Note[]) =>
    notes.map((note) => {
      const patch = patchById.get(note.id);
      return patch ? { ...note, ...patch } : note;
    });
  return {
    strings: mapFamily(tracks.strings),
    woodwinds: mapFamily(tracks.woodwinds),
    brass: mapFamily(tracks.brass),
    percussion: mapFamily(tracks.percussion),
  };
}

function collisionOk(
  state: CommandBusHistoryState,
  projected: Tracks,
  note: Note,
  time: number,
  durationBeats: number,
  excludeIds: ReadonlySet<string>,
  measureBeats: number,
  voiceDefinitions: readonly NotationVoiceDefinition[] | undefined
): boolean {
  const voiceId = state.voiceRouting?.assignments?.[note.id]?.voiceId;
  const staffId = state.noteRouting?.assignments?.[note.id]?.staffId;
  const staffClef = noteStaffClef(note);
  const trackFamily: TrackFamily = note.track ?? "strings";
  const poolNotes: Note[] = projected[trackFamily];
  let pool: Note[];
  if (voiceId && voiceDefinitions) {
    pool = notesCollidingInActiveVoice({
      notes: poolNotes,
      instrumentId: note.instrument,
      voiceId,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions,
      preferredHomeStaffId: staffId,
    }).filter((n: Note) => !excludeIds.has(n.id));
  } else {
    pool = poolNotes.filter(
      (n: Note) =>
        n.velocity > 0 &&
        !excludeIds.has(n.id) &&
        n.instrument === note.instrument &&
        noteStaffClef(n) === staffClef
    );
  }
  return canPlaceAtVoice(pool, time, durationBeats, staffClef, measureBeats);
}

function validateTiesAfterProjection(
  commandId: string,
  state: CommandBusHistoryState,
  projected: Tracks,
  changedIds: ReadonlySet<string>,
  measureBeats: number,
  conflictCode: RhythmicEditDiagnosticCode
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const notesById = new Map(allNotes(projected).map((n) => [n.id, n] as const));
  const voiceIdByNoteId = new Map<string, string>();
  for (const [id, a] of Object.entries(state.voiceRouting?.assignments ?? {})) {
    voiceIdByNoteId.set(id, String(a.voiceId));
  }
  const ctx = { notesById, voiceIdByNoteId };
  const ties = state.ties ?? emptyTieRelationState();
  for (const [tieId, tie] of Object.entries(ties.ties)) {
    const involves =
      changedIds.has(String(tie.fromNoteId)) ||
      changedIds.has(String(tie.toNoteId));
    if (!involves) continue;
    const from = notesById.get(String(tie.fromNoteId));
    const to = notesById.get(String(tie.toNoteId));
    if (!from || !to) {
      diagnostics.push(
        diag(commandId, conflictCode, `Tie "${tieId}" missing endpoint`, [
          tieId,
        ])
      );
      continue;
    }
    const issues = validateTieRelation(tie, ctx);
    if (issues.some((d) => d.code === "TIE_PITCH_MISMATCH")) {
      diagnostics.push(
        diag(commandId, conflictCode, `Tie "${tieId}" pitch conflict`, [tieId])
      );
    }
    const expected = from.time + from.duration;
    if (Math.abs(expected - to.time) > 0.001) {
      diagnostics.push(
        diag(
          commandId,
          conflictCode,
          `Tie "${tieId}" continuity broken after rhythmic edit`,
          [tieId]
        )
      );
    }
    void measureBeats;
  }
  return diagnostics;
}

function validateGlissandoOrder(
  commandId: string,
  state: CommandBusHistoryState,
  projected: Tracks,
  changedIds: ReadonlySet<string>,
  conflictCode: RhythmicEditDiagnosticCode
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const notesById = new Map(allNotes(projected).map((n) => [n.id, n] as const));
  const marks = state.performanceMarks ?? emptyPerformanceMarkState();
  for (const [markId, mark] of Object.entries(marks.glissandos)) {
    const involves =
      changedIds.has(String(mark.fromNoteId)) ||
      changedIds.has(String(mark.toNoteId));
    if (!involves) continue;
    const from = notesById.get(String(mark.fromNoteId));
    const to = notesById.get(String(mark.toNoteId));
    if (!from || !to) {
      diagnostics.push(
        diag(commandId, conflictCode, `Glissando "${markId}" missing endpoint`, [
          markId,
        ])
      );
      continue;
    }
    if (from.time > to.time + 0.001) {
      diagnostics.push(
        diag(
          commandId,
          conflictCode,
          `Glissando "${markId}" ordering invalid after move`,
          [markId]
        )
      );
    }
    if (from.pitch === to.pitch) {
      diagnostics.push(
        diag(
          commandId,
          conflictCode,
          `Glissando "${markId}" same-pitch after rhythmic edit`,
          [markId]
        )
      );
    }
  }
  return diagnostics;
}

function validateArpeggioOnset(
  commandId: string,
  state: CommandBusHistoryState,
  projected: Tracks,
  changedIds: ReadonlySet<string>,
  conflictCode: RhythmicEditDiagnosticCode
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const notesById = new Map(allNotes(projected).map((n) => [n.id, n] as const));
  const marks = state.performanceMarks ?? emptyPerformanceMarkState();
  for (const [markId, mark] of Object.entries(marks.arpeggios)) {
    const involves = mark.targetNoteIds.some((id) => changedIds.has(String(id)));
    if (!involves) continue;
    const times = new Set<number>();
    for (const id of mark.targetNoteIds) {
      const note = notesById.get(String(id));
      if (!note) {
        diagnostics.push(
          diag(commandId, conflictCode, `Arpeggio "${markId}" missing note`, [
            markId,
            String(id),
          ])
        );
        continue;
      }
      times.add(note.time);
    }
    if (times.size > 1) {
      diagnostics.push(
        diag(
          commandId,
          conflictCode,
          `Arpeggio "${markId}" members no longer share onset`,
          [markId]
        )
      );
    }
  }
  return diagnostics;
}

function validateTupletMembership(
  commandId: string,
  state: CommandBusHistoryState,
  changedIds: ReadonlySet<string>,
  conflictCode: RhythmicEditDiagnosticCode,
  requireAllOrNone: boolean
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const tuplets = state.tuplets ?? emptyTupletGroupState();
  for (const [tupletId, tuplet] of Object.entries(tuplets.tuplets)) {
    const members = tuplet.noteIds.map(String);
    const hit = members.filter((id) => changedIds.has(id));
    if (hit.length === 0) continue;
    if (requireAllOrNone && hit.length !== members.length) {
      diagnostics.push(
        diag(
          commandId,
          conflictCode,
          `Partial tuplet "${tupletId}" edit is unsafe`,
          [tupletId, ...hit]
        )
      );
    }
  }
  return diagnostics;
}

function validateBeamContiguity(
  commandId: string,
  state: CommandBusHistoryState,
  projected: Tracks,
  changedIds: ReadonlySet<string>,
  conflictCode: RhythmicEditDiagnosticCode
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const notesById = new Map(allNotes(projected).map((n) => [n.id, n] as const));
  const beams = state.beamOverrides ?? emptyBeamOverrideState();
  for (const [beamId, beam] of Object.entries(beams.overrides)) {
    if (beam.mode === "break") continue;
    const involves = beam.noteIds.some((id) => changedIds.has(String(id)));
    if (!involves) continue;
    const ordered = [...beam.noteIds]
      .map((id) => notesById.get(String(id)))
      .filter((n): n is Note => Boolean(n))
      .sort((a, b) => a.time - b.time);
    if (ordered.length < 2) continue;
    for (let i = 0; i < ordered.length - 1; i += 1) {
      const a = ordered[i]!;
      const b = ordered[i + 1]!;
      if (a.time + a.duration > b.time + 0.001) {
        diagnostics.push(
          diag(
            commandId,
            conflictCode,
            `Beam "${beamId}" members overlap after rhythmic edit`,
            [beamId]
          )
        );
        break;
      }
    }
  }

  const xbeams = state.crossStaffBeams ?? emptyCrossStaffBeamState();
  for (const [beamId, group] of Object.entries(xbeams.groups)) {
    const involves = group.noteIds.some((id) => changedIds.has(String(id)));
    if (!involves) continue;
    const ordered = [...group.noteIds]
      .map((id) => notesById.get(String(id)))
      .filter((n): n is Note => Boolean(n))
      .sort((a, b) => a.time - b.time);
    for (let i = 0; i < ordered.length - 1; i += 1) {
      const a = ordered[i]!;
      const b = ordered[i + 1]!;
      if (a.time + a.duration > b.time + 0.001) {
        diagnostics.push(
          diag(
            commandId,
            conflictCode,
            `Cross-staff beam "${beamId}" members overlap after rhythmic edit`,
            [beamId]
          )
        );
        break;
      }
    }
  }
  return diagnostics;
}

function validateBetweenTremolo(
  commandId: string,
  state: CommandBusHistoryState,
  projected: Tracks,
  changedIds: ReadonlySet<string>,
  conflictCode: RhythmicEditDiagnosticCode
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const notesById = new Map(allNotes(projected).map((n) => [n.id, n] as const));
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
    const involves = [...firstIds, ...secondIds].some((id) => changedIds.has(id));
    if (!involves) continue;
    const firstTimes = firstIds
      .map((id) => notesById.get(id)?.time)
      .filter((t): t is number => t != null);
    const secondTimes = secondIds
      .map((id) => notesById.get(id)?.time)
      .filter((t): t is number => t != null);
    if (firstTimes.length === 0 || secondTimes.length === 0) {
      diagnostics.push(
        diag(commandId, conflictCode, `Tremolo "${markId}" missing endpoint`, [
          markId,
        ])
      );
      continue;
    }
    if (Math.max(...firstTimes) >= Math.min(...secondTimes) - 0.001) {
      diagnostics.push(
        diag(
          commandId,
          conflictCode,
          `Between-event tremolo "${markId}" ordering invalid`,
          [markId]
        )
      );
      continue;
    }
    const firstDurations = firstIds
      .map((id) => notesById.get(id)?.duration)
      .filter((d): d is number => d != null);
    const secondDurations = secondIds
      .map((id) => notesById.get(id)?.duration)
      .filter((d): d is number => d != null);
    const firstDur = firstDurations[0];
    const secondDur = secondDurations[0];
    if (
      firstDur == null ||
      secondDur == null ||
      firstDurations.some((d) => Math.abs(d - firstDur) > 0.001) ||
      secondDurations.some((d) => Math.abs(d - secondDur) > 0.001) ||
      Math.abs(firstDur - secondDur) > 0.001
    ) {
      diagnostics.push(
        diag(
          commandId,
          conflictCode,
          `Between-event tremolo "${markId}" duration compatibility broken`,
          [markId]
        )
      );
      continue;
    }
    const firstEnd = Math.max(
      ...firstIds.map((id) => {
        const n = notesById.get(id)!;
        return n.time + n.duration;
      })
    );
    if (firstEnd > Math.min(...secondTimes) + 0.001) {
      diagnostics.push(
        diag(
          commandId,
          conflictCode,
          `Between-event tremolo "${markId}" first event overlaps second`,
          [markId]
        )
      );
    }
  }
  return diagnostics;
}

function validateSlursExist(
  commandId: string,
  state: CommandBusHistoryState,
  projected: Tracks,
  changedIds: ReadonlySet<string>,
  conflictCode: RhythmicEditDiagnosticCode
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const notesById = new Map(allNotes(projected).map((n) => [n.id, n] as const));
  const slurs = state.slurs ?? emptySlurRelationState();
  for (const [slurId, slur] of Object.entries(slurs.slurs)) {
    const involves =
      changedIds.has(String(slur.startNoteId)) ||
      changedIds.has(String(slur.endNoteId));
    if (!involves) continue;
    if (
      !notesById.has(String(slur.startNoteId)) ||
      !notesById.has(String(slur.endNoteId))
    ) {
      diagnostics.push(
        diag(commandId, conflictCode, `Slur "${slurId}" missing endpoint`, [
          slurId,
        ])
      );
    }
  }
  return diagnostics;
}

function collectChangeSetIds(
  state: CommandBusHistoryState,
  notes: readonly Note[],
  context: Readonly<EditCommandContext>
): {
  noteIds: NoteId[];
  instrumentIds: InstrumentId[];
  staffIds: StaffId[];
  measureIds: MeasureId[];
} {
  const measureBeats = context.measureBeats ?? 4;
  const noteIds: NoteId[] = [];
  const instrumentIds: InstrumentId[] = [];
  const staffIds: StaffId[] = [];
  const measureIds: MeasureId[] = [];
  for (const note of notes) {
    noteIds.push(asNoteId(note.id));
    instrumentIds.push(asInstrumentId(String(note.instrument)));
    const staff = state.noteRouting?.assignments?.[note.id]?.staffId;
    if (staff) staffIds.push(asStaffId(String(staff)));
    const order = measureOrderOf(note, measureBeats);
    const measure = context.measures?.find((m) => m.order === order);
    if (measure) measureIds.push(measure.id);
  }
  return { noteIds, instrumentIds, staffIds, measureIds };
}

export const setFullScoreNoteDurationV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetFullScoreNoteDurationCommandV1
> = {
  type: SET_FULL_SCORE_NOTE_DURATION_V1,
  version: FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_RHYTHMIC_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    return validateDuration(state, command, context);
  },

  execute(state, command, context) {
    const check = validateDuration(state, command, context);
    if (check.length > 0) {
      return rejectedEditResult(state, [
        ...check,
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.RHYTHMIC_EDIT_PARTIAL_APPLICATION_BLOCKED,
          "Duration edit rejected before application"
        ),
      ]);
    }

    const measureBeats = context.measureBeats ?? 4;
    const duration = normalizeFullScoreInputDuration(command.payload.duration)!;
    const written = fullScoreDurationToNotation(duration)!;
    const durationBeats = fullScoreDurationToBeats(duration, measureBeats)!;
    const dotted = duration.dots >= 1;
    const targetIds = resolveDurationTargets(state, command.payload);

    const patches = new Map<string, Partial<Note>>();
    const notes: Note[] = [];
    for (const id of targetIds) {
      const note = findNote(state.tracks, id)!;
      notes.push(note);
      patches.set(id, {
        duration: durationBeats,
        writtenDuration: written,
        dotted,
      });
    }

    const projected = patchNotesInTracks(state.tracks, patches);
    const next: CommandBusHistoryState = {
      ...state,
      tracks: projected,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting,
    };
    const ids = collectChangeSetIds(state, notes, context);
    return appliedEditResult(
      next,
      createEditChangeSet({
        ...ids,
        structuralChange: false,
      })
    );
  },
};

function resolveDurationTargets(
  state: CommandBusHistoryState,
  payload: SetFullScoreNoteDurationPayloadV1
): string[] {
  const raw = sortedUniqueIds((payload.noteIds ?? []).map(String));
  if (payload.chordPolicy !== "wholeChord") return raw;
  const expanded = new Set<string>(raw);
  for (const id of raw) {
    const note = findNote(state.tracks, id);
    if (!note) continue;
    for (const peer of findChordPeers(
      state.tracks,
      state.noteRouting,
      state.voiceRouting,
      note
    )) {
      expanded.add(peer);
    }
  }
  return sortedUniqueIds([...expanded]);
}

function validateDuration(
  state: CommandBusHistoryState,
  command: Readonly<SetFullScoreNoteDurationCommandV1>,
  context: Readonly<EditCommandContext>
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const raw = command.payload.noteIds ?? [];
  if (raw.length === 0) {
    return [
      diag(
        command.id,
        RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_TARGET_EMPTY,
        "Duration target has no note IDs"
      ),
    ];
  }

  const duration = normalizeFullScoreInputDuration(command.payload.duration);
  const written = duration ? fullScoreDurationToNotation(duration) : null;
  const measureBeats = context.measureBeats ?? 4;
  const durationBeats = duration
    ? fullScoreDurationToBeats(duration, measureBeats)
    : null;
  const durationWhole = duration
    ? fullScoreDurationToWholeNoteOffset(duration)
    : null;
  if (!duration || !written || durationBeats == null || !durationWhole) {
    return [
      diag(
        command.id,
        RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_VALUE_INVALID,
        "Duration value is invalid"
      ),
    ];
  }

  if (sortedUniqueIds(raw.map(String)).length !== raw.length) {
    diagnostics.push(
      diag(
        command.id,
        RHYTHMIC_EDIT_DIAGNOSTIC_CODES.RHYTHMIC_EDIT_PARTIAL_APPLICATION_BLOCKED,
        "Duplicate note IDs in duration payload",
        raw.map(String)
      )
    );
  }

  const targetIds = resolveDurationTargets(state, command.payload);
  const capacity = measureCapacityWhole(measureBeats);
  const exclude = new Set(targetIds);

  for (const id of targetIds) {
    const note = findNote(state.tracks, id);
    if (!note) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_TARGET_EMPTY,
          `Note "${id}" not found`,
          [id]
        )
      );
      continue;
    }
    const onset = onsetWholeFromNote(note, measureBeats);
    if (!fitsInMeasure(onset, durationWhole, capacity)) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_MEASURE_OVERFULL,
          `Duration overfills measure for note "${id}"`,
          [id]
        )
      );
    }
    if (
      !collisionOk(
        state,
        state.tracks,
        note,
        note.time,
        durationBeats,
        exclude,
        measureBeats,
        context.voiceDefinitions
      )
    ) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_OVERLAP_CONFLICT,
          `Duration overlaps another event for note "${id}"`,
          [id]
        )
      );
    }
  }

  const changed = new Set(targetIds);
  diagnostics.push(
    ...validateTupletMembership(
      command.id,
      state,
      changed,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_TUPLET_CONFLICT,
      true
    )
  );

  if (diagnostics.some((d) => d.severity === "error")) return diagnostics;

  const patches = new Map<string, Partial<Note>>();
  for (const id of targetIds) {
    patches.set(id, {
      duration: durationBeats,
      writtenDuration: written,
      dotted: duration.dots >= 1,
    });
  }
  const projected = patchNotesInTracks(state.tracks, patches);
  diagnostics.push(
    ...validateTiesAfterProjection(
      command.id,
      state,
      projected,
      changed,
      measureBeats,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_TIE_CONFLICT
    ),
    ...validateBeamContiguity(
      command.id,
      state,
      projected,
      changed,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_BEAM_CONFLICT
    ),
    ...validateBetweenTremolo(
      command.id,
      state,
      projected,
      changed,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_BEAM_CONFLICT
    )
  );

  return diagnostics;
}

export const moveFullScoreNotesInTimeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  MoveFullScoreNotesInTimeCommandV1
> = {
  type: MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
  version: FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_RHYTHMIC_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    return validateTimeMove(state, command, context);
  },

  execute(state, command, context) {
    const check = validateTimeMove(state, command, context);
    if (check.length > 0) {
      return rejectedEditResult(state, [
        ...check,
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.RHYTHMIC_EDIT_PARTIAL_APPLICATION_BLOCKED,
          "Time move rejected before application"
        ),
      ]);
    }

    const measureBeats = context.measureBeats ?? 4;
    const patches = new Map<string, Partial<Note>>();
    const movedNotes: Note[] = [];
    const measureIds: MeasureId[] = [];

    for (const move of command.payload.moves) {
      const note = findNote(state.tracks, String(move.noteId))!;
      const measure = context.measures!.find(
        (m) => String(m.id) === String(move.measureId)
      )!;
      const absolute = fullScoreAbsoluteBeat({
        position: move.position,
        measureOrder: measure.order,
        measureBeats,
      })!;
      patches.set(String(move.noteId), { time: absolute });
      movedNotes.push(note);
      measureIds.push(asMeasureId(String(move.measureId)));
      // Include origin measure if different.
      const originOrder = measureOrderOf(note, measureBeats);
      const origin = context.measures?.find((m) => m.order === originOrder);
      if (origin) measureIds.push(origin.id);
    }

    const projected = patchNotesInTracks(state.tracks, patches);
    const next: CommandBusHistoryState = {
      ...state,
      tracks: projected,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting,
    };
    const ids = collectChangeSetIds(state, movedNotes, context);
    return appliedEditResult(
      next,
      createEditChangeSet({
        ...ids,
        measureIds: [...ids.measureIds, ...measureIds],
        structuralChange: false,
      })
    );
  },
};

function validateTimeMove(
  state: CommandBusHistoryState,
  command: Readonly<MoveFullScoreNotesInTimeCommandV1>,
  context: Readonly<EditCommandContext>
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const moves = command.payload.moves ?? [];
  if (moves.length === 0) {
    return [
      diag(
        command.id,
        RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_TARGET_EMPTY,
        "Time-move target has no moves"
      ),
    ];
  }

  const noteIds = moves.map((m) => String(m.noteId));
  if (sortedUniqueIds(noteIds).length !== noteIds.length) {
    diagnostics.push(
      diag(
        command.id,
        RHYTHMIC_EDIT_DIAGNOSTIC_CODES.RHYTHMIC_EDIT_PARTIAL_APPLICATION_BLOCKED,
        "Duplicate note IDs in time-move payload",
        noteIds
      )
    );
  }

  const measureBeats = context.measureBeats ?? 4;
  const capacity = measureCapacityWhole(measureBeats);
  const exclude = new Set(noteIds);
  const resolved: Array<{
    note: Note;
    absolute: number;
    measureId: MeasureId;
    position: Rational;
  }> = [];

  for (const move of moves) {
    const note = findNote(state.tracks, String(move.noteId));
    if (!note) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_TARGET_EMPTY,
          `Note "${move.noteId}" not found`,
          [String(move.noteId)]
        )
      );
      continue;
    }

    const measure = context.measures?.find(
      (m) => String(m.id) === String(move.measureId)
    );
    if (!measure) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_DESTINATION_MISSING,
          `Destination measure "${move.measureId}" missing`,
          [String(move.measureId)]
        )
      );
      continue;
    }

    let position: Rational;
    try {
      position = normalizeRational(move.position);
    } catch {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_POSITION_INVALID,
          `Invalid Rational position for note "${move.noteId}"`,
          [String(move.noteId)]
        )
      );
      continue;
    }

    const beatInMeasure = fullScorePositionToBeatInMeasure(position);
    if (beatInMeasure == null || beatInMeasure < 0) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_POSITION_INVALID,
          `Position out of range for note "${move.noteId}"`,
          [String(move.noteId)]
        )
      );
      continue;
    }

    const durationWhole = normalizeRational({
      numerator: Math.round(note.duration * 16),
      denominator: 64,
    });
    if (!fitsInMeasure(position, durationWhole, capacity)) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_OVERLAP_CONFLICT,
          `Move overfills destination measure for note "${move.noteId}"`,
          [String(move.noteId), String(move.measureId)]
        )
      );
      // Also report as destination capacity — use OVERLAP for overfull dest per tests naming destination overfull.
    }

    // Exact end-at-capacity check using beats for Note projection fidelity
    if (beatInMeasure + note.duration > measureBeats + 0.001) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_OVERLAP_CONFLICT,
          `Destination measure overfull for note "${move.noteId}"`,
          [String(move.noteId)]
        )
      );
    }

    const absolute = fullScoreAbsoluteBeat({
      position,
      measureOrder: measure.order,
      measureBeats,
    });
    if (absolute == null) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_POSITION_INVALID,
          `Could not resolve absolute beat for note "${move.noteId}"`,
          [String(move.noteId)]
        )
      );
      continue;
    }

    if (
      !collisionOk(
        state,
        state.tracks,
        note,
        absolute,
        note.duration,
        exclude,
        measureBeats,
        context.voiceDefinitions
      )
    ) {
      diagnostics.push(
        diag(
          command.id,
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_OVERLAP_CONFLICT,
          `Move overlaps another event for note "${move.noteId}"`,
          [String(move.noteId)]
        )
      );
    }

    resolved.push({
      note,
      absolute,
      measureId: move.measureId,
      position,
    });
  }

  if (
    command.payload.preserveRelativeOffsets &&
    resolved.length >= 2 &&
    diagnostics.length === 0
  ) {
    // Pair by note id — relative deltas between every pair must match.
    for (let i = 0; i < resolved.length; i += 1) {
      for (let j = i + 1; j < resolved.length; j += 1) {
        const a = resolved[i]!;
        const b = resolved[j]!;
        const origDelta = b.note.time - a.note.time;
        const destDelta = b.absolute - a.absolute;
        if (Math.abs(origDelta - destDelta) > 0.001) {
          diagnostics.push(
            diag(
              command.id,
              RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT,
              "preserveRelativeOffsets violated by explicit destinations",
              [a.note.id, b.note.id]
            )
          );
        }
      }
    }
  }

  const changed = new Set(noteIds);
  diagnostics.push(
    ...validateTupletMembership(
      command.id,
      state,
      changed,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT,
      true
    )
  );

  if (diagnostics.some((d) => d.severity === "error")) return diagnostics;

  const patches = new Map<string, Partial<Note>>();
  for (const entry of resolved) {
    patches.set(entry.note.id, { time: entry.absolute });
  }
  const projected = patchNotesInTracks(state.tracks, patches);
  diagnostics.push(
    ...validateTiesAfterProjection(
      command.id,
      state,
      projected,
      changed,
      measureBeats,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT
    ),
    ...validateGlissandoOrder(
      command.id,
      state,
      projected,
      changed,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT
    ),
    ...validateArpeggioOnset(
      command.id,
      state,
      projected,
      changed,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT
    ),
    ...validateBeamContiguity(
      command.id,
      state,
      projected,
      changed,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT
    ),
    ...validateBetweenTremolo(
      command.id,
      state,
      projected,
      changed,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT
    ),
    ...validateSlursExist(
      command.id,
      state,
      projected,
      changed,
      RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT
    )
  );

  return diagnostics;
}

export function registerFullScoreRhythmicHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const duration = registerEditCommandHandler(
    registry,
    setFullScoreNoteDurationV1Handler
  );
  if (!duration.ok) return duration;
  return registerEditCommandHandler(registry, moveFullScoreNotesInTimeV1Handler);
}
