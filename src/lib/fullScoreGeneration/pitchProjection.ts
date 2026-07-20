/**
 * Phase 5.2 — Deterministic pitch projection for analysis.
 */

import type { CanonicalPitch } from "./types";

const STEP_TO_SEMITONE: Record<CanonicalPitch["step"], number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

/** Parse ABC-style spelling into concert canonical pitch. */
export function canonicalPitchFromSpelling(
  spelling: string,
  scoreKey?: string
): { pitch: CanonicalPitch; pitchClass: number; registerMidi: number } {
  const match = spelling.match(/^([A-G])(#|b|bb|##)?(\d+)$/);
  if (!match) {
    const fallback: CanonicalPitch = {
      domain: "concert",
      step: "C",
      octave: 4,
      alter: 0,
    };
    return { pitch: fallback, pitchClass: 0, registerMidi: 60 };
  }

  const step = match[1] as CanonicalPitch["step"];
  const accidental = match[2] ?? "";
  const octave = Number(match[3]);
  let alter = 0;
  if (accidental === "#") alter = 1;
  else if (accidental === "##") alter = 2;
  else if (accidental === "b") alter = -1;
  else if (accidental === "bb") alter = -2;

  const pitch: CanonicalPitch = Object.freeze({
    domain: "concert",
    step,
    octave,
    alter,
  });

  const semitone =
    ((STEP_TO_SEMITONE[step] + alter) % 12 + 12) % 12;
  const registerMidi = (octave + 1) * 12 + semitone;

  void scoreKey;
  return {
    pitch,
    pitchClass: semitone,
    registerMidi,
  };
}

export function applyKeyAwareSpelling(
  pitch: CanonicalPitch,
  spelling: string,
  scoreKey?: string
): string {
  void scoreKey;
  const alterSymbol =
    pitch.alter === 2
      ? "##"
      : pitch.alter === 1
        ? "#"
        : pitch.alter === -1
          ? "b"
          : pitch.alter === -2
            ? "bb"
            : "";
  const fromPitch = `${pitch.step}${alterSymbol}${pitch.octave}`;
  return spelling || fromPitch;
}
