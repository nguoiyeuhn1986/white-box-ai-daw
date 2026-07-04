import { parsePitch } from "@/lib/pitchUtils";
import type { Note, TrackFamily, Tracks, ValidationIssue } from "@/types/music";

export interface Tessitura {
  instrument: string;
  min: string;
  max: string;
  family: TrackFamily;
}

export const INSTRUMENT_TESSITURA: Tessitura[] = [
  { instrument: "violin", min: "G3", max: "E7", family: "strings" },
  { instrument: "viola", min: "C3", max: "A6", family: "strings" },
  { instrument: "cello", min: "C2", max: "A5", family: "strings" },
  { instrument: "contrabass", min: "E1", max: "G4", family: "strings" },
  { instrument: "flute", min: "C4", max: "C7", family: "woodwinds" },
  { instrument: "oboe", min: "Bb3", max: "A6", family: "woodwinds" },
  { instrument: "clarinet", min: "D3", max: "Bb6", family: "woodwinds" },
  { instrument: "bassoon", min: "Bb1", max: "Eb5", family: "woodwinds" },
  { instrument: "trumpet", min: "F#3", max: "C6", family: "brass" },
  { instrument: "horn", min: "B1", max: "F5", family: "brass" },
  { instrument: "trombone", min: "E2", max: "B4", family: "brass" },
  { instrument: "timpani", min: "D2", max: "C4", family: "percussion" },
  { instrument: "cymbal", min: "C2", max: "C5", family: "percussion" },
  { instrument: "piano", min: "A0", max: "C8", family: "strings" },
];

function findTessitura(instrument: string): Tessitura | undefined {
  const lower = instrument.toLowerCase();
  return INSTRUMENT_TESSITURA.find(
    (t) => lower.includes(t.instrument) || t.instrument.includes(lower)
  );
}

function validateNote(
  note: Note,
  track: TrackFamily
): ValidationIssue | null {
  const tess = findTessitura(note.instrument);
  if (!tess) return null;

  const midi = parsePitch(note.pitch);
  const minMidi = parsePitch(tess.min);
  const maxMidi = parsePitch(tess.max);

  if (midi < minMidi) {
    return {
      noteId: note.id,
      track,
      message: `${note.instrument}: ${note.pitch} quá thấp (tối thiểu ${tess.min})`,
      suggestion: tess.min,
    };
  }
  if (midi > maxMidi) {
    return {
      noteId: note.id,
      track,
      message: `${note.instrument}: ${note.pitch} quá cao (tối đa ${tess.max})`,
      suggestion: tess.max,
    };
  }
  return null;
}

export function validateOrchestration(tracks: Tracks): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const family of Object.keys(tracks) as TrackFamily[]) {
    for (const note of tracks[family]) {
      const issue = validateNote(note, family);
      if (issue) issues.push(issue);
    }
  }

  return issues;
}

export function suggestFix(issue: ValidationIssue): string {
  return issue.suggestion ?? "C4";
}

export function isNoteInvalid(
  noteId: string,
  issues: ValidationIssue[]
): boolean {
  return issues.some((i) => i.noteId === noteId);
}
