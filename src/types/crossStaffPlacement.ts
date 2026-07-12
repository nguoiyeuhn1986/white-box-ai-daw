/**
 * Phase 2F.3E — Explicit cross-staff display placement.
 * Separate from voice ownership (voiceId / homeStaffId) and baseline noteRouting.
 */

import type { NoteId, StaffId, VoiceId } from "@/types/orchestralScore";

export type CrossStaffPlacementOrigin = "explicit";

/**
 * Sticky visual placement for a note on a paired-staff instrument.
 * Does not change rhythmic voice identity or voice home staff.
 */
export type CrossStaffPlacement = {
  noteId: NoteId;
  voiceId: VoiceId;
  homeStaffId: StaffId;
  displayStaffId: StaffId;
  origin: CrossStaffPlacementOrigin;
};

export type CrossStaffPlacementState = {
  placements: Record<string, CrossStaffPlacement>;
};

export type CrossStaffPlacementDiagnosticCode =
  | "CROSS_STAFF_UNSUPPORTED_INSTRUMENT"
  | "CROSS_STAFF_TARGET_INVALID"
  | "CROSS_STAFF_HOME_STAFF_MISSING"
  | "CROSS_STAFF_VOICE_MISMATCH"
  | "CROSS_STAFF_PLACEMENT_ALREADY_APPLIED";

export type CrossStaffPlacementDiagnostic = {
  code: CrossStaffPlacementDiagnosticCode;
  noteId?: string;
  message: string;
};

export function emptyCrossStaffPlacementState(): CrossStaffPlacementState {
  return { placements: {} };
}

export function cloneCrossStaffPlacementState(
  state: CrossStaffPlacementState
): CrossStaffPlacementState {
  const placements: Record<string, CrossStaffPlacement> = {};
  for (const [noteId, placement] of Object.entries(state.placements)) {
    placements[noteId] = { ...placement };
  }
  return { placements };
}

export function pruneCrossStaffPlacements(
  state: CrossStaffPlacementState,
  noteIds: readonly string[]
): CrossStaffPlacementState {
  if (noteIds.length === 0) return state;
  const remove = new Set(noteIds.map(String));
  let changed = false;
  const placements: Record<string, CrossStaffPlacement> = {};
  for (const [noteId, placement] of Object.entries(state.placements)) {
    if (remove.has(noteId)) {
      changed = true;
      continue;
    }
    placements[noteId] = { ...placement };
  }
  return changed ? { placements } : state;
}
