/**
 * Phase 2F.4C — Pure slur render preparation / fragmentation.
 * Resolves endpoints by note ID; never stores SVG control-point coordinates.
 */

import type {
  RelationPlacement,
} from "@/types/notationTie";
import type {
  SlurRelation,
  SlurRelationDiagnostic,
} from "@/types/notationSlur";
import type { VoiceId } from "@/types/orchestralScore";

export type SlurRenderFragmentKind = "full" | "start" | "end";

export type SlurRenderFragment = {
  slurId: string;
  voiceId: VoiceId;
  placement: RelationPlacement;
  kind: SlurRenderFragmentKind;
  startNoteId: string;
  endNoteId: string;
  firstNoteId: string | null;
  lastNoteId: string | null;
};

/**
 * Build render fragments for a slur given which note IDs are currently mounted.
 * Canonical relation is preserved even when a fragment is partial or empty.
 */
export function segmentSlurForMountedNotes(
  slur: Pick<
    SlurRelation,
    "id" | "voiceId" | "startNoteId" | "endNoteId" | "placement"
  >,
  mountedNoteIds: ReadonlySet<string>
): {
  fragment: SlurRenderFragment | null;
  diagnostic: SlurRelationDiagnostic | null;
} {
  const startId = String(slur.startNoteId);
  const endId = String(slur.endNoteId);
  const hasStart = mountedNoteIds.has(startId);
  const hasEnd = mountedNoteIds.has(endId);

  if (hasStart && hasEnd) {
    return {
      fragment: {
        slurId: String(slur.id),
        voiceId: slur.voiceId,
        placement: slur.placement,
        kind: "full",
        startNoteId: startId,
        endNoteId: endId,
        firstNoteId: startId,
        lastNoteId: endId,
      },
      diagnostic: null,
    };
  }

  if (hasStart && !hasEnd) {
    return {
      fragment: {
        slurId: String(slur.id),
        voiceId: slur.voiceId,
        placement: slur.placement,
        kind: "start",
        startNoteId: startId,
        endNoteId: endId,
        firstNoteId: startId,
        lastNoteId: null,
      },
      diagnostic: null,
    };
  }

  if (!hasStart && hasEnd) {
    return {
      fragment: {
        slurId: String(slur.id),
        voiceId: slur.voiceId,
        placement: slur.placement,
        kind: "end",
        startNoteId: startId,
        endNoteId: endId,
        firstNoteId: null,
        lastNoteId: endId,
      },
      diagnostic: null,
    };
  }

  return {
    fragment: null,
    diagnostic: {
      code: "SLUR_RENDER_FRAGMENT_UNAVAILABLE",
      slurId: String(slur.id),
      message: `Slur ${String(slur.id)} endpoints are not mounted in this paint`,
    },
  };
}

export type SlurCurveRenderOptions = {
  invert?: boolean;
  openingDirection?: "auto" | "up" | "down";
};

/**
 * Map placement to VexFlow Curve options.
 * Stem direction may guide auto placement later; relation semantics stay unchanged.
 */
export function slurPlacementToCurveOptions(
  placement: RelationPlacement
): SlurCurveRenderOptions {
  if (placement === "above") {
    return { invert: false, openingDirection: "up" };
  }
  if (placement === "below") {
    return { invert: true, openingDirection: "down" };
  }
  return { openingDirection: "auto" };
}
