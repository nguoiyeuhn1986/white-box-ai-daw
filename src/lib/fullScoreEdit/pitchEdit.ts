/**
 * Phase 3D.7 — Convert UI pitch intentions into explicit FullScorePitchInput.
 */

import { midiToPitch, parsePitch } from "@/lib/pitchUtils";
import type { FullScorePitchInput } from "@/lib/fullScoreInput/types";
import type { FullScoreRepitchChangeV1 } from "@/lib/editing/commandBus/fullScoreRepitchCommands";
import type { NoteId } from "@/types/orchestralScore";
import { asNoteId } from "@/types/orchestralScore";

const PITCH_RE = /^([A-G])(bb|b|#|##)?(-?\d+)$/i;

/**
 * Parse a pitch string (e.g. C#4, Bb3) into FullScorePitchInput.
 */
export function parsePitchStringToFullScoreInput(
  value: string
): FullScorePitchInput | null {
  const trimmed = value.trim();
  const match = trimmed.match(PITCH_RE);
  if (!match) return null;
  const step = match[1]!.toUpperCase() as FullScorePitchInput["step"];
  const accRaw = (match[2] ?? "").toLowerCase();
  const octave = Number(match[3]);
  if (!Number.isInteger(octave) || octave < 0 || octave > 9) return null;

  let accidental: FullScorePitchInput["accidental"] | undefined;
  if (accRaw === "b") accidental = "b";
  else if (accRaw === "bb") accidental = "bb";
  else if (accRaw === "#") accidental = "#";
  else if (accRaw === "##") accidental = "##";
  else accidental = "natural";

  return { step, octave, accidental };
}

/** Shift pitch by semitones, preserving sharp spellings via midiToPitch. */
export function transposePitchStringSemitones(
  pitch: string,
  semitones: number
): string | null {
  const midi = parsePitch(pitch);
  if (!Number.isFinite(midi)) return null;
  return midiToPitch(midi + semitones);
}

export function transposeFullScorePitchSemitones(
  pitch: FullScorePitchInput,
  semitones: number
): FullScorePitchInput | null {
  const from = parsePitchStringToFullScoreInput(
    `${pitch.step}${
      pitch.accidental === "b" || pitch.accidental === "bb"
        ? pitch.accidental
        : pitch.accidental === "#" || pitch.accidental === "##"
          ? pitch.accidental
          : ""
    }${pitch.octave}`
  );
  if (!from) return null;
  const str = `${from.step}${
    from.accidental && from.accidental !== "natural" ? from.accidental : ""
  }${from.octave}`;
  const next = transposePitchStringSemitones(str, semitones);
  if (!next) return null;
  return parsePitchStringToFullScoreInput(next);
}

export function buildRepitchChangesFromAbsolutePitch(input: {
  noteIds: readonly string[];
  pitchesByNoteId: ReadonlyMap<string, string> | Readonly<Record<string, string>>;
  targetPitch: FullScorePitchInput | string;
}): FullScoreRepitchChangeV1[] | null {
  const target =
    typeof input.targetPitch === "string"
      ? parsePitchStringToFullScoreInput(input.targetPitch)
      : input.targetPitch;
  if (!target) return null;

  const lookup =
    input.pitchesByNoteId instanceof Map
      ? input.pitchesByNoteId
      : new Map(Object.entries(input.pitchesByNoteId));

  const changes: FullScoreRepitchChangeV1[] = [];
  for (const noteId of input.noteIds) {
    if (!lookup.has(String(noteId))) return null;
    changes.push({
      noteId: asNoteId(String(noteId)) as NoteId,
      pitch: { ...target },
    });
  }
  return changes;
}

export function buildRepitchChangesFromSemitoneDelta(input: {
  noteIds: readonly string[];
  pitchesByNoteId: ReadonlyMap<string, string> | Readonly<Record<string, string>>;
  semitones: number;
}): FullScoreRepitchChangeV1[] | null {
  const lookup =
    input.pitchesByNoteId instanceof Map
      ? input.pitchesByNoteId
      : new Map(Object.entries(input.pitchesByNoteId));

  const changes: FullScoreRepitchChangeV1[] = [];
  for (const noteId of input.noteIds) {
    const current = lookup.get(String(noteId));
    if (!current) return null;
    const next = transposePitchStringSemitones(current, input.semitones);
    if (!next) return null;
    const pitch = parsePitchStringToFullScoreInput(next);
    if (!pitch) return null;
    changes.push({
      noteId: asNoteId(String(noteId)) as NoteId,
      pitch,
    });
  }
  return changes;
}
