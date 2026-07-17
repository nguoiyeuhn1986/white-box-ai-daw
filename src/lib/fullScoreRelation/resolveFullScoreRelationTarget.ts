/**
 * Phase 3G.2 — Resolve Full Score tie/slur command targets from interaction state.
 */

import {
  deriveFullScoreCommandTarget,
  resolveNotesInFullScoreRange,
} from "@/lib/fullScoreInteraction";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { canonicalToPartNotationSelections } from "@/lib/notationSelection/converters";
import type { CanonicalNotationSelection } from "@/lib/notationSelection/types";
import {
  asNoteId,
  type InstrumentId,
  type NoteId,
} from "@/types/orchestralScore";
import type { Tracks } from "@/types/music";

export type FullScoreRelationTarget = {
  noteIds: NoteId[];
  instrumentId: InstrumentId | null;
  selectedRelation: {
    relationType: "tie" | "slur";
    relationId: string;
    instrumentId: InstrumentId;
  } | null;
};

function sortedUniqueNoteIds(ids: readonly string[]): NoteId[] {
  const seen = new Set<string>();
  const out: NoteId[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(asNoteId(id));
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return out;
}

function noteIdsFromInteraction(
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "rangeUniverse"
  >
): NoteId[] {
  const target = deriveFullScoreCommandTarget(
    interaction.selection,
    interaction.selection.mode === "none" ? null : undefined
  );
  if (
    interaction.selection.mode === "range" &&
    interaction.selection.range &&
    interaction.rangeUniverse
  ) {
    const rangeNotes = resolveNotesInFullScoreRange(
      interaction.selection.range,
      interaction.rangeUniverse
    );
    return sortedUniqueNoteIds(rangeNotes.map((n) => String(n.noteId)));
  }
  return target.noteIds;
}

function selectedRelationFromNotation(
  notationSelection: CanonicalNotationSelection | null
): FullScoreRelationTarget["selectedRelation"] {
  if (!notationSelection || notationSelection.type !== "relation") return null;
  if (
    notationSelection.relationType !== "tie" &&
    notationSelection.relationType !== "slur"
  ) {
    return null;
  }
  return {
    relationType: notationSelection.relationType,
    relationId: notationSelection.relationId,
    instrumentId: notationSelection.instrumentId,
  };
}

export function resolveFullScoreRelationTarget(
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse"
  >
): FullScoreRelationTarget {
  const noteIds = noteIdsFromInteraction(interaction);
  const commandTarget = deriveFullScoreCommandTarget(interaction.selection);
  const instrumentId =
    commandTarget.instrumentIds.length === 1
      ? commandTarget.instrumentIds[0]!
      : selectedRelationFromNotation(interaction.notationSelection)
        ?.instrumentId ?? null;

  return {
    noteIds,
    instrumentId,
    selectedRelation: selectedRelationFromNotation(
      interaction.notationSelection
    ),
  };
}

export function resolveFullScoreRelationTargetFromStore(input: {
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse"
  >;
  partSelectedNotationRelation: import("@/types/notationRelationHit").SelectedNotationRelation | null;
}): FullScoreRelationTarget {
  const fromInteraction = resolveFullScoreRelationTarget(input.interaction);
  if (fromInteraction.selectedRelation) return fromInteraction;

  const partRelation = input.partSelectedNotationRelation;
  if (
    partRelation &&
    (partRelation.relationType === "tie" ||
      partRelation.relationType === "slur")
  ) {
    return {
      ...fromInteraction,
      selectedRelation: {
        relationType: partRelation.relationType,
        relationId: partRelation.relationId,
        instrumentId: partRelation.instrumentId,
      },
    };
  }

  const canonical = canonicalToPartNotationSelections(
    input.interaction.notationSelection
  ).selectedNotationRelation;
  if (
    canonical &&
    (canonical.relationType === "tie" || canonical.relationType === "slur")
  ) {
    return {
      ...fromInteraction,
      selectedRelation: {
        relationType: canonical.relationType,
        relationId: canonical.relationId,
        instrumentId: canonical.instrumentId,
      },
    };
  }

  return fromInteraction;
}

export function tracksUnchanged(before: Tracks, after: Tracks): boolean {
  const serialize = (tracks: Tracks) =>
    JSON.stringify({
      strings: tracks.strings.map((n) => ({
        id: n.id,
        pitch: n.pitch,
        time: n.time,
        duration: n.duration,
        velocity: n.velocity,
      })),
      woodwinds: tracks.woodwinds.map((n) => ({
        id: n.id,
        pitch: n.pitch,
        time: n.time,
        duration: n.duration,
        velocity: n.velocity,
      })),
      brass: tracks.brass.map((n) => ({
        id: n.id,
        pitch: n.pitch,
        time: n.time,
        duration: n.duration,
        velocity: n.velocity,
      })),
      percussion: tracks.percussion.map((n) => ({
        id: n.id,
        pitch: n.pitch,
        time: n.time,
        duration: n.duration,
        velocity: n.velocity,
      })),
    });
  return serialize(before) === serialize(after);
}
