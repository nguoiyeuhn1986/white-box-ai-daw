/**
 * Phase 2F.4A — Pure structural validation for canonical notation relations.
 * Does not invent ties/slurs/tuplets/beams from proximity or articulation.
 */

import type { Note } from "@/types/music";
import type { InstrumentId, VoiceId } from "@/types/orchestralScore";
import type {
  TieRelation,
  TieRelationDiagnostic,
  TieRelationState,
} from "@/types/notationTie";
import type {
  SlurRelation,
  SlurRelationDiagnostic,
  SlurRelationState,
} from "@/types/notationSlur";
import type {
  TupletGroup,
  TupletGroupDiagnostic,
  TupletGroupState,
} from "@/types/notationTuplet";
import type {
  BeamOverride,
  BeamOverrideDiagnostic,
  BeamOverrideState,
} from "@/types/beamOverride";

export type NoteRelationContext = {
  notesById: ReadonlyMap<string, Note>;
  /** Optional resolved voice id per note (from voiceRouting). */
  voiceIdByNoteId?: ReadonlyMap<string, VoiceId | string>;
  /** Optional resolved instrument id per note. */
  instrumentIdByNoteId?: ReadonlyMap<string, InstrumentId | string>;
};

function hasDuplicateNoteIds(noteIds: readonly string[]): boolean {
  return new Set(noteIds.map(String)).size !== noteIds.length;
}

function resolveVoice(
  noteId: string,
  ctx?: NoteRelationContext
): string | undefined {
  return ctx?.voiceIdByNoteId?.get(noteId)?.toString();
}

function resolveInstrument(
  noteId: string,
  ctx?: NoteRelationContext
): string | undefined {
  const mapped = ctx?.instrumentIdByNoteId?.get(noteId);
  if (mapped != null) return String(mapped);
  return ctx?.notesById.get(noteId)?.instrument;
}

export function validateTieRelation(
  tie: TieRelation,
  ctx?: NoteRelationContext
): TieRelationDiagnostic[] {
  const diagnostics: TieRelationDiagnostic[] = [];

  if (String(tie.relation) !== "tie") {
    diagnostics.push({
      code: "TIE_INVALID_DISCRIMINANT",
      tieId: String(tie.id),
      message: 'Tie relation discriminant must be "tie".',
    });
  }

  if (String(tie.fromNoteId) === String(tie.toNoteId)) {
    diagnostics.push({
      code: "TIE_SELF_REFERENCE",
      tieId: String(tie.id),
      noteId: String(tie.fromNoteId),
      message: "Tie cannot reference the same note twice.",
    });
  }

  if (ctx) {
    const from = ctx.notesById.get(String(tie.fromNoteId));
    const to = ctx.notesById.get(String(tie.toNoteId));
    if (!from) {
      diagnostics.push({
        code: "TIE_MISSING_NOTE",
        tieId: String(tie.id),
        noteId: String(tie.fromNoteId),
        message: "Tie fromNoteId is missing from the note set.",
      });
    }
    if (!to) {
      diagnostics.push({
        code: "TIE_MISSING_NOTE",
        tieId: String(tie.id),
        noteId: String(tie.toNoteId),
        message: "Tie toNoteId is missing from the note set.",
      });
    }
    if (from && to && from.pitch !== to.pitch) {
      diagnostics.push({
        code: "TIE_PITCH_MISMATCH",
        tieId: String(tie.id),
        message: "Tie members must share the same pitch.",
      });
    }

    for (const noteId of [tie.fromNoteId, tie.toNoteId]) {
      const voice = resolveVoice(String(noteId), ctx);
      if (voice != null && voice !== String(tie.voiceId)) {
        diagnostics.push({
          code: "TIE_VOICE_MISMATCH",
          tieId: String(tie.id),
          noteId: String(noteId),
          message: "Tie voiceId does not match note voice assignment.",
        });
      }
      const instrument = resolveInstrument(String(noteId), ctx);
      if (instrument != null && instrument !== String(tie.instrumentId)) {
        diagnostics.push({
          code: "TIE_INSTRUMENT_MISMATCH",
          tieId: String(tie.id),
          noteId: String(noteId),
          message: "Tie instrumentId does not match note instrument.",
        });
      }
    }
  }

  return diagnostics;
}

export function validateSlurRelation(
  slur: SlurRelation,
  ctx?: NoteRelationContext
): SlurRelationDiagnostic[] {
  const diagnostics: SlurRelationDiagnostic[] = [];

  if (String(slur.relation) !== "slur") {
    diagnostics.push({
      code: "SLUR_INVALID_DISCRIMINANT",
      slurId: String(slur.id),
      message: 'Slur relation discriminant must be "slur".',
    });
  }

  if (String(slur.startNoteId) === String(slur.endNoteId)) {
    diagnostics.push({
      code: "SLUR_SELF_REFERENCE",
      slurId: String(slur.id),
      noteId: String(slur.startNoteId),
      message: "Slur cannot start and end on the same note.",
    });
  }

  if (ctx) {
    for (const [role, noteId] of [
      ["start", slur.startNoteId],
      ["end", slur.endNoteId],
    ] as const) {
      if (!ctx.notesById.has(String(noteId))) {
        diagnostics.push({
          code: "SLUR_MISSING_NOTE",
          slurId: String(slur.id),
          noteId: String(noteId),
          message: `Slur ${role}NoteId is missing from the note set.`,
        });
        continue;
      }
      const voice = resolveVoice(String(noteId), ctx);
      if (voice != null && voice !== String(slur.voiceId)) {
        diagnostics.push({
          code: "SLUR_VOICE_MISMATCH",
          slurId: String(slur.id),
          noteId: String(noteId),
          message: "Slur voiceId does not match note voice assignment.",
        });
      }
      const instrument = resolveInstrument(String(noteId), ctx);
      if (instrument != null && instrument !== String(slur.instrumentId)) {
        diagnostics.push({
          code: "SLUR_INSTRUMENT_MISMATCH",
          slurId: String(slur.id),
          noteId: String(noteId),
          message: "Slur instrumentId does not match note instrument.",
        });
      }
    }
  }

  return diagnostics;
}

export function validateTupletGroup(
  tuplet: TupletGroup,
  ctx?: NoteRelationContext
): TupletGroupDiagnostic[] {
  const diagnostics: TupletGroupDiagnostic[] = [];

  if (tuplet.noteIds.length < 2) {
    diagnostics.push({
      code: "TUPLET_TOO_FEW_NOTES",
      tupletId: String(tuplet.id),
      message: "Tuplet requires at least two note IDs.",
    });
  }

  if (
    !Number.isFinite(tuplet.actualNotes) ||
    !Number.isFinite(tuplet.normalNotes) ||
    tuplet.actualNotes < 2 ||
    tuplet.normalNotes < 1
  ) {
    diagnostics.push({
      code: "TUPLET_RATIO_INVALID",
      tupletId: String(tuplet.id),
      message: "Tuplet ratio must have actualNotes >= 2 and normalNotes >= 1.",
    });
  }

  if (hasDuplicateNoteIds(tuplet.noteIds.map(String))) {
    diagnostics.push({
      code: "TUPLET_DUPLICATE_NOTE",
      tupletId: String(tuplet.id),
      message: "Tuplet note IDs must be unique.",
    });
  }

  if (ctx) {
    for (const noteId of tuplet.noteIds) {
      if (!ctx.notesById.has(String(noteId))) {
        diagnostics.push({
          code: "TUPLET_MISSING_NOTE",
          tupletId: String(tuplet.id),
          noteId: String(noteId),
          message: "Tuplet member note is missing from the note set.",
        });
        continue;
      }
      const voice = resolveVoice(String(noteId), ctx);
      if (voice != null && voice !== String(tuplet.voiceId)) {
        diagnostics.push({
          code: "TUPLET_VOICE_MISMATCH",
          tupletId: String(tuplet.id),
          noteId: String(noteId),
          message: "Tuplet voiceId does not match note voice assignment.",
        });
      }
      const instrument = resolveInstrument(String(noteId), ctx);
      if (instrument != null && instrument !== String(tuplet.instrumentId)) {
        diagnostics.push({
          code: "TUPLET_INSTRUMENT_MISMATCH",
          tupletId: String(tuplet.id),
          noteId: String(noteId),
          message: "Tuplet instrumentId does not match note instrument.",
        });
      }
    }
  }

  return diagnostics;
}

export function validateBeamOverride(
  override: BeamOverride,
  ctx?: NoteRelationContext
): BeamOverrideDiagnostic[] {
  const diagnostics: BeamOverrideDiagnostic[] = [];

  if (override.mode !== "beam" && override.mode !== "break") {
    diagnostics.push({
      code: "BEAM_OVERRIDE_INVALID_MODE",
      overrideId: String(override.id),
      message: 'Beam override mode must be "beam" or "break".',
    });
  }

  const minNotes = override.mode === "break" ? 1 : 2;
  if (override.noteIds.length < minNotes) {
    diagnostics.push({
      code: "BEAM_OVERRIDE_TOO_FEW_NOTES",
      overrideId: String(override.id),
      message:
        override.mode === "break"
          ? "Beam break requires at least one note ID."
          : "Beam override requires at least two note IDs.",
    });
  }

  if (hasDuplicateNoteIds(override.noteIds.map(String))) {
    diagnostics.push({
      code: "BEAM_OVERRIDE_DUPLICATE_NOTE",
      overrideId: String(override.id),
      message: "Beam override note IDs must be unique.",
    });
  }

  if (ctx) {
    for (const noteId of override.noteIds) {
      if (!ctx.notesById.has(String(noteId))) {
        diagnostics.push({
          code: "BEAM_OVERRIDE_MISSING_NOTE",
          overrideId: String(override.id),
          noteId: String(noteId),
          message: "Beam override member note is missing from the note set.",
        });
        continue;
      }
      const voice = resolveVoice(String(noteId), ctx);
      if (voice != null && voice !== String(override.voiceId)) {
        diagnostics.push({
          code: "BEAM_OVERRIDE_VOICE_MISMATCH",
          overrideId: String(override.id),
          noteId: String(noteId),
          message: "Beam override voiceId does not match note voice assignment.",
        });
      }
      const instrument = resolveInstrument(String(noteId), ctx);
      if (instrument != null && instrument !== String(override.instrumentId)) {
        diagnostics.push({
          code: "BEAM_OVERRIDE_INSTRUMENT_MISMATCH",
          overrideId: String(override.id),
          noteId: String(noteId),
          message: "Beam override instrumentId does not match note instrument.",
        });
      }
    }
  }

  return diagnostics;
}

export function findDuplicateRelationIds(
  ids: readonly string[]
): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const id of ids) {
    const key = String(id);
    if (seen.has(key)) dupes.add(key);
    else seen.add(key);
  }
  return [...dupes];
}

export function validateTieRelationState(
  state: TieRelationState,
  ctx?: NoteRelationContext
): TieRelationDiagnostic[] {
  const diagnostics: TieRelationDiagnostic[] = [];
  const ids = Object.keys(state.ties);
  for (const dup of findDuplicateRelationIds(ids)) {
    diagnostics.push({
      code: "TIE_DUPLICATE_ID",
      tieId: dup,
      message: "Duplicate tie relation id in state map.",
    });
  }
  for (const [mapKey, tie] of Object.entries(state.ties)) {
    if (mapKey !== String(tie.id)) {
      diagnostics.push({
        code: "TIE_DUPLICATE_ID",
        tieId: String(tie.id),
        message: "Tie map key does not match tie.id.",
      });
    }
    diagnostics.push(...validateTieRelation(tie, ctx));
  }
  return diagnostics;
}

export function validateSlurRelationState(
  state: SlurRelationState,
  ctx?: NoteRelationContext
): SlurRelationDiagnostic[] {
  const diagnostics: SlurRelationDiagnostic[] = [];
  for (const [mapKey, slur] of Object.entries(state.slurs)) {
    if (mapKey !== String(slur.id)) {
      diagnostics.push({
        code: "SLUR_DUPLICATE_ID",
        slurId: String(slur.id),
        message: "Slur map key does not match slur.id.",
      });
    }
    diagnostics.push(...validateSlurRelation(slur, ctx));
  }
  return diagnostics;
}

export function validateTupletGroupState(
  state: TupletGroupState,
  ctx?: NoteRelationContext
): TupletGroupDiagnostic[] {
  const diagnostics: TupletGroupDiagnostic[] = [];
  for (const [mapKey, tuplet] of Object.entries(state.tuplets)) {
    if (mapKey !== String(tuplet.id)) {
      diagnostics.push({
        code: "TUPLET_DUPLICATE_ID",
        tupletId: String(tuplet.id),
        message: "Tuplet map key does not match tuplet.id.",
      });
    }
    diagnostics.push(...validateTupletGroup(tuplet, ctx));
  }
  return diagnostics;
}

export function validateBeamOverrideState(
  state: BeamOverrideState,
  ctx?: NoteRelationContext
): BeamOverrideDiagnostic[] {
  const diagnostics: BeamOverrideDiagnostic[] = [];
  for (const [mapKey, override] of Object.entries(state.overrides)) {
    if (mapKey !== String(override.id)) {
      diagnostics.push({
        code: "BEAM_OVERRIDE_DUPLICATE_ID",
        overrideId: String(override.id),
        message: "Beam override map key does not match override.id.",
      });
    }
    diagnostics.push(...validateBeamOverride(override, ctx));
  }
  return diagnostics;
}

/**
 * Assert Tie and Slur remain distinct relation models at runtime.
 */
export function tiesAndSlursAreDistinctModels(
  tie: TieRelation,
  slur: SlurRelation
): boolean {
  return String(tie.relation) === "tie" && String(slur.relation) === "slur";
}
