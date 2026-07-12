/**
 * Phase 2F.3F — Explicit cross-staff beam groups (canonical model).
 * Never inferred from pitch, staff crossing, or proximity.
 */

import type {
  InstrumentId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";

export type CrossStaffBeamGroupId = string & {
  readonly __brand: "CrossStaffBeamGroupId";
};

export type CrossStaffBeamStemDirection = "up" | "down" | "auto";

export type CrossStaffBeamOrigin = "explicit";

/**
 * Explicit beam membership spanning paired-staff display positions.
 * Voice ownership and home staff remain independent of engraving beams.
 */
export type CrossStaffBeamGroup = {
  id: CrossStaffBeamGroupId;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
  noteIds: NoteId[];
  homeStaffId: StaffId;
  stemDirection: CrossStaffBeamStemDirection;
  origin: CrossStaffBeamOrigin;
};

export type CrossStaffBeamState = {
  groups: Record<string, CrossStaffBeamGroup>;
};

export type CrossStaffBeamDiagnosticCode =
  | "CROSS_STAFF_BEAM_TOO_FEW_NOTES"
  | "CROSS_STAFF_BEAM_VOICE_MISMATCH"
  | "CROSS_STAFF_BEAM_INSTRUMENT_MISMATCH"
  | "CROSS_STAFF_BEAM_DURATION_UNSUPPORTED"
  | "CROSS_STAFF_BEAM_MEASURE_CONFLICT"
  | "CROSS_STAFF_BEAM_RENDER_UNSUPPORTED";

export type CrossStaffBeamDiagnostic = {
  code: CrossStaffBeamDiagnosticCode;
  noteId?: string;
  groupId?: string;
  message: string;
};

/** Explicit cross-staff beam groups are supported; automatic inference is not. */
export const CROSS_STAFF_BEAMS_SUPPORTED = true;

export function asCrossStaffBeamGroupId(id: string): CrossStaffBeamGroupId {
  return id as CrossStaffBeamGroupId;
}

export function emptyCrossStaffBeamState(): CrossStaffBeamState {
  return { groups: {} };
}

export function cloneCrossStaffBeamState(
  state: CrossStaffBeamState
): CrossStaffBeamState {
  const groups: Record<string, CrossStaffBeamGroup> = {};
  for (const [id, group] of Object.entries(state.groups)) {
    groups[id] = {
      ...group,
      noteIds: [...group.noteIds],
    };
  }
  return { groups };
}

/**
 * Drop beam groups that reference any of the given note IDs.
 * Also drops empty groups.
 */
export function pruneCrossStaffBeams(
  state: CrossStaffBeamState,
  noteIds: readonly string[]
): CrossStaffBeamState {
  if (noteIds.length === 0) return state;
  const remove = new Set(noteIds.map(String));
  let changed = false;
  const groups: Record<string, CrossStaffBeamGroup> = {};

  for (const [id, group] of Object.entries(state.groups)) {
    const remaining = group.noteIds.filter((noteId) => !remove.has(String(noteId)));
    if (remaining.length !== group.noteIds.length) {
      changed = true;
    }
    if (remaining.length < 2) {
      if (group.noteIds.length >= 2) changed = true;
      continue;
    }
    groups[id] = {
      ...group,
      noteIds: remaining,
    };
  }

  return changed ? { groups } : state;
}
