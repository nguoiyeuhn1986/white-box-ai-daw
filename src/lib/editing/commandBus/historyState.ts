/**
 * Phase 3A.4 — Command-bus history state compatible with NotationHistorySnapshot.
 *
 * Mirrors the store snapshot surface without depending on Zustand.
 * systemEngravingMeta is derived; we fingerprint its source fields for restore tests.
 */

import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyTracks } from "@/types/music";
import { asEditRevision, type EditRevision } from "./ids";

export type CommandBusHistoryState = NotationHistorySnapshot & {
  editRevision: EditRevision;
  /**
   * Deterministic fingerprint of fields that feed systemEngravingMeta.
   * Restored with routing / relation / mark slices — never re-inferred on undo/redo.
   */
  engravingMetaFingerprint: string;
};

export function computeEngravingMetaFingerprint(
  snapshot: NotationHistorySnapshot
): string {
  return JSON.stringify({
    voiceRouting: snapshot.voiceRouting ?? null,
    crossStaffPlacements: snapshot.crossStaffPlacements ?? null,
    crossStaffBeams: snapshot.crossStaffBeams ?? null,
    ties: snapshot.ties ?? null,
    slurs: snapshot.slurs ?? null,
    tuplets: snapshot.tuplets ?? null,
    beamOverrides: snapshot.beamOverrides ?? null,
    expressiveMarks: snapshot.expressiveMarks ?? null,
    performanceMarks: snapshot.performanceMarks ?? null,
  });
}

export function toNotationHistorySnapshot(
  state: CommandBusHistoryState
): NotationHistorySnapshot {
  const snapshot: NotationHistorySnapshot = {
    tracks: state.tracks,
    scoreEvents: state.scoreEvents,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting,
    crossStaffPlacements: state.crossStaffPlacements,
    crossStaffBeams: state.crossStaffBeams,
    ties: state.ties,
    slurs: state.slurs,
    tuplets: state.tuplets,
    beamOverrides: state.beamOverrides,
    expressiveMarks: state.expressiveMarks,
    performanceMarks: state.performanceMarks,
  };
  if (state.timeline !== undefined) {
    snapshot.timeline = state.timeline;
  }
  if (state.scoreTopology !== undefined) {
    snapshot.scoreTopology = state.scoreTopology;
  }
  if (state.barNumberPolicy !== undefined) {
    snapshot.barNumberPolicy = state.barNumberPolicy;
  }
  if (state.layoutProfiles !== undefined) {
    snapshot.layoutProfiles = state.layoutProfiles;
  }
  if (state.engravingDirectives !== undefined) {
    snapshot.engravingDirectives = state.engravingDirectives;
  }
  if (state.pageTemplates !== undefined) {
    snapshot.pageTemplates = state.pageTemplates;
  }
  if (state.appliedGenerationProvenance !== undefined) {
    snapshot.appliedGenerationProvenance = state.appliedGenerationProvenance;
  }
  return snapshot;
}

export function cloneNotationHistorySnapshot(
  snapshot: NotationHistorySnapshot
): NotationHistorySnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as NotationHistorySnapshot;
}

export function createEmptyCommandBusHistoryState(
  revision: EditRevision = asEditRevision(0)
): CommandBusHistoryState {
  const base: NotationHistorySnapshot = {
    tracks: emptyTracks(),
    scoreEvents: {
      tempoEvents: [...EMPTY_SCORE_EVENTS.tempoEvents],
      keySignatureEvents: [...EMPTY_SCORE_EVENTS.keySignatureEvents],
      timeSignatureEvents: [...EMPTY_SCORE_EVENTS.timeSignatureEvents],
      clefEvents: [...EMPTY_SCORE_EVENTS.clefEvents],
      rehearsalMarkEvents: [...EMPTY_SCORE_EVENTS.rehearsalMarkEvents],
    },
    noteRouting: emptyNoteRoutingState(),
    voiceRouting: emptyVoiceRoutingState(),
    crossStaffPlacements: emptyCrossStaffPlacementState(),
    crossStaffBeams: emptyCrossStaffBeamState(),
    ties: emptyTieRelationState(),
    slurs: emptySlurRelationState(),
    tuplets: emptyTupletGroupState(),
    beamOverrides: emptyBeamOverrideState(),
    expressiveMarks: emptyExpressiveMarkState(),
    performanceMarks: emptyPerformanceMarkState(),
  };
  return {
    ...cloneNotationHistorySnapshot(base),
    editRevision: revision,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(base),
  };
}

export function withCommandBusHistoryFields(
  snapshot: NotationHistorySnapshot,
  editRevision: EditRevision
): CommandBusHistoryState {
  const cloned = cloneNotationHistorySnapshot(snapshot);
  return {
    ...cloned,
    editRevision,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(cloned),
  };
}

export function snapshotsEqual(
  a: NotationHistorySnapshot,
  b: NotationHistorySnapshot
): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function isValidNotationHistorySnapshot(
  value: unknown
): value is NotationHistorySnapshot {
  if (!value || typeof value !== "object") return false;
  const s = value as NotationHistorySnapshot;
  return (
    typeof s.tracks === "object" &&
    s.tracks !== null &&
    typeof s.scoreEvents === "object" &&
    s.scoreEvents !== null &&
    typeof s.noteRouting === "object" &&
    s.noteRouting !== null
  );
}

export function nextEditRevision(current: EditRevision): EditRevision {
  return asEditRevision(Number(current) + 1);
}
