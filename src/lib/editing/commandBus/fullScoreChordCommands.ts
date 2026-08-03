/**
 * Phase 3C.3 — INSERT_FULL_SCORE_CHORD_V1 pure command handler.
 *
 * Atomic multi-note insert at one onset/duration. Caller supplies all note IDs.
 * No React, store, DOM, engraving engine, or cache. No cross-staff beams /
 * arpeggio / articulation inference. Full Score surface remains policy-blocked.
 */

import {
  fullScoreAbsoluteBeat,
  fullScoreDurationToBeats,
  fullScoreDurationToNotation,
  fullScorePitchToString,
  fullScorePositionToBeatInMeasure,
} from "@/lib/fullScoreInput/durationPitch";
import { fullScoreDurationFitsWithinCapacity } from "@/lib/fullScoreInput/inputGrid";
import type {
  FullScoreInputDuration,
  FullScorePitchInput,
} from "@/lib/fullScoreInput/types";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  createVoiceAwarePartNote,
  notesCollidingInActiveVoice,
} from "@/lib/notation/voices/partVoiceAwareInput";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { canPlaceAtVoice } from "@/lib/notationUtils";
import type { Note, TrackFamily, Tracks } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { VoiceRoutingState } from "@/lib/notation/voices/types";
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
import type { Rational } from "@/types/scorePosition";
import { createEditChangeSet } from "./changeSet";
import type { EditCommandHandler, EditCommandHandlerCapabilities } from "./handler";
import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "./historyState";
import {
  appliedEditResult,
  rejectedEditResult,
} from "./result";
import type {
  EditCommandDiagnostic,
  EditCommandEnvelope,
  EditCommandScoreDocumentSlice,
} from "./types";

export const INSERT_FULL_SCORE_CHORD_V1 = "INSERT_FULL_SCORE_CHORD_V1" as const;
export const FULL_SCORE_CHORD_COMMAND_VERSION = 1 as const;

/**
 * Same surface policy as insert-note — Full Score allowed only via Phase 3C.6
 * exact allowlist in validateCommandSurfacePolicy.
 */
export const FULL_SCORE_CHORD_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["headless", "currentPart", "fullScore"],
    requiresActiveInstrument: true,
    headlessSafe: true,
  };

export const INSERT_CHORD_DIAGNOSTIC_CODES = {
  INSERT_CHORD_TOO_FEW_NOTES: "INSERT_CHORD_TOO_FEW_NOTES",
  INSERT_CHORD_NOTE_ID_DUPLICATE: "INSERT_CHORD_NOTE_ID_DUPLICATE",
  INSERT_CHORD_PITCH_DUPLICATE: "INSERT_CHORD_PITCH_DUPLICATE",
  INSERT_CHORD_STAFF_INVALID: "INSERT_CHORD_STAFF_INVALID",
  INSERT_CHORD_VOICE_INVALID: "INSERT_CHORD_VOICE_INVALID",
  INSERT_CHORD_ROUTING_FAILED: "INSERT_CHORD_ROUTING_FAILED",
  INSERT_CHORD_MEASURE_OVERFULL: "INSERT_CHORD_MEASURE_OVERFULL",
  INSERT_CHORD_OVERLAP_CONFLICT: "INSERT_CHORD_OVERLAP_CONFLICT",
  INSERT_CHORD_PARTIAL_APPLICATION_BLOCKED:
    "INSERT_CHORD_PARTIAL_APPLICATION_BLOCKED",
} as const;

export type InsertChordDiagnosticCode =
  (typeof INSERT_CHORD_DIAGNOSTIC_CODES)[keyof typeof INSERT_CHORD_DIAGNOSTIC_CODES];

export type InsertFullScoreChordNoteV1 = {
  noteId: NoteId;
  pitch: FullScorePitchInput;
  staffId?: StaffId;
  voiceId?: VoiceId;
};

export type InsertFullScoreChordPayloadV1 = {
  instrumentId: InstrumentId;
  defaultStaffId: StaffId;
  defaultVoiceId: VoiceId;
  measureId: MeasureId;
  position: Rational;
  duration: FullScoreInputDuration;
  notes: InsertFullScoreChordNoteV1[];
};

export type InsertFullScoreChordCommandV1 = EditCommandEnvelope<
  typeof INSERT_FULL_SCORE_CHORD_V1,
  InsertFullScoreChordPayloadV1
>;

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

function diag(
  commandId: InsertFullScoreChordCommandV1["id"],
  code: InsertChordDiagnosticCode | string,
  message: string,
  entityIds?: string[]
): EditCommandDiagnostic {
  return {
    code,
    severity: "error",
    commandId,
    message,
    entityIds,
  };
}

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function resolveInstrument(
  document: EditCommandScoreDocumentSlice,
  instrumentId: string
) {
  return document.instruments.find(
    (entry) =>
      entry.legacyTrackId === instrumentId ||
      entry.templateKey === instrumentId ||
      String(entry.id) === instrumentId
  );
}

function staffBelongsToInstrument(
  document: EditCommandScoreDocumentSlice,
  legacyOrId: string,
  staffId: StaffId
): boolean {
  const staff = document.staves.find((slot) => slot.id === staffId);
  if (!staff) return false;
  const instrument = resolveInstrument(document, legacyOrId);
  if (!instrument) return false;
  if (staff.instrumentId === instrument.id) return true;
  return document.staffTrackMappings.some(
    (mapping) =>
      mapping.staffId === staffId &&
      (mapping.legacyInstrumentId === legacyOrId ||
        String(mapping.instrumentId) === String(instrument.id))
  );
}

function resolveLegacyInstrumentKey(
  document: EditCommandScoreDocumentSlice,
  instrumentId: string
): string {
  const instrument = resolveInstrument(document, instrumentId);
  if (!instrument) return instrumentId;
  return instrument.legacyTrackId || instrument.templateKey || instrumentId;
}

function resolveTrackFamily(
  document: EditCommandScoreDocumentSlice,
  staffId: StaffId
): TrackFamily {
  const mapping = document.staffTrackMappings.find((m) => m.staffId === staffId);
  const trackId = mapping?.trackId ? String(mapping.trackId) : "";
  if (
    trackId === "strings" ||
    trackId === "woodwinds" ||
    trackId === "brass" ||
    trackId === "percussion"
  ) {
    return trackId;
  }
  return "strings";
}

function allNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function noteIdExists(tracks: Tracks, noteId: string): boolean {
  return allNotes(tracks).some((note) => note.id === noteId);
}

function resolveVoice(
  voiceDefinitions: readonly NotationVoiceDefinition[],
  voiceId: VoiceId,
  instrumentDocId: InstrumentId,
  staffId: StaffId
): NotationVoiceDefinition | null {
  const voice = voiceDefinitions.find(
    (entry) => entry.enabled && String(entry.id) === String(voiceId)
  );
  if (!voice) return null;
  if (String(voice.instrumentId) !== String(instrumentDocId)) return null;
  if (String(voice.homeStaffId) !== String(staffId)) return null;
  return voice;
}

function cloneNoteRouting(routing: NoteRoutingState): NoteRoutingState {
  const assignments: NoteRoutingState["assignments"] = {};
  for (const [noteId, assignment] of Object.entries(routing.assignments)) {
    assignments[noteId] = { ...assignment };
  }
  return {
    assignments,
    contentFingerprint: routing.contentFingerprint,
    staleHeuristicNoteIds: [...routing.staleHeuristicNoteIds],
  };
}

function cloneVoiceRouting(routing: VoiceRoutingState): VoiceRoutingState {
  const assignments: VoiceRoutingState["assignments"] = {};
  for (const [noteId, assignment] of Object.entries(routing.assignments)) {
    assignments[noteId] = { ...assignment };
  }
  return { assignments };
}

function cloneTracksShallow(tracks: Tracks): Tracks {
  return {
    strings: [...tracks.strings],
    woodwinds: [...tracks.woodwinds],
    brass: [...tracks.brass],
    percussion: [...tracks.percussion],
  };
}

type ResolvedChordMember = {
  noteId: NoteId;
  pitch: string;
  staffId: StaffId;
  voiceId: VoiceId;
};

type ChordPlacementOk = {
  ok: true;
  time: number;
  durationBeats: number;
  writtenDuration: NonNullable<ReturnType<typeof fullScoreDurationToNotation>>;
  dotted: boolean;
  measureBeats: number;
  members: ResolvedChordMember[];
};

type ChordPlacementErr = { ok: false; diagnostics: EditCommandDiagnostic[] };

function validateChordSharedPlacement(
  command: Readonly<InsertFullScoreChordCommandV1>,
  context: {
    measures?: readonly { id: MeasureId; order: number }[];
    measureBeats?: number;
  }
):
  | {
      ok: true;
      time: number;
      durationBeats: number;
      writtenDuration: NonNullable<
        ReturnType<typeof fullScoreDurationToNotation>
      >;
      dotted: boolean;
      measureBeats: number;
    }
  | ChordPlacementErr {
  const { payload } = command;
  const diagnostics: EditCommandDiagnostic[] = [];
  const measureBeats = context.measureBeats ?? 4;

  const writtenDuration = fullScoreDurationToNotation(payload.duration);
  const durationBeats = fullScoreDurationToBeats(payload.duration, measureBeats);
  if (!writtenDuration || durationBeats === null || durationBeats <= 0) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED,
        "Duration is invalid"
      )
    );
  }

  const measure = context.measures?.find(
    (m) => String(m.id) === String(payload.measureId)
  );
  if (!measure) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED,
        `Measure "${payload.measureId}" not found in edit context`,
        [String(payload.measureId)]
      )
    );
  }

  const beatInMeasure = fullScorePositionToBeatInMeasure(payload.position);
  if (
    beatInMeasure === null ||
    !Number.isFinite(beatInMeasure) ||
    beatInMeasure < 0 ||
    beatInMeasure >= measureBeats
  ) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED,
        "Onset position is invalid or outside the measure",
        [String(payload.measureId)]
      )
    );
  }

  if (
    diagnostics.length > 0 ||
    !measure ||
    writtenDuration == null ||
    durationBeats == null ||
    beatInMeasure == null
  ) {
    return { ok: false, diagnostics };
  }

  const time = fullScoreAbsoluteBeat({
    position: payload.position,
    measureOrder: measure.order,
    measureBeats,
  });
  if (time === null) {
    return {
      ok: false,
      diagnostics: [
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED,
          "Could not resolve absolute onset",
          [String(payload.measureId)]
        ),
      ],
    };
  }

  if (
    !fullScoreDurationFitsWithinCapacity({
      position: payload.position,
      duration: payload.duration,
      capacity: { numerator: measureBeats, denominator: 4 },
    })
  ) {
    return {
      ok: false,
      diagnostics: [
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_MEASURE_OVERFULL,
          "Chord duration extends beyond the measure",
          [String(payload.measureId)]
        ),
      ],
    };
  }

  const dots = payload.duration.dots ?? 0;
  return {
    ok: true,
    time,
    durationBeats,
    writtenDuration,
    dotted: dots >= 1,
    measureBeats,
  };
}

function validateChordTopology(
  command: Readonly<InsertFullScoreChordCommandV1>,
  state: Readonly<CommandBusHistoryState>,
  context: {
    scoreDocument?: EditCommandScoreDocumentSlice;
    voiceDefinitions?: readonly NotationVoiceDefinition[];
    measures?: readonly { id: MeasureId; order: number }[];
    measureBeats?: number;
  }
): ChordPlacementOk | ChordPlacementErr {
  const payload = command.payload;
  const diagnostics: EditCommandDiagnostic[] = [];

  if (!payload || typeof payload !== "object") {
    return {
      ok: false,
      diagnostics: [
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED,
          "Missing command payload"
        ),
      ],
    };
  }

  if (!Array.isArray(payload.notes) || payload.notes.length < 2) {
    return {
      ok: false,
      diagnostics: [
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_TOO_FEW_NOTES,
          "Chord requires at least two notes"
        ),
      ],
    };
  }

  if (!context.scoreDocument) {
    return {
      ok: false,
      diagnostics: [
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED,
          "scoreDocument is required on edit context"
        ),
      ],
    };
  }

  if (!context.voiceDefinitions || context.voiceDefinitions.length === 0) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_VOICE_INVALID,
        "voiceDefinitions are required on edit context"
      )
    );
  }

  const instrument = isValidId(payload.instrumentId)
    ? resolveInstrument(context.scoreDocument, String(payload.instrumentId))
    : undefined;
  if (!instrument) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED,
        `Instrument "${payload.instrumentId}" not found`,
        [String(payload.instrumentId ?? "")]
      )
    );
  }

  if (
    !isValidId(payload.defaultStaffId) ||
    !instrument ||
    !staffBelongsToInstrument(
      context.scoreDocument,
      String(payload.instrumentId),
      asStaffId(String(payload.defaultStaffId))
    )
  ) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_STAFF_INVALID,
        `Default staff "${payload.defaultStaffId}" is invalid`,
        [String(payload.defaultStaffId ?? "")]
      )
    );
  }

  if (
    instrument &&
    isValidId(payload.defaultVoiceId) &&
    isValidId(payload.defaultStaffId) &&
    context.voiceDefinitions &&
    context.voiceDefinitions.length > 0
  ) {
    const defaultVoice = resolveVoice(
      context.voiceDefinitions,
      asVoiceId(String(payload.defaultVoiceId)),
      instrument.id,
      asStaffId(String(payload.defaultStaffId))
    );
    if (!defaultVoice) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_VOICE_INVALID,
          `Default voice "${payload.defaultVoiceId}" is invalid for default staff`,
          [String(payload.defaultVoiceId)]
        )
      );
    }
  } else if (!isValidId(payload.defaultVoiceId)) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_VOICE_INVALID,
        "defaultVoiceId is required"
      )
    );
  }

  const placement = validateChordSharedPlacement(command, context);
  if (!placement.ok) {
    diagnostics.push(...placement.diagnostics);
  }

  const seenIds = new Set<string>();
  const seenPitches = new Set<string>();
  const members: ResolvedChordMember[] = [];

  for (const member of payload.notes) {
    if (!member || !isValidId(member.noteId)) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED,
          "Each chord member requires a noteId"
        )
      );
      continue;
    }

    const noteIdStr = String(member.noteId);
    if (seenIds.has(noteIdStr) || noteIdExists(state.tracks, noteIdStr)) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_NOTE_ID_DUPLICATE,
          `Duplicate note id "${noteIdStr}"`,
          [noteIdStr]
        )
      );
    }
    seenIds.add(noteIdStr);

    const pitch = fullScorePitchToString(member.pitch);
    if (!pitch) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED,
          `Invalid pitch for note "${noteIdStr}"`,
          [noteIdStr]
        )
      );
      continue;
    }
    if (seenPitches.has(pitch)) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_PITCH_DUPLICATE,
          `Duplicate pitch spelling "${pitch}" in chord`,
          [noteIdStr]
        )
      );
    }
    seenPitches.add(pitch);

    const staffId = asStaffId(
      String(member.staffId ?? payload.defaultStaffId)
    );
    if (
      !instrument ||
      !staffBelongsToInstrument(
        context.scoreDocument,
        String(payload.instrumentId),
        staffId
      )
    ) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_STAFF_INVALID,
          `Staff "${staffId}" is not valid for instrument`,
          [String(staffId), noteIdStr]
        )
      );
      continue;
    }

    const voiceId = asVoiceId(
      String(member.voiceId ?? payload.defaultVoiceId)
    );
    if (
      instrument &&
      context.voiceDefinitions &&
      context.voiceDefinitions.length > 0
    ) {
      const voice = resolveVoice(
        context.voiceDefinitions,
        voiceId,
        instrument.id,
        staffId
      );
      if (!voice) {
        diagnostics.push(
          diag(
            command.id,
            INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_VOICE_INVALID,
            `Voice "${voiceId}" is not valid for staff "${staffId}"`,
            [String(voiceId), noteIdStr]
          )
        );
        continue;
      }
    }

    members.push({
      noteId: asNoteId(noteIdStr),
      pitch,
      staffId,
      voiceId,
    });
  }

  if (diagnostics.length > 0 || !placement.ok) {
    return { ok: false, diagnostics };
  }

  return {
    ok: true,
    time: placement.time,
    durationBeats: placement.durationBeats,
    writtenDuration: placement.writtenDuration,
    dotted: placement.dotted,
    measureBeats: placement.measureBeats,
    members,
  };
}

function staffClefFor(
  document: EditCommandScoreDocumentSlice,
  layout: ReturnType<typeof resolveLegacyPartStaffLayout>,
  staffId: StaffId
) {
  const staffIndex =
    document.staves.find((s) => s.id === staffId)?.staffIndex ?? 0;
  return (
    layout.staves.find((s) => s.staffIndex === staffIndex)?.clef ??
    layout.staves[0]?.clef ??
    "treble"
  );
}

export const insertFullScoreChordV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  InsertFullScoreChordCommandV1
> = {
  type: INSERT_FULL_SCORE_CHORD_V1,
  version: FULL_SCORE_CHORD_COMMAND_VERSION,
  capabilities: FULL_SCORE_CHORD_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = validateChordTopology(command, state, context);
    return result.ok ? [] : result.diagnostics;
  },

  execute(state, command, context) {
    const resolved = validateChordTopology(command, state, context);
    if (!resolved.ok) {
      return rejectedEditResult(state, resolved.diagnostics);
    }

    const scoreDocument = context.scoreDocument!;
    const voiceDefinitions = context.voiceDefinitions!;
    const payload = command.payload;
    const legacyKey = resolveLegacyInstrumentKey(
      scoreDocument,
      String(payload.instrumentId)
    );
    const track = resolveTrackFamily(
      scoreDocument,
      asStaffId(String(payload.defaultStaffId))
    );
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: legacyKey,
      orchestralDocument: scoreDocument as never,
    });

    const voiceRoutingBase = state.voiceRouting ?? emptyVoiceRoutingState();

    // Overlap against existing voice pools only (chord members share onset).
    const checkedVoices = new Set<string>();
    for (const member of resolved.members) {
      const voiceKey = String(member.voiceId);
      if (checkedVoices.has(voiceKey)) continue;
      checkedVoices.add(voiceKey);

      const collisionPool = notesCollidingInActiveVoice({
        notes: state.tracks[track],
        instrumentId: legacyKey,
        voiceId: member.voiceId,
        voiceRouting: voiceRoutingBase,
        voiceDefinitions,
        preferredHomeStaffId: member.staffId,
      });
      const clef = staffClefFor(scoreDocument, layout, member.staffId);
      if (
        !canPlaceAtVoice(
          collisionPool,
          resolved.time,
          resolved.durationBeats,
          clef,
          resolved.measureBeats
        )
      ) {
        return rejectedEditResult(state, [
          diag(
            command.id,
            INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_OVERLAP_CONFLICT,
            "Chord overlaps an existing event in a target voice",
            [String(member.noteId)]
          ),
        ]);
      }
    }

    let noteRouting = cloneNoteRouting(state.noteRouting);
    let voiceRouting = cloneVoiceRouting(voiceRoutingBase);
    const createdNotes: Note[] = [];

    for (const member of resolved.members) {
      const created = createVoiceAwarePartNote({
        pitch: member.pitch,
        duration: resolved.durationBeats,
        time: resolved.time,
        instrumentId: legacyKey,
        track,
        velocity: 80,
        writtenDuration: resolved.writtenDuration,
        dotted: resolved.dotted,
        noteId: String(member.noteId),
        targetStaffId: member.staffId,
        targetVoiceId: member.voiceId,
        voiceOrdinal: 1,
        layout,
        document: scoreDocument,
        noteRouting,
        voiceRouting,
        voiceDefinitions,
      });

      if (!created.ok) {
        return rejectedEditResult(state, [
          diag(
            command.id,
            INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_PARTIAL_APPLICATION_BLOCKED,
            created.message,
            [String(member.noteId)]
          ),
        ]);
      }

      const assignedStaff =
        created.noteRouting.assignments[created.note.id]?.staffId;
      if (
        !assignedStaff ||
        String(assignedStaff) !== String(member.staffId) ||
        created.resolvedStaff.source === "pitchSplit"
      ) {
        return rejectedEditResult(state, [
          diag(
            command.id,
            INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_PARTIAL_APPLICATION_BLOCKED,
            "Explicit staff routing failed for a chord member; pitch must not override staffId",
            [String(member.noteId)]
          ),
        ]);
      }

      const assignedVoice =
        created.voiceRouting.assignments[created.note.id]?.voiceId;
      if (!assignedVoice || String(assignedVoice) !== String(member.voiceId)) {
        return rejectedEditResult(state, [
          diag(
            command.id,
            INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_PARTIAL_APPLICATION_BLOCKED,
            "Explicit voice assignment failed for a chord member",
            [String(member.noteId)]
          ),
        ]);
      }

      createdNotes.push(created.note);
      noteRouting = created.noteRouting;
      voiceRouting = created.voiceRouting;
    }

    if (createdNotes.length !== resolved.members.length) {
      return rejectedEditResult(state, [
        diag(
          command.id,
          INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_PARTIAL_APPLICATION_BLOCKED,
          "Chord member count mismatch after creation"
        ),
      ]);
    }

    const nextTracks = cloneTracksShallow(state.tracks);
    nextTracks[track] = [...nextTracks[track], ...createdNotes];

    const next = withUpdatedFingerprint({
      ...state,
      tracks: nextTracks,
      noteRouting,
      voiceRouting,
    });

    const staffIds = [
      ...new Set(resolved.members.map((m) => m.staffId)),
    ];

    return appliedEditResult(
      next,
      createEditChangeSet({
        noteIds: resolved.members.map((m) => m.noteId),
        instrumentIds: [asInstrumentId(String(payload.instrumentId))],
        staffIds,
        measureIds: [asMeasureId(String(payload.measureId))],
        structuralChange: false,
      })
    );
  },
};
