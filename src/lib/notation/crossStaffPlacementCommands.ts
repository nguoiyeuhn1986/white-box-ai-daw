/**
 * Phase 2F.3E — Pure explicit cross-staff display placement commands.
 * Never mutates tracks, noteRouting, voiceRouting, pitch, duration, onset, or beams.
 */

import type { Note, Tracks, TrackFamily } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  OrchestralScoreDocument,
  StaffId,
} from "@/types/orchestralScore";
import { asNoteId, asStaffId, asVoiceId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  isTwoStaffInstrument,
  resolveStaffForNote,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { TWO_STAFF_TEMPLATE_KEYS } from "@/lib/orchestralScore/templates/instrumentStaffTemplates";
import type {
  CrossStaffPlacement,
  CrossStaffPlacementDiagnostic,
  CrossStaffPlacementState,
} from "@/types/crossStaffPlacement";
import {
  cloneCrossStaffPlacementState,
  emptyCrossStaffPlacementState,
} from "@/types/crossStaffPlacement";
import type {
  NotationVoiceDefinition,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import { CROSS_STAFF_SUPPORTED } from "@/lib/orchestralScore/routing/noteStaffRouting";

export type CrossStaffPlacementResult = {
  crossStaffPlacements: CrossStaffPlacementState;
  changedNoteIds: ReturnType<typeof asNoteId>[];
  unchangedNoteIds: ReturnType<typeof asNoteId>[];
  diagnostics: CrossStaffPlacementDiagnostic[];
  changed: boolean;
};

export type PlaceNotesOnDisplayStaffInput = {
  noteIds: readonly string[];
  /** Target display staff (upper or lower physical staff). */
  displayStaffId: StaffId | string;
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  crossStaffPlacements: CrossStaffPlacementState;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
};

export type ReturnNotesToHomeStaffInput = Omit<
  PlaceNotesOnDisplayStaffInput,
  "displayStaffId"
>;

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

function findNote(tracks: Tracks, noteId: string): Note | null {
  for (const family of TRACK_FAMILIES) {
    const hit = tracks[family].find((note) => note.id === noteId);
    if (hit) return hit;
  }
  return null;
}

function noteBelongsToInstrument(note: Note, instrumentId: string): boolean {
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  return (
    note.instrument === instrumentId || note.instrument === canonical
  );
}

function findInstrumentDefinition(
  document: PlaceNotesOnDisplayStaffInput["document"],
  instrumentId: string
) {
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  return document.instruments.find(
    (instrument) =>
      instrument.legacyTrackId === instrumentId ||
      instrument.templateKey === instrumentId ||
      instrument.legacyTrackId === canonical ||
      instrument.templateKey === canonical
  );
}

function isPairedPartInstrument(
  document: PlaceNotesOnDisplayStaffInput["document"],
  instrumentId: string
): boolean {
  const instrument = findInstrumentDefinition(document, instrumentId);
  if (!instrument) return false;
  if (isTwoStaffInstrument(instrument)) return true;
  if (TWO_STAFF_TEMPLATE_KEYS.has(instrument.templateKey)) return true;
  const staffCount = document.staves.filter(
    (staff) => staff.instrumentId === instrument.id
  ).length;
  return staffCount >= 2;
}

function staffBelongsToInstrument(
  document: PlaceNotesOnDisplayStaffInput["document"],
  instrumentId: string,
  staffId: StaffId
): boolean {
  const instrument = findInstrumentDefinition(document, instrumentId);
  if (!instrument) return false;
  const staff = document.staves.find((slot) => String(slot.id) === String(staffId));
  return staff?.instrumentId === instrument.id;
}

function currentDisplayStaffId(
  note: Note,
  input: PlaceNotesOnDisplayStaffInput | ReturnNotesToHomeStaffInput
): StaffId | undefined {
  const placement = input.crossStaffPlacements.placements[note.id];
  if (placement) return asStaffId(String(placement.displayStaffId));
  return resolveStaffForNote(note, input.document, input.noteRouting);
}

/**
 * Place notes on an explicit display staff without changing voice ownership.
 * No beam metadata. Frozen inputs are not mutated.
 */
export function placeNotesOnDisplayStaff(
  input: PlaceNotesOnDisplayStaffInput
): CrossStaffPlacementResult {
  void CROSS_STAFF_SUPPORTED;

  const diagnostics: CrossStaffPlacementDiagnostic[] = [];
  const changedNoteIds: ReturnType<typeof asNoteId>[] = [];
  const unchangedNoteIds: ReturnType<typeof asNoteId>[] = [];

  if (!isPairedPartInstrument(input.document, input.instrumentId)) {
    return {
      crossStaffPlacements: input.crossStaffPlacements,
      changedNoteIds: [],
      unchangedNoteIds: input.noteIds.map((id) => asNoteId(id)),
      diagnostics: [
        {
          code: "CROSS_STAFF_UNSUPPORTED_INSTRUMENT",
          message: `Cross-staff placement requires a paired-staff instrument (Piano/Harp)`,
        },
      ],
      changed: false,
    };
  }

  const displayStaffId = asStaffId(String(input.displayStaffId));
  if (
    !staffBelongsToInstrument(
      input.document,
      input.instrumentId,
      displayStaffId
    )
  ) {
    return {
      crossStaffPlacements: input.crossStaffPlacements,
      changedNoteIds: [],
      unchangedNoteIds: input.noteIds.map((id) => asNoteId(id)),
      diagnostics: [
        {
          code: "CROSS_STAFF_TARGET_INVALID",
          message: `Target staff ${displayStaffId} is invalid for ${input.instrumentId}`,
        },
      ],
      changed: false,
    };
  }

  const next = cloneCrossStaffPlacementState(input.crossStaffPlacements);
  const sortedIds = [...input.noteIds].map(String).sort();

  for (const noteId of sortedIds) {
    const note = findNote(input.tracks, noteId);
    if (!note || !noteBelongsToInstrument(note, input.instrumentId)) {
      unchangedNoteIds.push(asNoteId(noteId));
      diagnostics.push({
        code: "CROSS_STAFF_VOICE_MISMATCH",
        noteId,
        message: `Note ${noteId} is not part of the active instrument`,
      });
      continue;
    }

    const baseline = resolveStaffForNote(
      note,
      input.document,
      input.noteRouting
    );
    const resolved = resolveNoteVoice({
      noteId,
      voiceRouting: input.voiceRouting,
      voices: input.voiceDefinitions,
      preferredHomeStaffId: baseline,
    });
    if (!resolved) {
      unchangedNoteIds.push(asNoteId(noteId));
      diagnostics.push({
        code: "CROSS_STAFF_HOME_STAFF_MISSING",
        noteId,
        message: `Could not resolve voice / home staff for note ${noteId}`,
      });
      continue;
    }

    const homeStaffId = asStaffId(String(resolved.voice.homeStaffId));
    if (
      !staffBelongsToInstrument(input.document, input.instrumentId, homeStaffId)
    ) {
      unchangedNoteIds.push(asNoteId(noteId));
      diagnostics.push({
        code: "CROSS_STAFF_HOME_STAFF_MISSING",
        noteId,
        message: `Home staff ${homeStaffId} is invalid for note ${noteId}`,
      });
      continue;
    }

    const current = currentDisplayStaffId(note, input);
    if (current && String(current) === String(displayStaffId)) {
      unchangedNoteIds.push(asNoteId(noteId));
      diagnostics.push({
        code: "CROSS_STAFF_PLACEMENT_ALREADY_APPLIED",
        noteId,
        message: `Note ${noteId} is already displayed on the target staff`,
      });
      continue;
    }

    const placement: CrossStaffPlacement = {
      noteId: asNoteId(noteId),
      voiceId: asVoiceId(String(resolved.voice.id)),
      homeStaffId,
      displayStaffId,
      origin: "explicit",
    };

    // Prune when display equals baseline and home (fully default engraving).
    if (
      baseline &&
      String(displayStaffId) === String(baseline) &&
      String(displayStaffId) === String(homeStaffId)
    ) {
      if (next.placements[noteId]) {
        delete next.placements[noteId];
        changedNoteIds.push(asNoteId(noteId));
      } else {
        unchangedNoteIds.push(asNoteId(noteId));
        diagnostics.push({
          code: "CROSS_STAFF_PLACEMENT_ALREADY_APPLIED",
          noteId,
          message: `Note ${noteId} is already on its home/baseline staff`,
        });
      }
      continue;
    }

    next.placements[noteId] = placement;
    changedNoteIds.push(asNoteId(noteId));
  }

  return {
    crossStaffPlacements: changedNoteIds.length > 0 ? next : input.crossStaffPlacements,
    changedNoteIds,
    unchangedNoteIds,
    diagnostics,
    changed: changedNoteIds.length > 0,
  };
}

/**
 * Return notes to their voice home staff for engraving (display only).
 */
export function returnNotesToHomeStaff(
  input: ReturnNotesToHomeStaffInput
): CrossStaffPlacementResult {
  if (!isPairedPartInstrument(input.document, input.instrumentId)) {
    return {
      crossStaffPlacements: input.crossStaffPlacements,
      changedNoteIds: [],
      unchangedNoteIds: input.noteIds.map((id) => asNoteId(id)),
      diagnostics: [
        {
          code: "CROSS_STAFF_UNSUPPORTED_INSTRUMENT",
          message: `Cross-staff placement requires a paired-staff instrument (Piano/Harp)`,
        },
      ],
      changed: false,
    };
  }

  const diagnostics: CrossStaffPlacementDiagnostic[] = [];
  const changedNoteIds: ReturnType<typeof asNoteId>[] = [];
  const unchangedNoteIds: ReturnType<typeof asNoteId>[] = [];
  const next = cloneCrossStaffPlacementState(input.crossStaffPlacements);
  const sortedIds = [...input.noteIds].map(String).sort();

  for (const noteId of sortedIds) {
    const note = findNote(input.tracks, noteId);
    if (!note || !noteBelongsToInstrument(note, input.instrumentId)) {
      unchangedNoteIds.push(asNoteId(noteId));
      continue;
    }

    const baseline = resolveStaffForNote(
      note,
      input.document,
      input.noteRouting
    );
    const resolved = resolveNoteVoice({
      noteId,
      voiceRouting: input.voiceRouting,
      voices: input.voiceDefinitions,
      preferredHomeStaffId: baseline,
    });
    if (!resolved) {
      unchangedNoteIds.push(asNoteId(noteId));
      diagnostics.push({
        code: "CROSS_STAFF_HOME_STAFF_MISSING",
        noteId,
        message: `Could not resolve home staff for note ${noteId}`,
      });
      continue;
    }

    const homeStaffId = asStaffId(String(resolved.voice.homeStaffId));
    const current = currentDisplayStaffId(note, input);
    if (current && String(current) === String(homeStaffId)) {
      // Already on home — prune stale placement if present and redundant.
      if (
        next.placements[noteId] &&
        baseline &&
        String(baseline) === String(homeStaffId)
      ) {
        delete next.placements[noteId];
        changedNoteIds.push(asNoteId(noteId));
      } else {
        unchangedNoteIds.push(asNoteId(noteId));
        diagnostics.push({
          code: "CROSS_STAFF_PLACEMENT_ALREADY_APPLIED",
          noteId,
          message: `Note ${noteId} is already on its home staff`,
        });
      }
      continue;
    }

    if (baseline && String(baseline) === String(homeStaffId)) {
      delete next.placements[noteId];
    } else {
      next.placements[noteId] = {
        noteId: asNoteId(noteId),
        voiceId: asVoiceId(String(resolved.voice.id)),
        homeStaffId,
        displayStaffId: homeStaffId,
        origin: "explicit",
      };
    }
    changedNoteIds.push(asNoteId(noteId));
  }

  return {
    crossStaffPlacements:
      changedNoteIds.length > 0 ? next : input.crossStaffPlacements,
    changedNoteIds,
    unchangedNoteIds,
    diagnostics,
    changed: changedNoteIds.length > 0,
  };
}

export { emptyCrossStaffPlacementState };
