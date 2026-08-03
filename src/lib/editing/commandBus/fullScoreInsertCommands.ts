/**
 * Phase 3C.2 — INSERT_FULL_SCORE_NOTE_V1 pure command handler.
 *
 * Inserts exactly one note with explicit staff + voice assignments.
 * No React, store, DOM, engraving engine, or cache access. Does not mint note IDs.
 * Full Score surface remains policy-blocked; headless (+ optional Current Part)
 * surfaces are permitted via capabilities.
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
  withInputContextVoiceAssignment,
} from "@/lib/notation/voices/partVoiceAwareInput";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { canPlaceAtVoice } from "@/lib/notationUtils";
import type { TrackFamily, Tracks } from "@/types/music";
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
import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "./historyState";
import type { EditCommandHandler, EditCommandHandlerCapabilities } from "./handler";
import {
  registerEditCommandHandler,
  type EditCommandRegistry,
} from "./registry";
import {
  appliedEditResult,
  rejectedEditResult,
} from "./result";
import type {
  EditCommandDiagnostic,
  EditCommandEnvelope,
  EditCommandScoreDocumentSlice,
} from "./types";
import { insertFullScoreChordV1Handler } from "./fullScoreChordCommands";

export const INSERT_FULL_SCORE_NOTE_V1 = "INSERT_FULL_SCORE_NOTE_V1" as const;
export const FULL_SCORE_INSERT_COMMAND_VERSION = 1 as const;

export const INSERT_NOTE_DIAGNOSTIC_CODES = {
  INSERT_NOTE_ID_DUPLICATE: "INSERT_NOTE_ID_DUPLICATE",
  INSERT_NOTE_INSTRUMENT_MISSING: "INSERT_NOTE_INSTRUMENT_MISSING",
  INSERT_NOTE_STAFF_INVALID: "INSERT_NOTE_STAFF_INVALID",
  INSERT_NOTE_MEASURE_MISSING: "INSERT_NOTE_MEASURE_MISSING",
  INSERT_NOTE_VOICE_INVALID: "INSERT_NOTE_VOICE_INVALID",
  INSERT_NOTE_POSITION_INVALID: "INSERT_NOTE_POSITION_INVALID",
  INSERT_NOTE_DURATION_INVALID: "INSERT_NOTE_DURATION_INVALID",
  INSERT_NOTE_MEASURE_OVERFULL: "INSERT_NOTE_MEASURE_OVERFULL",
  INSERT_NOTE_OVERLAP_CONFLICT: "INSERT_NOTE_OVERLAP_CONFLICT",
  INSERT_NOTE_ROUTING_FAILED: "INSERT_NOTE_ROUTING_FAILED",
} as const;

export type InsertNoteDiagnosticCode =
  (typeof INSERT_NOTE_DIAGNOSTIC_CODES)[keyof typeof INSERT_NOTE_DIAGNOSTIC_CODES];

/**
 * Headless + Current Part + Full Score surface (Phase 3C.6 allowlist only).
 * Global surface policy still rejects every non-allowlisted Full Score mutation.
 */
export const FULL_SCORE_INSERT_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["headless", "currentPart", "fullScore"],
    requiresActiveInstrument: true,
    headlessSafe: true,
  };

export type InsertFullScoreNotePayloadV1 = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
  voiceId: VoiceId;
  pitch: FullScorePitchInput;
  duration: FullScoreInputDuration;
  noteId: NoteId;
  /** Absent remains a note for V1 replay compatibility. */
  eventKind?: "note" | "rest";
};

export type InsertFullScoreNoteCommandV1 = EditCommandEnvelope<
  typeof INSERT_FULL_SCORE_NOTE_V1,
  InsertFullScoreNotePayloadV1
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
  commandId: InsertFullScoreNoteCommandV1["id"],
  code: InsertNoteDiagnosticCode | string,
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

function allNotes(tracks: Tracks) {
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

type PlacementOk = { ok: true; time: number; durationBeats: number; writtenDuration: NonNullable<ReturnType<typeof fullScoreDurationToNotation>>; dotted: boolean; pitch: string; beatInMeasure: number; measureOrder: number; measureBeats: number };
type PlacementErr = { ok: false; diagnostics: EditCommandDiagnostic[] };

function validatePlacement(
  command: Readonly<InsertFullScoreNoteCommandV1>,
  context: {
    measures?: readonly { id: MeasureId; order: number }[];
    measureBeats?: number;
  }
): PlacementOk | PlacementErr {
  const { payload } = command;
  const diagnostics: EditCommandDiagnostic[] = [];
  const measureBeats = context.measureBeats ?? 4;

  const pitch = fullScorePitchToString(payload.pitch);
  if (!pitch) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_ROUTING_FAILED,
        "Invalid pitch input",
        [String(payload.noteId)]
      )
    );
  }

  const writtenDuration = fullScoreDurationToNotation(payload.duration);
  const durationBeats = fullScoreDurationToBeats(payload.duration, measureBeats);
  if (!writtenDuration || durationBeats === null || durationBeats <= 0) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_DURATION_INVALID,
        "Duration is invalid",
        [String(payload.noteId)]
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
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_MEASURE_MISSING,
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
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_POSITION_INVALID,
        "Onset position is invalid or outside the measure",
        [String(payload.measureId)]
      )
    );
  }

  if (diagnostics.length > 0 || !measure || pitch == null || writtenDuration == null || durationBeats == null || beatInMeasure == null) {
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
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_POSITION_INVALID,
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
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_MEASURE_OVERFULL,
          "Note duration extends beyond the measure",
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
    pitch,
    beatInMeasure,
    measureOrder: measure.order,
    measureBeats,
  };
}

function validateTopology(
  command: Readonly<InsertFullScoreNoteCommandV1>,
  state: Readonly<CommandBusHistoryState>,
  context: {
    scoreDocument?: EditCommandScoreDocumentSlice;
    voiceDefinitions?: readonly NotationVoiceDefinition[];
    measures?: readonly { id: MeasureId; order: number }[];
    measureBeats?: number;
  }
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const payload = command.payload;

  if (!payload || typeof payload !== "object") {
    return [
      diag(
        command.id,
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_ROUTING_FAILED,
        "Missing command payload"
      ),
    ];
  }

  if (!context.scoreDocument) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_ROUTING_FAILED,
        "scoreDocument is required on edit context"
      )
    );
    return diagnostics;
  }

  if (!context.voiceDefinitions || context.voiceDefinitions.length === 0) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_VOICE_INVALID,
        "voiceDefinitions are required on edit context"
      )
    );
  }

  if (!isValidId(payload.noteId)) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_ROUTING_FAILED,
        "noteId is required"
      )
    );
  } else if (noteIdExists(state.tracks, String(payload.noteId))) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_ID_DUPLICATE,
        `Note id "${payload.noteId}" already exists`,
        [String(payload.noteId)]
      )
    );
  }

  if (!isValidId(payload.instrumentId)) {
    diagnostics.push(
      diag(
        command.id,
        INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_INSTRUMENT_MISSING,
        "instrumentId is required"
      )
    );
  } else {
    const instrument = resolveInstrument(
      context.scoreDocument,
      String(payload.instrumentId)
    );
    if (!instrument) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_INSTRUMENT_MISSING,
          `Instrument "${payload.instrumentId}" not found`,
          [String(payload.instrumentId)]
        )
      );
    } else if (!isValidId(payload.staffId)) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_STAFF_INVALID,
          "staffId is required"
        )
      );
    } else if (
      !staffBelongsToInstrument(
        context.scoreDocument,
        String(payload.instrumentId),
        asStaffId(String(payload.staffId))
      )
    ) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_STAFF_INVALID,
          `Staff "${payload.staffId}" is not valid for instrument "${payload.instrumentId}"`,
          [String(payload.staffId)]
        )
      );
    } else if (
      context.voiceDefinitions &&
      context.voiceDefinitions.length > 0 &&
      isValidId(payload.voiceId)
    ) {
      const voice = resolveVoice(
        context.voiceDefinitions,
        asVoiceId(String(payload.voiceId)),
        instrument.id,
        asStaffId(String(payload.staffId))
      );
      if (!voice) {
        diagnostics.push(
          diag(
            command.id,
            INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_VOICE_INVALID,
            `Voice "${payload.voiceId}" is not valid for staff "${payload.staffId}"`,
            [String(payload.voiceId)]
          )
        );
      }
    } else if (!isValidId(payload.voiceId)) {
      diagnostics.push(
        diag(
          command.id,
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_VOICE_INVALID,
          "voiceId is required"
        )
      );
    }
  }

  const placement = validatePlacement(command, context);
  if (!placement.ok) {
    diagnostics.push(...placement.diagnostics);
  }

  return diagnostics;
}

export const insertFullScoreNoteV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  InsertFullScoreNoteCommandV1
> = {
  type: INSERT_FULL_SCORE_NOTE_V1,
  version: FULL_SCORE_INSERT_COMMAND_VERSION,
  capabilities: FULL_SCORE_INSERT_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    return validateTopology(command, state, context);
  },

  execute(state, command, context) {
    const topology = validateTopology(command, state, context);
    if (topology.length > 0) {
      return rejectedEditResult(state, topology);
    }

    const scoreDocument = context.scoreDocument!;
    const voiceDefinitions = context.voiceDefinitions!;
    const payload = command.payload;
    const placement = validatePlacement(command, context);
    if (!placement.ok) {
      return rejectedEditResult(state, placement.diagnostics);
    }

    const staffId = asStaffId(String(payload.staffId));
    const voiceId = asVoiceId(String(payload.voiceId));
    const noteId = asNoteId(String(payload.noteId));
    const legacyKey = resolveLegacyInstrumentKey(
      scoreDocument,
      String(payload.instrumentId)
    );
    const track = resolveTrackFamily(scoreDocument, staffId);

    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: legacyKey,
      orchestralDocument: scoreDocument as never,
    });

    const staffIndex =
      scoreDocument.staves.find((s) => s.id === staffId)?.staffIndex ?? 0;
    const staffClef =
      layout.staves.find((s) => s.staffIndex === staffIndex)?.clef ??
      layout.staves[0]?.clef ??
      "treble";

    const voiceRouting = state.voiceRouting ?? emptyVoiceRoutingState();
    const isRest = payload.eventKind === "rest";

    const collisionPool = notesCollidingInActiveVoice({
      notes: state.tracks[track],
      instrumentId: legacyKey,
      voiceId,
      voiceRouting,
      voiceDefinitions,
      preferredHomeStaffId: staffId,
    });

    if (
      !canPlaceAtVoice(
        collisionPool,
        placement.time,
        placement.durationBeats,
        staffClef,
        placement.measureBeats
      )
    ) {
      return rejectedEditResult(state, [
        diag(
          command.id,
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_OVERLAP_CONFLICT,
          "Note overlaps an existing event in the target voice",
          [String(noteId)]
        ),
      ]);
    }

    const created = createVoiceAwarePartNote({
      pitch: placement.pitch,
      duration: placement.durationBeats,
      time: placement.time,
      instrumentId: legacyKey,
      track,
      velocity: 80,
      isRest,
      writtenDuration: placement.writtenDuration,
      dotted: placement.dotted,
      noteId: String(noteId),
      targetStaffId: staffId,
      targetVoiceId: voiceId,
      voiceOrdinal: 1,
      layout,
      document: scoreDocument,
      noteRouting: state.noteRouting,
      voiceRouting,
      voiceDefinitions,
    });

    if (!created.ok) {
      return rejectedEditResult(state, [
        diag(
          command.id,
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_ROUTING_FAILED,
          created.message,
          [String(noteId)]
        ),
      ]);
    }

    // Guard: explicit staff must win — reject if helper fell through to pitch-split.
    const assignedStaff = created.noteRouting.assignments[created.note.id]?.staffId;
    if (
      (!isRest && !assignedStaff) ||
      (!isRest && String(assignedStaff) !== String(staffId)) ||
      (isRest && String(created.resolvedStaff.staffId) !== String(staffId)) ||
      created.resolvedStaff.source === "pitchSplit"
    ) {
      return rejectedEditResult(state, [
        diag(
          command.id,
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_ROUTING_FAILED,
          "Explicit staff routing failed; pitch must not override staffId",
          [String(staffId)]
        ),
      ]);
    }

    const routedVoice = isRest
      ? withInputContextVoiceAssignment(
          created.voiceRouting,
          created.note.id,
          voiceId
        )
      : created.voiceRouting;
    const assignedVoice = routedVoice.assignments[created.note.id]?.voiceId;
    if (!assignedVoice || String(assignedVoice) !== String(voiceId)) {
      return rejectedEditResult(state, [
        diag(
          command.id,
          INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_ROUTING_FAILED,
          "Explicit voice assignment failed",
          [String(voiceId)]
        ),
      ]);
    }

    const nextTracks: Tracks = {
      ...state.tracks,
      [track]: [...state.tracks[track], created.note],
    };

    const nextBase: CommandBusHistoryState = {
      ...state,
      tracks: nextTracks,
      noteRouting: created.noteRouting,
      voiceRouting: routedVoice,
    };
    const next = withUpdatedFingerprint(nextBase);

    return appliedEditResult(
      next,
      createEditChangeSet({
        noteIds: [noteId],
        instrumentIds: [asInstrumentId(String(payload.instrumentId))],
        staffIds: [staffId],
        measureIds: [asMeasureId(String(payload.measureId))],
        structuralChange: false,
      })
    );
  },
};

export function registerFullScoreInsertHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const note = registerEditCommandHandler(
    registry,
    insertFullScoreNoteV1Handler
  );
  if (!note.ok) return note;
  return registerEditCommandHandler(registry, insertFullScoreChordV1Handler);
}
