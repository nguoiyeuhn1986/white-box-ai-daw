/**
 * Phase 2F.3G — Engraving metadata maps for Full Score system content hashing.
 * Voice, cross-staff placement, and explicit beam membership must invalidate
 * affected systems even when pitch/time/duration are unchanged.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";

export type SystemEngravingMetaMaps = {
  voiceIdByNoteId: Readonly<Record<string, string>>;
  displayStaffIdByNoteId: Readonly<Record<string, string>>;
  beamGroupIdByNoteId: Readonly<Record<string, string>>;
  /** Stem policy / beam stem direction that can change engraved geometry. */
  stemPolicyByNoteId: Readonly<Record<string, string>>;
};

export function emptySystemEngravingMetaMaps(): SystemEngravingMetaMaps {
  return {
    voiceIdByNoteId: {},
    displayStaffIdByNoteId: {},
    beamGroupIdByNoteId: {},
    stemPolicyByNoteId: {},
  };
}

/**
 * Project document voice / placement / beam state into per-note maps
 * for system content hashing. Safe for null/legacy documents.
 */
export function buildSystemEngravingMetaMaps(
  document:
    | Pick<
        OrchestralScoreDocument,
        "voiceRouting" | "crossStaffPlacements" | "crossStaffBeams"
      >
    | null
    | undefined
): SystemEngravingMetaMaps {
  if (!document) return emptySystemEngravingMetaMaps();

  const voiceRouting = document.voiceRouting ?? emptyVoiceRoutingState();
  const placements =
    document.crossStaffPlacements ?? emptyCrossStaffPlacementState();
  const beams = document.crossStaffBeams ?? emptyCrossStaffBeamState();

  const voiceIdByNoteId: Record<string, string> = {};
  for (const [noteId, assignment] of Object.entries(voiceRouting.assignments)) {
    voiceIdByNoteId[noteId] = String(assignment.voiceId);
  }

  const displayStaffIdByNoteId: Record<string, string> = {};
  for (const [noteId, placement] of Object.entries(placements.placements)) {
    displayStaffIdByNoteId[noteId] = String(placement.displayStaffId);
  }

  const beamGroupIdByNoteId: Record<string, string> = {};
  const stemPolicyByNoteId: Record<string, string> = {};
  for (const group of Object.values(beams.groups)) {
    const groupId = String(group.id);
    const stem = group.stemDirection;
    for (const noteId of group.noteIds) {
      const id = String(noteId);
      beamGroupIdByNoteId[id] = groupId;
      stemPolicyByNoteId[id] = stem;
    }
  }

  return {
    voiceIdByNoteId,
    displayStaffIdByNoteId,
    beamGroupIdByNoteId,
    stemPolicyByNoteId,
  };
}
