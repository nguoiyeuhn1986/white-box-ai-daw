/**
 * Phase 2F.4F — Mutate a single selected notation relation by id.
 * Does not alter note pitch/duration/voice content.
 */

import {
  cloneTieRelationState,
  type RelationPlacement,
  type TieRelationState,
} from "@/types/notationTie";
import {
  cloneSlurRelationState,
  type SlurRelationState,
} from "@/types/notationSlur";
import {
  cloneTupletGroupState,
  type TupletBracketDisplay,
  type TupletGroupState,
  type TupletNumberDisplay,
} from "@/types/notationTuplet";
import {
  cloneBeamOverrideState,
  type BeamOverrideState,
} from "@/types/beamOverride";
import type {
  NotationRelationType,
  SelectedNotationRelation,
} from "@/types/notationRelationHit";
import { formatTupletRatio } from "@/lib/notation/tupletRatios";

export type RelationMutationResult<T> = {
  state: T;
  changed: boolean;
};

export function removeTieRelationById(
  ties: TieRelationState,
  relationId: string
): RelationMutationResult<TieRelationState> {
  if (!(relationId in ties.ties)) {
    return { state: ties, changed: false };
  }
  const next = cloneTieRelationState(ties);
  delete next.ties[relationId];
  return { state: next, changed: true };
}

export function setTiePlacementById(
  ties: TieRelationState,
  relationId: string,
  placement: RelationPlacement
): RelationMutationResult<TieRelationState> {
  const tie = ties.ties[relationId];
  if (!tie || tie.placement === placement) {
    return { state: ties, changed: false };
  }
  const next = cloneTieRelationState(ties);
  next.ties[relationId] = { ...tie, placement };
  return { state: next, changed: true };
}

export function removeSlurRelationById(
  slurs: SlurRelationState,
  relationId: string
): RelationMutationResult<SlurRelationState> {
  if (!(relationId in slurs.slurs)) {
    return { state: slurs, changed: false };
  }
  const next = cloneSlurRelationState(slurs);
  delete next.slurs[relationId];
  return { state: next, changed: true };
}

export function setSlurPlacementById(
  slurs: SlurRelationState,
  relationId: string,
  placement: RelationPlacement
): RelationMutationResult<SlurRelationState> {
  const slur = slurs.slurs[relationId];
  if (!slur || slur.placement === placement) {
    return { state: slurs, changed: false };
  }
  const next = cloneSlurRelationState(slurs);
  next.slurs[relationId] = { ...slur, placement };
  return { state: next, changed: true };
}

export function removeTupletGroupById(
  tuplets: TupletGroupState,
  relationId: string
): RelationMutationResult<TupletGroupState> {
  if (!(relationId in tuplets.tuplets)) {
    return { state: tuplets, changed: false };
  }
  const next = cloneTupletGroupState(tuplets);
  delete next.tuplets[relationId];
  return { state: next, changed: true };
}

export function setTupletBracketById(
  tuplets: TupletGroupState,
  relationId: string,
  bracket: TupletBracketDisplay
): RelationMutationResult<TupletGroupState> {
  const tuplet = tuplets.tuplets[relationId];
  if (!tuplet || tuplet.bracket === bracket) {
    return { state: tuplets, changed: false };
  }
  const next = cloneTupletGroupState(tuplets);
  next.tuplets[relationId] = { ...tuplet, bracket };
  return { state: next, changed: true };
}

export function setTupletNumberDisplayById(
  tuplets: TupletGroupState,
  relationId: string,
  numberDisplay: TupletNumberDisplay
): RelationMutationResult<TupletGroupState> {
  const tuplet = tuplets.tuplets[relationId];
  if (!tuplet || tuplet.numberDisplay === numberDisplay) {
    return { state: tuplets, changed: false };
  }
  const next = cloneTupletGroupState(tuplets);
  next.tuplets[relationId] = { ...tuplet, numberDisplay };
  return { state: next, changed: true };
}

export function removeBeamOverrideById(
  beamOverrides: BeamOverrideState,
  relationId: string
): RelationMutationResult<BeamOverrideState> {
  if (!(relationId in beamOverrides.overrides)) {
    return { state: beamOverrides, changed: false };
  }
  const next = cloneBeamOverrideState(beamOverrides);
  delete next.overrides[relationId];
  return { state: next, changed: true };
}

export function describeSelectedRelation(
  selected: SelectedNotationRelation,
  document: {
    ties?: TieRelationState | null;
    slurs?: SlurRelationState | null;
    tuplets?: TupletGroupState | null;
    beamOverrides?: BeamOverrideState | null;
  } | null
): {
  relationType: NotationRelationType;
  relationId: string;
  title: string;
  placement?: RelationPlacement;
  ratio?: string;
  bracket?: TupletBracketDisplay;
  numberDisplay?: TupletNumberDisplay;
  beamMode?: "beam" | "break";
} | null {
  if (!document) return null;
  const { relationType, relationId } = selected;

  if (relationType === "tie") {
    const tie = document.ties?.ties[relationId];
    if (!tie) return null;
    return {
      relationType,
      relationId,
      title: "Tie",
      placement: tie.placement,
    };
  }
  if (relationType === "slur") {
    const slur = document.slurs?.slurs[relationId];
    if (!slur) return null;
    return {
      relationType,
      relationId,
      title: "Slur",
      placement: slur.placement,
    };
  }
  if (relationType === "tuplet") {
    const tuplet = document.tuplets?.tuplets[relationId];
    if (!tuplet) return null;
    return {
      relationType,
      relationId,
      title: "Tuplet",
      ratio: formatTupletRatio({
        actualNotes: tuplet.actualNotes,
        normalNotes: tuplet.normalNotes,
      }),
      bracket: tuplet.bracket,
      numberDisplay: tuplet.numberDisplay,
    };
  }
  const beam = document.beamOverrides?.overrides[relationId];
  if (!beam) return null;
  return {
    relationType,
    relationId,
    title: beam.mode === "break" ? "Beam break" : "Beam join",
    beamMode: beam.mode,
  };
}
