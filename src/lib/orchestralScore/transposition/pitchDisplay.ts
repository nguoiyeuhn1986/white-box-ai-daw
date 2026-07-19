/**
 * Phase 4.2 — Spelling-aware concert ↔ written pitch projection.
 *
 * Uses both chromaticSemitones and diatonicSteps from Transposition.
 * Never mutates stored notes; returns null when spelling is unsupported.
 */

import type { Transposition } from "@/types/orchestralScore";
import { pitchToMidi } from "@/lib/pitchUtils";
import {
  concertPitchFromWritten,
  writtenPitchFromConcert,
} from "@/lib/orchestralScore/transposition/pitchConvert";

const DIATONIC_STEPS = ["C", "D", "E", "F", "G", "A", "B"] as const;
type DiatonicStep = (typeof DIATONIC_STEPS)[number];

const PITCH_RE = /^([A-G])(bb|b|#|##)?(-?\d+)$/i;

export type ParsedPitchSpelling = {
  step: DiatonicStep;
  accidental: "" | "b" | "bb" | "#" | "##";
  octave: number;
};

export function parsePitchSpelling(pitch: string): ParsedPitchSpelling | null {
  const match = pitch.trim().match(PITCH_RE);
  if (!match) return null;
  const step = match[1]!.toUpperCase() as DiatonicStep;
  if (!DIATONIC_STEPS.includes(step)) return null;
  const accRaw = (match[2] ?? "").toLowerCase();
  const octave = Number(match[3]);
  if (!Number.isInteger(octave) || octave < -1 || octave > 9) return null;
  let accidental: ParsedPitchSpelling["accidental"] = "";
  if (accRaw === "b" || accRaw === "bb" || accRaw === "#" || accRaw === "##") {
    accidental = accRaw;
  } else if (accRaw !== "") {
    return null;
  }
  return { step, accidental, octave };
}

export function formatPitchSpelling(parts: ParsedPitchSpelling): string {
  return `${parts.step}${parts.accidental}${parts.octave}`;
}

function shiftLetter(
  step: DiatonicStep,
  octave: number,
  diatonicDelta: number
): { step: DiatonicStep; octave: number } {
  const start = DIATONIC_STEPS.indexOf(step);
  const absolute = start + diatonicDelta;
  const stepIndex = ((absolute % 7) + 7) % 7;
  const octaveDelta = Math.floor(absolute / 7);
  return {
    step: DIATONIC_STEPS[stepIndex]!,
    octave: octave + octaveDelta,
  };
}

function accidentalFromSemitoneOffset(
  offset: number
): ParsedPitchSpelling["accidental"] | null {
  switch (offset) {
    case -2:
      return "bb";
    case -1:
      return "b";
    case 0:
      return "";
    case 1:
      return "#";
    case 2:
      return "##";
    default:
      return null;
  }
}

function naturalMidi(step: DiatonicStep, octave: number): number {
  return pitchToMidi(`${step}${octave}`);
}

/**
 * Project stored concert pitch → written display pitch.
 * Letter moves by `-diatonicSteps`; accidental resolves to target MIDI.
 */
export function writtenPitchStringFromConcert(
  concertPitch: string,
  transposition: Transposition
): string | null {
  const parsed = parsePitchSpelling(concertPitch);
  if (!parsed) return null;
  const concertMidi = pitchToMidi(formatPitchSpelling(parsed));
  if (!Number.isFinite(concertMidi)) return null;
  const writtenMidi = writtenPitchFromConcert(concertMidi, transposition);
  const letter = shiftLetter(
    parsed.step,
    parsed.octave,
    -transposition.diatonicSteps
  );
  const needed = writtenMidi - naturalMidi(letter.step, letter.octave);
  const accidental = accidentalFromSemitoneOffset(needed);
  if (accidental === null) return null;
  return formatPitchSpelling({
    step: letter.step,
    accidental,
    octave: letter.octave,
  });
}

/**
 * Inverse-project a written (entered/displayed) pitch → concert storage pitch.
 */
export function concertPitchStringFromWritten(
  writtenPitch: string,
  transposition: Transposition
): string | null {
  const parsed = parsePitchSpelling(writtenPitch);
  if (!parsed) return null;
  const writtenMidi = pitchToMidi(formatPitchSpelling(parsed));
  if (!Number.isFinite(writtenMidi)) return null;
  const concertMidi = concertPitchFromWritten(writtenMidi, transposition);
  const letter = shiftLetter(
    parsed.step,
    parsed.octave,
    transposition.diatonicSteps
  );
  const needed = concertMidi - naturalMidi(letter.step, letter.octave);
  const accidental = accidentalFromSemitoneOffset(needed);
  if (accidental === null) return null;
  return formatPitchSpelling({
    step: letter.step,
    accidental,
    octave: letter.octave,
  });
}

/**
 * Display pitch for the active mode. Concert mode returns the stored string.
 */
export function displayPitchFromConcert(
  concertPitch: string,
  transposition: Transposition,
  pitchMode: "concert" | "written" | "transposed"
): string | null {
  if (pitchMode === "concert") return concertPitch;
  return writtenPitchStringFromConcert(concertPitch, transposition);
}

/**
 * Storage pitch from a user-entered pitch under the active mode.
 */
export function concertPitchFromDisplayInput(
  displayedPitch: string,
  transposition: Transposition,
  pitchMode: "concert" | "written" | "transposed"
): string | null {
  if (pitchMode === "concert") {
    const parsed = parsePitchSpelling(displayedPitch);
    return parsed ? formatPitchSpelling(parsed) : null;
  }
  return concertPitchStringFromWritten(displayedPitch, transposition);
}
