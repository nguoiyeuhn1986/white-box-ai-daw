import type { Note } from "@/types/music";
import type { StaffId } from "@/types/orchestralScore";
import type { LegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  resolveStaffClefForPartNote,
  type PartNoteRoutingContext,
} from "@/lib/notation/legacyPartStaffLayout";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { notesInMeasure, type StaffHit } from "@/lib/notationUtils";
import { parsePitch } from "@/lib/pitchUtils";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";

/**
 * Phase 2F.2D — staff-aware Current Part note hit testing.
 * Lower-staff hits must not select upper-staff notes (and vice versa).
 */

export type PartHitDocument = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings"
>;

export function staffIndexForPartNote(
  note: Note,
  layout: LegacyPartStaffLayout,
  routingContext?: PartNoteRoutingContext | null
): number {
  if (routingContext) {
    const assignment = routingContext.routing.assignments[note.id];
    if (assignment) {
      const staff = routingContext.document.staves.find(
        (slot) => slot.id === assignment.staffId
      );
      if (staff) return staff.staffIndex;
    }
  }
  const clef = resolveStaffClefForPartNote(note, layout, routingContext);
  return layout.staves.find((slot) => slot.clef === clef)?.staffIndex ?? 0;
}

export function findPartNoteAtStaffHit(
  notes: Note[],
  hit: StaffHit,
  measureBeats: number,
  layout: LegacyPartStaffLayout,
  routingContext?: PartNoteRoutingContext | null
): Note | undefined {
  const hitIndex = hit.staffIndex;
  const candidates = notesInMeasure(notes, hit.measure, measureBeats).filter(
    (note) => {
      if (note.velocity === 0) return false;
      const noteIndex = staffIndexForPartNote(note, layout, routingContext);
      if (hitIndex !== undefined && noteIndex !== hitIndex) return false;
      return (
        resolveStaffClefForPartNote(note, layout, routingContext) === hit.clef
      );
    }
  );
  if (candidates.length === 0) return undefined;
  return candidates.reduce((closest, note) =>
    Math.abs(parsePitch(note.pitch) - parsePitch(hit.pitch)) <
    Math.abs(parsePitch(closest.pitch) - parsePitch(hit.pitch))
      ? note
      : closest
  );
}

/** Attach noteId onto a staff hit after resolving the note under the pointer. */
export function enrichStaffHitWithNote(
  hit: StaffHit,
  note: Note | undefined
): StaffHit {
  if (!note) return { ...hit, noteId: undefined };
  return { ...hit, noteId: note.id };
}

export function resolveStaffIdForPartSlot(
  document: PartHitDocument | null | undefined,
  instrumentId: string,
  staffIndex: number
): StaffId | undefined {
  if (!document) return undefined;
  return findStaffForLegacyInstrument(document, instrumentId, staffIndex);
}
