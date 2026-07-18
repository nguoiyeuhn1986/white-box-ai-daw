/**
 * Phase 3H.2 — Apply a planned REMOVE_INSTRUMENT_V1 to command-bus state.
 * Pure: returns a new state; never mutates inputs.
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
import type { RemoveInstrumentPlanDetails } from "./planRemoveInstrument";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";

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

function pruneNoteRouting(
  noteRouting: CommandBusHistoryState["noteRouting"],
  noteIds: ReadonlySet<string>,
  staffIds: ReadonlySet<string>
): CommandBusHistoryState["noteRouting"] {
  const assignments = { ...(noteRouting?.assignments ?? {}) };
  let changed = false;
  for (const id of Object.keys(assignments)) {
    const a = assignments[id];
    if (
      noteIds.has(id) ||
      (a && staffIds.has(String(a.staffId)))
    ) {
      delete assignments[id];
      changed = true;
    }
  }
  if (!changed) return noteRouting ?? emptyNoteRoutingState();
  return {
    ...(noteRouting ?? emptyNoteRoutingState()),
    assignments,
  };
}

/**
 * Apply remove plan. When ownedNoteIds is non-empty, deletes those notes and
 * runs canonical dependency cleanup. Unrelated instruments are untouched.
 */
export function applyRemoveInstrumentPlan(
  state: CommandBusHistoryState,
  details: RemoveInstrumentPlanDetails
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  const noteIdSet = new Set(details.ownedNoteIds.map(String));
  const staffIdSet = new Set(details.removedStaffIds.map(String));

  let tracks = state.tracks;
  let noteRouting = state.noteRouting;
  let voiceRouting = state.voiceRouting;
  let ties = state.ties;
  let slurs = state.slurs;
  let tuplets = state.tuplets;
  let beamOverrides = state.beamOverrides;
  let crossStaffBeams = state.crossStaffBeams;
  let crossStaffPlacements = state.crossStaffPlacements;
  let expressiveMarks = state.expressiveMarks;
  let performanceMarks = state.performanceMarks;

  if (noteIdSet.size > 0) {
    tracks = removeNotesById(cloneTracks(state.tracks), noteIdSet);

    const beforeTies = state.ties ?? emptyTieRelationState();
    ties = pruneTieRelations(beforeTies, [...noteIdSet]);

    const beforeSlurs = state.slurs ?? emptySlurRelationState();
    slurs = pruneSlurRelations(beforeSlurs, [...noteIdSet]);

    const beforeTuplets = state.tuplets ?? emptyTupletGroupState();
    tuplets = pruneTupletGroups(beforeTuplets, [...noteIdSet]);

    const beforeBeams = state.beamOverrides ?? emptyBeamOverrideState();
    beamOverrides = pruneBeamOverrides(beforeBeams, [...noteIdSet]);

    const beforeXBeams = state.crossStaffBeams ?? emptyCrossStaffBeamState();
    crossStaffBeams = pruneCrossStaffBeams(beforeXBeams, [...noteIdSet]);

    const beforePlacements =
      state.crossStaffPlacements ?? emptyCrossStaffPlacementState();
    crossStaffPlacements = pruneCrossStaffPlacements(beforePlacements, [
      ...noteIdSet,
    ]);

    const beforeExpressive =
      state.expressiveMarks ?? emptyExpressiveMarkState();
    expressiveMarks = pruneExpressiveMarksForNotes(beforeExpressive, [
      ...noteIdSet,
    ]);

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
    performanceMarks = normalizeGlissandosAfterNoteDeletion(
      afterArpeggio,
      [...noteIdSet]
    );

    voiceRouting = pruneVoiceRoutingAssignments(
      state.voiceRouting ?? emptyVoiceRoutingState(),
      [...noteIdSet]
    );
  }

  noteRouting = pruneNoteRouting(state.noteRouting, noteIdSet, staffIdSet);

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
