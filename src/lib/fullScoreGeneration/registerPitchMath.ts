/**
 * Phase 5.4 — Concert pitch ↔ MIDI helpers (spelling-preserving octave shifts).
 */

import type { Transposition } from "@/types/orchestralScore";
import { writtenPitchFromConcert } from "@/lib/orchestralScore/transposition/pitchConvert";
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

export function canonicalPitchToMidi(pitch: CanonicalPitch): number {
  const semitone =
    ((STEP_TO_SEMITONE[pitch.step] + pitch.alter) % 12 + 12) % 12;
  return (pitch.octave + 1) * 12 + semitone;
}

/**
 * Octave displacement preserves step/alter; only octave changes.
 * No semitone-only spelling rewriting.
 */
export function displaceCanonicalPitchOctave(
  pitch: CanonicalPitch,
  octaveDisplacement: number
): CanonicalPitch {
  return Object.freeze({
    domain: "concert",
    step: pitch.step,
    alter: pitch.alter,
    octave: pitch.octave + octaveDisplacement,
  });
}

export function midiToCanonicalPitch(
  midi: number,
  template: CanonicalPitch
): CanonicalPitch {
  // Preserve spelling class of template; adjust octave to match midi pitch class.
  const targetPc = ((midi % 12) + 12) % 12;
  const templatePc =
    ((STEP_TO_SEMITONE[template.step] + template.alter) % 12 + 12) % 12;
  if (targetPc !== templatePc) {
    // Keep template spelling; octave from midi using template's pc offset
    const base = (midi - templatePc) / 12 - 1;
    return Object.freeze({
      domain: "concert",
      step: template.step,
      alter: template.alter,
      octave: Math.round(base),
    });
  }
  const octave = Math.floor(midi / 12) - 1;
  return Object.freeze({
    domain: "concert",
    step: template.step,
    alter: template.alter,
    octave,
  });
}

export function writtenCanonicalFromSounding(
  sounding: CanonicalPitch,
  transposition: Transposition
): { pitch: CanonicalPitch; midi: number } {
  const soundingMidi = canonicalPitchToMidi(sounding);
  const writtenMidi = writtenPitchFromConcert(soundingMidi, transposition);
  // Preserve step/alter; adjust octave for written midi vs sounding
  const octaveDelta = Math.round((writtenMidi - soundingMidi) / 12);
  const pitch = Object.freeze({
    domain: "concert" as const,
    step: sounding.step,
    alter: sounding.alter,
    octave: sounding.octave + octaveDelta,
  });
  return { pitch, midi: writtenMidi };
}

export function pitchClassOf(pitch: CanonicalPitch): number {
  return ((STEP_TO_SEMITONE[pitch.step] + pitch.alter) % 12 + 12) % 12;
}
