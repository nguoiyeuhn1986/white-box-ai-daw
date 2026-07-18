/**
 * Phase 3H.4 — Apply REMOVE_AUXILIARY_STAFF_V1 plan.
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
  type ExpressiveMarkState,
  type StaffPositionAnchor,
} from "@/types/expressiveMarks";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  emptyPerformanceMarkState,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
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
import type { RemoveAuxiliaryStaffPlanDetails } from "./planRemoveAuxiliaryStaff";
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

function pruneNoteRoutingForStaff(
  noteRouting: CommandBusHistoryState["noteRouting"],
  noteIds: ReadonlySet<string>,
  staffId: string
): CommandBusHistoryState["noteRouting"] {
  const assignments = { ...(noteRouting?.assignments ?? {}) };
  let changed = false;
  for (const id of Object.keys(assignments)) {
    const a = assignments[id];
    if (noteIds.has(id) || (a && String(a.staffId) === staffId)) {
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

function remapAnchor(
  anchor: StaffPositionAnchor,
  fromStaffId: string,
  toStaffId: StaffId
): StaffPositionAnchor {
  if (String(anchor.staffId) !== fromStaffId) return anchor;
  return { ...anchor, staffId: toStaffId };
}

function remapStaffScopedMarks(
  state: CommandBusHistoryState,
  fromStaffId: string,
  toStaffId: StaffId
): {
  expressiveMarks: ExpressiveMarkState | undefined;
  performanceMarks: PerformanceMarkState | undefined;
} {
  let expressiveMarks = state.expressiveMarks;
  if (expressiveMarks) {
    const dynamics = { ...expressiveMarks.dynamics };
    const hairpins = { ...expressiveMarks.hairpins };
    const expressionTexts = { ...expressiveMarks.expressionTexts };
    let changed = false;
    for (const [id, dyn] of Object.entries(dynamics)) {
      if (String(dyn.anchor.staffId) === fromStaffId) {
        dynamics[id] = {
          ...dyn,
          anchor: remapAnchor(dyn.anchor, fromStaffId, toStaffId),
        };
        changed = true;
      }
    }
    for (const [id, hp] of Object.entries(hairpins)) {
      if (
        String(hp.staffId) === fromStaffId ||
        String(hp.start.staffId) === fromStaffId ||
        String(hp.end.staffId) === fromStaffId
      ) {
        hairpins[id] = {
          ...hp,
          staffId:
            String(hp.staffId) === fromStaffId ? toStaffId : hp.staffId,
          start: remapAnchor(hp.start, fromStaffId, toStaffId),
          end: remapAnchor(hp.end, fromStaffId, toStaffId),
        };
        changed = true;
      }
    }
    for (const [id, txt] of Object.entries(expressionTexts)) {
      if (String(txt.anchor.staffId) === fromStaffId) {
        expressionTexts[id] = {
          ...txt,
          anchor: remapAnchor(txt.anchor, fromStaffId, toStaffId),
        };
        changed = true;
      }
    }
    if (changed) {
      expressiveMarks = {
        ...expressiveMarks,
        dynamics,
        hairpins,
        expressionTexts,
      };
    }
  }

  let performanceMarks = state.performanceMarks;
  if (performanceMarks) {
    const pedals = { ...performanceMarks.pedals };
    const ottavas = { ...performanceMarks.ottavas };
    let changed = false;
    for (const [id, pedal] of Object.entries(pedals)) {
      if (
        String(pedal.staffId) === fromStaffId ||
        String(pedal.start.staffId) === fromStaffId ||
        String(pedal.end.staffId) === fromStaffId
      ) {
        pedals[id] = {
          ...pedal,
          staffId:
            String(pedal.staffId) === fromStaffId ? toStaffId : pedal.staffId,
          start: remapAnchor(pedal.start, fromStaffId, toStaffId),
          end: remapAnchor(pedal.end, fromStaffId, toStaffId),
          changeAnchors: pedal.changeAnchors?.map((a) =>
            remapAnchor(a, fromStaffId, toStaffId)
          ),
        };
        changed = true;
      }
    }
    for (const [id, ott] of Object.entries(ottavas)) {
      if (
        String(ott.staffId) === fromStaffId ||
        String(ott.start.staffId) === fromStaffId ||
        String(ott.end.staffId) === fromStaffId
      ) {
        ottavas[id] = {
          ...ott,
          staffId: String(ott.staffId) === fromStaffId ? toStaffId : ott.staffId,
          start: remapAnchor(ott.start, fromStaffId, toStaffId),
          end: remapAnchor(ott.end, fromStaffId, toStaffId),
        };
        changed = true;
      }
    }
    if (changed) {
      performanceMarks = {
        ...performanceMarks,
        pedals,
        ottavas,
      };
    }
  }

  return { expressiveMarks, performanceMarks };
}

function remapNoteRoutingStaff(
  noteRouting: CommandBusHistoryState["noteRouting"],
  noteIds: ReadonlySet<string>,
  toStaffId: StaffId
): CommandBusHistoryState["noteRouting"] {
  const assignments = { ...(noteRouting?.assignments ?? {}) };
  let changed = false;
  for (const id of noteIds) {
    const a = assignments[id];
    if (!a) continue;
    assignments[id] = {
      ...a,
      staffId: toStaffId,
      // Preserve voice identity when valid (unchanged).
      voiceId: a.voiceId,
    };
    changed = true;
  }
  if (!changed) return noteRouting ?? emptyNoteRoutingState();
  return {
    ...(noteRouting ?? emptyNoteRoutingState()),
    assignments,
  };
}

function pruneStaffScopedMarks(
  state: CommandBusHistoryState,
  staffId: string
): {
  expressiveMarks: ExpressiveMarkState | undefined;
  performanceMarks: PerformanceMarkState | undefined;
} {
  let expressiveMarks = state.expressiveMarks;
  if (expressiveMarks) {
    const dynamics = { ...expressiveMarks.dynamics };
    const hairpins = { ...expressiveMarks.hairpins };
    const expressionTexts = { ...expressiveMarks.expressionTexts };
    let changed = false;
    for (const id of Object.keys(dynamics)) {
      if (String(dynamics[id]?.anchor.staffId) === staffId) {
        delete dynamics[id];
        changed = true;
      }
    }
    for (const id of Object.keys(hairpins)) {
      const hp = hairpins[id];
      if (
        hp &&
        (String(hp.staffId) === staffId ||
          String(hp.start.staffId) === staffId ||
          String(hp.end.staffId) === staffId)
      ) {
        delete hairpins[id];
        changed = true;
      }
    }
    for (const id of Object.keys(expressionTexts)) {
      if (String(expressionTexts[id]?.anchor.staffId) === staffId) {
        delete expressionTexts[id];
        changed = true;
      }
    }
    if (changed) {
      expressiveMarks = {
        ...expressiveMarks,
        dynamics,
        hairpins,
        expressionTexts,
      };
    }
  }

  let performanceMarks = state.performanceMarks;
  if (performanceMarks) {
    const pedals = { ...performanceMarks.pedals };
    const ottavas = { ...performanceMarks.ottavas };
    let changed = false;
    for (const id of Object.keys(pedals)) {
      const pedal = pedals[id];
      if (
        pedal &&
        (String(pedal.staffId) === staffId ||
          String(pedal.start.staffId) === staffId ||
          String(pedal.end.staffId) === staffId)
      ) {
        delete pedals[id];
        changed = true;
      }
    }
    for (const id of Object.keys(ottavas)) {
      const ott = ottavas[id];
      if (
        ott &&
        (String(ott.staffId) === staffId ||
          String(ott.start.staffId) === staffId ||
          String(ott.end.staffId) === staffId)
      ) {
        delete ottavas[id];
        changed = true;
      }
    }
    if (changed) {
      performanceMarks = { ...performanceMarks, pedals, ottavas };
    }
  }

  return { expressiveMarks, performanceMarks };
}

export function applyRemoveAuxiliaryStaffPlan(
  state: CommandBusHistoryState,
  details: RemoveAuxiliaryStaffPlanDetails
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  const removedStaffKey = String(details.removedStaffId);

  if (details.contentPolicy === "requireEmpty") {
    const next: CommandBusHistoryState = {
      ...state,
      scoreTopology,
    };
    return {
      ...next,
      engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
    };
  }

  if (details.contentPolicy === "moveToStaff" && details.destinationStaffId) {
    const noteIdSet = new Set(details.remappedNoteIds.map(String));
    const noteRouting = remapNoteRoutingStaff(
      state.noteRouting,
      noteIdSet,
      details.destinationStaffId
    );
    const remapped = remapStaffScopedMarks(
      state,
      removedStaffKey,
      details.destinationStaffId
    );
    const next: CommandBusHistoryState = {
      ...state,
      scoreTopology,
      noteRouting,
      expressiveMarks: remapped.expressiveMarks,
      performanceMarks: remapped.performanceMarks,
    };
    return {
      ...next,
      engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
    };
  }

  // deleteContents
  const noteIdSet = new Set(details.ownedNoteIds.map(String));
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

    ties = pruneTieRelations(
      state.ties ?? emptyTieRelationState(),
      [...noteIdSet]
    );
    slurs = pruneSlurRelations(
      state.slurs ?? emptySlurRelationState(),
      [...noteIdSet]
    );
    tuplets = pruneTupletGroups(
      state.tuplets ?? emptyTupletGroupState(),
      [...noteIdSet]
    );
    beamOverrides = pruneBeamOverrides(
      state.beamOverrides ?? emptyBeamOverrideState(),
      [...noteIdSet]
    );
    crossStaffBeams = pruneCrossStaffBeams(
      state.crossStaffBeams ?? emptyCrossStaffBeamState(),
      [...noteIdSet]
    );
    crossStaffPlacements = pruneCrossStaffPlacements(
      state.crossStaffPlacements ?? emptyCrossStaffPlacementState(),
      [...noteIdSet]
    );
    expressiveMarks = pruneExpressiveMarksForNotes(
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
    performanceMarks = normalizeGlissandosAfterNoteDeletion(
      afterArpeggio,
      [...noteIdSet]
    );

    voiceRouting = pruneVoiceRoutingAssignments(
      state.voiceRouting ?? emptyVoiceRoutingState(),
      [...noteIdSet]
    );
  }

  noteRouting = pruneNoteRoutingForStaff(
    state.noteRouting,
    noteIdSet,
    removedStaffKey
  );

  const prunedMarks = pruneStaffScopedMarks(
    {
      ...state,
      expressiveMarks,
      performanceMarks,
    },
    removedStaffKey
  );
  expressiveMarks = prunedMarks.expressiveMarks;
  performanceMarks = prunedMarks.performanceMarks;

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
