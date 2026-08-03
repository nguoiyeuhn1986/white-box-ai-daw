/**
 * Phase 3D.7 — Convert UI pitch intentions into explicit FullScorePitchInput.
 */

import { midiToPitch } from "@/lib/pitchUtils";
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
  const parsed = parsePitchStringToFullScoreInput(pitch);
  if (!parsed) return null;
  const midi = pitchInputToMidi(parsed);
  const target = midi + semitones;
  if (!Number.isInteger(target) || target < 0 || target > 127) return null;
  return midiToPitch(target);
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

const DIATONIC_STEPS: FullScorePitchInput["step"][] = [
  "C",
  "D",
  "E",
  "F",
  "G",
  "A",
  "B",
];

const FLAT_SPELLINGS = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "Gb",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
] as const;

const NATURAL_PITCH_CLASSES: Readonly<Record<FullScorePitchInput["step"], number>> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
};

function pitchInputToMidi(pitch: FullScorePitchInput): number {
  const accidental =
    pitch.accidental === "bb" ? -2
      : pitch.accidental === "b" ? -1
        : pitch.accidental === "#" ? 1
          : pitch.accidental === "##" ? 2
            : 0;
  return (pitch.octave + 1) * 12 + NATURAL_PITCH_CLASSES[pitch.step] + accidental;
}

function midiToFlatPitch(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const name = FLAT_SPELLINGS[((midi % 12) + 12) % 12]!;
  return `${name}${octave}`;
}

/**
 * Chromatic transpose with spelling policy.
 * - chromatic: sharp-biased MIDI spelling
 * - bestEffort: prefer flats when the source used flats
 */
export function transposePitchWithSpellingPolicy(
  pitch: string | FullScorePitchInput,
  semitones: number,
  policy: "bestEffort" | "chromatic"
): FullScorePitchInput | null {
  const asInput =
    typeof pitch === "string" ? parsePitchStringToFullScoreInput(pitch) : pitch;
  if (!asInput) return null;
  if (
    policy === "bestEffort" &&
    Number.isInteger(semitones) &&
    semitones !== 0 &&
    semitones % 12 === 0
  ) {
    const octave = asInput.octave + semitones / 12;
    return octave >= 0 && octave <= 9 ? { ...asInput, octave } : null;
  }
  const midi = pitchInputToMidi(asInput);
  const targetMidi = midi + semitones;
  if (!Number.isInteger(targetMidi) || targetMidi < 0 || targetMidi > 127) return null;
  if (policy === "chromatic") {
    return parsePitchStringToFullScoreInput(midiToPitch(targetMidi));
  }
  const preferFlat =
    asInput.accidental === "b" || asInput.accidental === "bb";
  const spelled = preferFlat
    ? midiToFlatPitch(targetMidi)
    : midiToPitch(targetMidi);
  return parsePitchStringToFullScoreInput(spelled);
}

/**
 * Diatonic letter-step transpose. Preserves accidental under bestEffort;
 * under chromatic, re-spells the resulting pitch via sharp-biased MIDI.
 */
export function transposePitchDiatonicSteps(
  pitch: string | FullScorePitchInput,
  steps: number,
  direction: "up" | "down",
  policy: "bestEffort" | "chromatic"
): FullScorePitchInput | null {
  const asInput =
    typeof pitch === "string" ? parsePitchStringToFullScoreInput(pitch) : pitch;
  if (!asInput) return null;
  const delta = (direction === "up" ? 1 : -1) * steps;
  if (!Number.isInteger(delta) || delta === 0) {
    return { ...asInput };
  }
  const start = DIATONIC_STEPS.indexOf(asInput.step);
  if (start < 0) return null;
  const absolute = start + delta;
  const stepIndex = ((absolute % 7) + 7) % 7;
  const octaveDelta = Math.floor(absolute / 7);
  const next: FullScorePitchInput = {
    step: DIATONIC_STEPS[stepIndex]!,
    octave: asInput.octave + octaveDelta,
    accidental: asInput.accidental,
  };
  if (policy === "bestEffort") return next;
  const midi = pitchInputToMidi(next);
  if (!Number.isInteger(midi) || midi < 0 || midi > 127) return null;
  return parsePitchStringToFullScoreInput(midiToPitch(midi));
}

export function buildRepitchChangesFromTransposeInterval(input: {
  noteIds: readonly string[];
  pitchesByNoteId: ReadonlyMap<string, string> | Readonly<Record<string, string>>;
  interval:
    | { type: "chromatic"; semitones: number }
    | { type: "diatonic"; steps: number; direction: "up" | "down" };
  preserveSpellingPolicy: "bestEffort" | "chromatic";
}): FullScoreRepitchChangeV1[] | null {
  const lookup =
    input.pitchesByNoteId instanceof Map
      ? input.pitchesByNoteId
      : new Map(Object.entries(input.pitchesByNoteId));

  const changes: FullScoreRepitchChangeV1[] = [];
  for (const noteId of input.noteIds) {
    const current = lookup.get(String(noteId));
    if (!current) return null;
    const next =
      input.interval.type === "chromatic"
        ? transposePitchWithSpellingPolicy(
            current,
            input.interval.semitones,
            input.preserveSpellingPolicy
          )
        : transposePitchDiatonicSteps(
            current,
            input.interval.steps,
            input.interval.direction,
            input.preserveSpellingPolicy
          );
    if (!next) return null;
    changes.push({
      noteId: asNoteId(String(noteId)) as NoteId,
      pitch: next,
    });
  }
  return changes;
}

export type FullScoreSelectionTransposeInterval =
  | { type: "chromatic"; semitones: number }
  | { type: "diatonic"; steps: number; direction: "up" | "down" };
