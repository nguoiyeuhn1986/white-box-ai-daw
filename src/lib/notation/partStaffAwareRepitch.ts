import type { Note } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { LegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  resolveStaffClefForPartNote,
  type PartNoteRoutingContext,
} from "@/lib/notation/legacyPartStaffLayout";

/**
 * Phase 2F.2D — pitch edits preserve physical staff identity.
 * Never rewrite NoteStaffAssignment / staffClef during normal re-pitch.
 */

export type PartNoteRepitchInput = {
  note: Note;
  nextPitch: string;
  noteRouting: NoteRoutingState;
};

export type PartNoteRepitchResult = {
  /** Pitch-only patch — never includes staffClef. */
  notePatch: Pick<Note, "pitch">;
  /** Unchanged routing reference (explicit + heuristic preserved). */
  noteRouting: NoteRoutingState;
};

/**
 * Build a pitch-only update. Does not auto-place, pitch-split, or touch routing.
 */
export function noteUpdatesForPartRepitch(
  input: PartNoteRepitchInput
): PartNoteRepitchResult {
  return {
    notePatch: { pitch: input.nextPitch },
    noteRouting: input.noteRouting,
  };
}

/**
 * True when display may still follow pitch-split (no sticky clef / assignment).
 * Assigned or staffClef-sticky notes never pitch-split on re-pitch.
 */
export function partNoteUsesPitchSplitDisplay(
  note: Pick<Note, "id" | "pitch" | "velocity" | "staffClef">,
  layout: LegacyPartStaffLayout,
  routingContext?: PartNoteRoutingContext | null
): boolean {
  if (!layout.isPaired) return false;
  if (note.staffClef) return false;
  const assignment = routingContext?.routing.assignments[note.id];
  if (assignment) return false;
  return true;
}

/**
 * Resolve display clef after a pitch change without mutating assignment.
 * Assigned / sticky notes keep their staff even when crossing middle C.
 */
export function resolveClefAfterPartRepitch(
  note: Note,
  nextPitch: string,
  layout: LegacyPartStaffLayout,
  routingContext?: PartNoteRoutingContext | null
): ReturnType<typeof resolveStaffClefForPartNote> {
  return resolveStaffClefForPartNote(
    { ...note, pitch: nextPitch },
    layout,
    routingContext
  );
}
