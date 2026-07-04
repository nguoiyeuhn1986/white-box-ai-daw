import type { Transposition } from "@/types/orchestralScore";

export function concertPitchFromWritten(
  writtenMidi: number,
  t: Transposition
): number {
  return writtenMidi + t.chromaticSemitones;
}

export function writtenPitchFromConcert(
  concertMidi: number,
  t: Transposition
): number {
  return concertMidi - t.chromaticSemitones;
}
