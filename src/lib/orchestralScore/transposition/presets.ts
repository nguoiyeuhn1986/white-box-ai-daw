import type { Transposition } from "@/types/orchestralScore";

export const CONCERT_TRANSPOSITION: Transposition = {
  direction: "writtenToConcert",
  chromaticSemitones: 0,
  diatonicSteps: 0,
  displayName: "Concert",
  keySignatureFifthsOffset: 0,
};

export const BB_CLARINET_TRANSPOSITION: Transposition = {
  direction: "writtenToConcert",
  chromaticSemitones: -2,
  diatonicSteps: -1,
  displayName: "Clarinet in Bb",
  keySignatureFifthsOffset: 2,
};

export const BB_TRUMPET_TRANSPOSITION: Transposition = {
  direction: "writtenToConcert",
  chromaticSemitones: -2,
  diatonicSteps: -1,
  displayName: "Trumpet in Bb",
  keySignatureFifthsOffset: 2,
};

export const HORN_IN_F_TRANSPOSITION: Transposition = {
  direction: "writtenToConcert",
  chromaticSemitones: -7,
  diatonicSteps: -4,
  displayName: "Horn in F",
  keySignatureFifthsOffset: 1,
};

export const PICCOLO_TRANSPOSITION: Transposition = {
  direction: "writtenToConcert",
  chromaticSemitones: 12,
  diatonicSteps: 7,
  displayName: "Piccolo",
  keySignatureFifthsOffset: 0,
  displayOctaveShift: 1,
};

export const CONTRABASS_TRANSPOSITION: Transposition = {
  direction: "writtenToConcert",
  chromaticSemitones: -12,
  diatonicSteps: -7,
  displayName: "Contrabass",
  keySignatureFifthsOffset: 0,
  displayOctaveShift: -1,
};

export const BASS_CLARINET_TRANSPOSITION: Transposition = {
  direction: "writtenToConcert",
  chromaticSemitones: -14,
  diatonicSteps: -8,
  displayName: "Bass Clarinet in Bb",
  keySignatureFifthsOffset: 2,
  displayOctaveShift: -1,
};

export const ENGLISH_HORN_TRANSPOSITION: Transposition = {
  direction: "writtenToConcert",
  chromaticSemitones: -7,
  diatonicSteps: -4,
  displayName: "English Horn",
  keySignatureFifthsOffset: 1,
};

export const TRANSPOSITION_BY_TEMPLATE: Record<string, Transposition> = {
  clarinet: BB_CLARINET_TRANSPOSITION,
  clarinet2: BB_CLARINET_TRANSPOSITION,
  bass_clarinet: BASS_CLARINET_TRANSPOSITION,
  trumpet: BB_TRUMPET_TRANSPOSITION,
  trumpet2: BB_TRUMPET_TRANSPOSITION,
  horn: HORN_IN_F_TRANSPOSITION,
  english_horn: ENGLISH_HORN_TRANSPOSITION,
  piccolo: PICCOLO_TRANSPOSITION,
  contrabass: CONTRABASS_TRANSPOSITION,
};

export function transpositionForTemplateKey(
  templateKey: string
): Transposition | undefined {
  return TRANSPOSITION_BY_TEMPLATE[templateKey];
}
