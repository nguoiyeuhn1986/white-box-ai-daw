/**
 * Phase 2F.3E — Resolve engraved display staff vs voice home / baseline routing.
 */

import type { Note } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  OrchestralScoreDocument,
  StaffId,
} from "@/types/orchestralScore";
import { asStaffId } from "@/types/orchestralScore";
import type {
  CrossStaffPlacementState,
} from "@/types/crossStaffPlacement";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";

export type ResolveDisplayStaffForNoteInput = {
  note: Note;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
  noteRouting: NoteRoutingState;
  crossStaffPlacements?: CrossStaffPlacementState | null;
};

export type ResolvedDisplayStaff = {
  staffId: StaffId;
  /** True when an explicit CrossStaffPlacement supplied the staff. */
  fromPlacement: boolean;
  /** Baseline staff from NoteStaffAssignment / heuristics (not display override). */
  baselineStaffId: StaffId | undefined;
};

/**
 * Baseline physical staff — NoteStaffAssignment / heuristics.
 * Unaffected by cross-staff display overrides.
 */
export function resolveBaselineStaffForNote(
  note: Note,
  document: ResolveDisplayStaffForNoteInput["document"],
  noteRouting: NoteRoutingState
): StaffId | undefined {
  return resolveStaffForNote(note, document, noteRouting);
}

/**
 * Engraved display staff: explicit CrossStaffPlacement wins, else baseline.
 */
export function resolveDisplayStaffForNote(
  input: ResolveDisplayStaffForNoteInput
): ResolvedDisplayStaff {
  const baselineStaffId = resolveBaselineStaffForNote(
    input.note,
    input.document,
    input.noteRouting
  );
  const placements =
    input.crossStaffPlacements ?? emptyCrossStaffPlacementState();
  const placement = placements.placements[input.note.id];
  if (placement) {
    return {
      staffId: asStaffId(String(placement.displayStaffId)),
      fromPlacement: true,
      baselineStaffId,
    };
  }
  return {
    staffId: baselineStaffId
      ? asStaffId(String(baselineStaffId))
      : asStaffId("unresolved-staff"),
    fromPlacement: false,
    baselineStaffId,
  };
}
