/**
 * Phase 3H.5 — Apply divisi structure plans to command-bus state.
 */

import {
  computeEngravingMetaFingerprint,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { pruneVoiceRoutingAssignments } from "@/lib/notation/voices/partVoiceAssignmentCommands";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import {
  normalizeArpeggioMarksAfterNoteDeletion,
  normalizeGlissandosAfterNoteDeletion,
  normalizeTremolosAfterNoteDeletion,
} from "@/lib/notation/performance";
import type { Note, Tracks } from "@/types/music";
import { emptyBeamOverrideState, pruneBeamOverrides } from "@/types/beamOverride";
import {
  emptyCrossStaffBeamState,
  pruneCrossStaffBeams,
} from "@/types/crossStaffBeam";
import {
  emptyCrossStaffPlacementState,
  pruneCrossStaffPlacements,
} from "@/types/crossStaffPlacement";
import {
  emptyExpressiveMarkState,
  pruneExpressiveMarksForNotes,
} from "@/types/expressiveMarks";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import {
  emptySlurRelationState,
  pruneSlurRelations,
} from "@/types/notationSlur";
import {
  emptyTieRelationState,
  pruneTieRelations,
} from "@/types/notationTie";
import {
  emptyTupletGroupState,
  pruneTupletGroups,
} from "@/types/notationTuplet";
import type { StaffId } from "@/types/orchestralScore";
import type { CreateDivisiStructurePlanDetails } from "./planCreateDivisiStructure";
import type { UpdateDivisiStructurePlanDetails } from "./planUpdateDivisiStructure";
import type { ReturnToUnisonPlanDetails } from "./planReturnToUnison";
import type { RemoveDivisiStructurePlanDetails } from "./planRemoveDivisiStructure";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";

function applyRoutingUpdates(
  noteRouting: CommandBusHistoryState["noteRouting"],
  updates: readonly { noteId: string; staffId: StaffId }[]
): CommandBusHistoryState["noteRouting"] {
  if (updates.length === 0) return noteRouting ?? emptyNoteRoutingState();
  const assignments = { ...(noteRouting?.assignments ?? {}) };
  for (const u of updates) {
    const existing = assignments[u.noteId];
    if (!existing) continue;
    assignments[u.noteId] = {
      ...existing,
      staffId: u.staffId,
      voiceId: existing.voiceId,
    };
  }
  return {
    ...(noteRouting ?? emptyNoteRoutingState()),
    assignments,
  };
}

function cloneTracks(tracks: Tracks): Tracks {
  return {
    strings: tracks.strings.map((n) => ({ ...n })),
    woodwinds: tracks.woodwinds.map((n) => ({ ...n })),
    brass: tracks.brass.map((n) => ({ ...n })),
    percussion: tracks.percussion.map((n) => ({ ...n })),
  };
}

function removeNotesById(tracks: Tracks, noteIds: ReadonlySet<string>): Tracks {
  const filter = (notes: Note[]) =>
    notes.filter((n) => !noteIds.has(String(n.id)));
  return {
    strings: filter(tracks.strings),
    woodwinds: filter(tracks.woodwinds),
    brass: filter(tracks.brass),
    percussion: filter(tracks.percussion),
  };
}

export function applyCreateDivisiStructurePlan(
  state: CommandBusHistoryState,
  details: CreateDivisiStructurePlanDetails
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  const noteRouting = applyRoutingUpdates(
    state.noteRouting,
    details.routingUpdates
  );
  const next: CommandBusHistoryState = {
    ...state,
    scoreTopology,
    noteRouting,
  };
  return {
    ...next,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
  };
}

export function applyUpdateDivisiStructurePlan(
  state: CommandBusHistoryState,
  details: UpdateDivisiStructurePlanDetails
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  const next: CommandBusHistoryState = {
    ...state,
    scoreTopology,
  };
  return {
    ...next,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
  };
}

export function applyReturnToUnisonPlan(
  state: CommandBusHistoryState,
  details: ReturnToUnisonPlanDetails
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  const noteRouting = applyRoutingUpdates(
    state.noteRouting,
    details.routingUpdates
  );
  const next: CommandBusHistoryState = {
    ...state,
    scoreTopology,
    noteRouting,
  };
  return {
    ...next,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
  };
}

export function applyRemoveDivisiStructurePlan(
  state: CommandBusHistoryState,
  details: RemoveDivisiStructurePlanDetails
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  let noteRouting = applyRoutingUpdates(
    state.noteRouting,
    details.routingUpdates
  );

  if (details.ownedNoteIds.length === 0) {
    // Also drop routing entries that still point at removed staves.
    const removed = new Set(details.removedStaffIds.map(String));
    const assignments = { ...(noteRouting.assignments ?? {}) };
    let changed = false;
    for (const id of Object.keys(assignments)) {
      const a = assignments[id];
      if (a && removed.has(String(a.staffId))) {
        delete assignments[id];
        changed = true;
      }
    }
    if (changed) {
      noteRouting = { ...noteRouting, assignments };
    }
    const next: CommandBusHistoryState = {
      ...state,
      scoreTopology,
      noteRouting,
    };
    return {
      ...next,
      engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
    };
  }

  const noteIdSet = new Set(details.ownedNoteIds.map(String));
  const tracks = removeNotesById(cloneTracks(state.tracks), noteIdSet);

  const ties = pruneTieRelations(
    state.ties ?? emptyTieRelationState(),
    [...noteIdSet]
  );
  const slurs = pruneSlurRelations(
    state.slurs ?? emptySlurRelationState(),
    [...noteIdSet]
  );
  const tuplets = pruneTupletGroups(
    state.tuplets ?? emptyTupletGroupState(),
    [...noteIdSet]
  );
  const beamOverrides = pruneBeamOverrides(
    state.beamOverrides ?? emptyBeamOverrideState(),
    [...noteIdSet]
  );
  const crossStaffBeams = pruneCrossStaffBeams(
    state.crossStaffBeams ?? emptyCrossStaffBeamState(),
    [...noteIdSet]
  );
  const crossStaffPlacements = pruneCrossStaffPlacements(
    state.crossStaffPlacements ?? emptyCrossStaffPlacementState(),
    [...noteIdSet]
  );
  const expressiveMarks = pruneExpressiveMarksForNotes(
    state.expressiveMarks ?? emptyExpressiveMarkState(),
    [...noteIdSet]
  );

  const beforePerf = state.performanceMarks ?? emptyPerformanceMarkState();
  const afterTremolo = normalizeTremolosAfterNoteDeletion(
    beforePerf,
    [...noteIdSet]
  );
  const afterArpeggio = normalizeArpeggioMarksAfterNoteDeletion(
    afterTremolo,
    [...noteIdSet],
    tracks,
    state.noteRouting
  );
  const performanceMarks = normalizeGlissandosAfterNoteDeletion(
    afterArpeggio,
    [...noteIdSet]
  );

  const voiceRouting = pruneVoiceRoutingAssignments(
    state.voiceRouting ?? emptyVoiceRoutingState(),
    [...noteIdSet]
  );

  const assignments = { ...(noteRouting.assignments ?? {}) };
  for (const id of noteIdSet) {
    delete assignments[id];
  }
  noteRouting = { ...noteRouting, assignments };

  const next: CommandBusHistoryState = {
    ...state,
    tracks,
    scoreTopology,
    noteRouting,
    voiceRouting,
    ties,
    slurs,
    tuplets,
    beamOverrides,
    crossStaffBeams,
    crossStaffPlacements,
    expressiveMarks,
    performanceMarks,
  };
  return {
    ...next,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
  };
}
