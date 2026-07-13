/**
 * Phase 2F.4B — Pure tie render preparation / fragmentation.
 * Resolves endpoints by note ID; never stores SVG coordinates.
 */

import type { StaveNote } from "vexflow";
import type {
  RelationPlacement,
  TieRelation,
  TieRelationDiagnostic,
} from "@/types/notationTie";
import type { VoiceId } from "@/types/orchestralScore";

export type PreparedTieRelation = {
  tieId: string;
  voiceId: VoiceId;
  fromNoteId: string;
  toNoteId: string;
  placement: RelationPlacement;
  fromMeasureIndex: number | null;
  toMeasureIndex: number | null;
};

export type TieRenderFragmentKind = "full" | "start" | "end";

export type TieRenderFragment = {
  tieId: string;
  voiceId: VoiceId;
  placement: RelationPlacement;
  kind: TieRenderFragmentKind;
  fromNoteId: string;
  toNoteId: string;
  /** Present when the from endpoint is mounted in this paint. */
  firstNoteId: string | null;
  /** Present when the to endpoint is mounted in this paint. */
  lastNoteId: string | null;
};

/**
 * Build render fragments for a tie given which note IDs are currently mounted.
 * Canonical relation is preserved even when a fragment is partial or empty.
 */
export function segmentTieForMountedNotes(
  tie: Pick<
    TieRelation,
    "id" | "voiceId" | "fromNoteId" | "toNoteId" | "placement"
  >,
  mountedNoteIds: ReadonlySet<string>
): {
  fragment: TieRenderFragment | null;
  diagnostic: TieRelationDiagnostic | null;
} {
  const fromId = String(tie.fromNoteId);
  const toId = String(tie.toNoteId);
  const hasFrom = mountedNoteIds.has(fromId);
  const hasTo = mountedNoteIds.has(toId);

  if (hasFrom && hasTo) {
    return {
      fragment: {
        tieId: String(tie.id),
        voiceId: tie.voiceId,
        placement: tie.placement,
        kind: "full",
        fromNoteId: fromId,
        toNoteId: toId,
        firstNoteId: fromId,
        lastNoteId: toId,
      },
      diagnostic: null,
    };
  }

  if (hasFrom && !hasTo) {
    return {
      fragment: {
        tieId: String(tie.id),
        voiceId: tie.voiceId,
        placement: tie.placement,
        kind: "start",
        fromNoteId: fromId,
        toNoteId: toId,
        firstNoteId: fromId,
        lastNoteId: null,
      },
      diagnostic: null,
    };
  }

  if (!hasFrom && hasTo) {
    return {
      fragment: {
        tieId: String(tie.id),
        voiceId: tie.voiceId,
        placement: tie.placement,
        kind: "end",
        fromNoteId: fromId,
        toNoteId: toId,
        firstNoteId: null,
        lastNoteId: toId,
      },
      diagnostic: null,
    };
  }

  return {
    fragment: null,
    diagnostic: {
      code: "TIE_RENDER_ENDPOINT_UNAVAILABLE",
      tieId: String(tie.id),
      message: `Tie ${String(tie.id)} endpoints are not mounted in this paint`,
    },
  };
}

export function pitchIndexOnStaveNote(
  staveNote: StaveNote,
  pitchKey: string
): number {
  const keys = staveNote.getKeys?.() ?? [];
  const index = keys.findIndex((key) => key === pitchKey);
  return index >= 0 ? index : 0;
}

export function tiePlacementToDirection(
  placement: RelationPlacement
): number | null {
  if (placement === "above") return 1;
  if (placement === "below") return -1;
  return null;
}
