import type { NoteId, StaffId, VoiceId } from "@/types/orchestralScore";

export type NoteStaffAssignment = {
  noteId: NoteId;
  staffId: StaffId;
  voiceId?: VoiceId;
  origin: "explicit" | "heuristic";
  heuristicVersion?: number;
};

export const CURRENT_HEURISTIC_VERSION = 1;

export type NoteRoutingState = {
  assignments: Record<string, NoteStaffAssignment>;
  contentFingerprint: string;
  staleHeuristicNoteIds: NoteId[];
};

export function emptyNoteRoutingState(): NoteRoutingState {
  return {
    assignments: {},
    contentFingerprint: "",
    staleHeuristicNoteIds: [],
  };
}
