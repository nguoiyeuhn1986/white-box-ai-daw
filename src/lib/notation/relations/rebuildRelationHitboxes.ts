/**
 * Phase 2F.4F — Rebuild session relation/notehead hitboxes after paint.
 * Uses StaveNote bounds only — never persists geometry on canonical relations.
 */

import type { RelationRect } from "@/types/notationRelationHit";
import type {
  PreparedBeamOverride,
  PreparedSlurRelation,
  PreparedTieRelation,
  PreparedTupletRelation,
} from "@/lib/notation/voices/partVoiceRenderTypes";
import {
  beginRelationHitboxPaint,
  buildRelationHitFromNoteBounds,
  registerNoteheadHitbox,
  registerRelationHitbox,
  relationRectFromVexBounds,
  type NotationRelationHitboxRegistry,
} from "@/lib/notation/relations/relationHitboxes";

type VexRectLike =
  | {
      getX(): number;
      getY(): number;
      getW(): number;
      getH(): number;
    }
  | {
      x: number;
      y: number;
      w: number;
      h: number;
    };

type BoundsSource = {
  getBoundingBox?: () => VexRectLike | undefined;
  getNoteHeadBounds?: () => VexRectLike | undefined;
};

function vexRectToRelationRect(
  bounds: VexRectLike | null | undefined
): RelationRect | null {
  if (!bounds) return null;
  if ("getX" in bounds) {
    return relationRectFromVexBounds(bounds);
  }
  if (!(bounds.w > 0) || !(bounds.h > 0)) return null;
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.w,
    height: bounds.h,
  };
}

function staveNoteBounds(note: BoundsSource | undefined): RelationRect | null {
  if (!note) return null;
  const head =
    typeof note.getNoteHeadBounds === "function"
      ? vexRectToRelationRect(note.getNoteHeadBounds())
      : null;
  if (head) return head;
  if (typeof note.getBoundingBox === "function") {
    return vexRectToRelationRect(note.getBoundingBox());
  }
  return null;
}

function collectMemberBounds(
  noteIds: readonly string[],
  noteIdToStaveNote: ReadonlyMap<string, unknown>
): RelationRect[] {
  const bounds: RelationRect[] = [];
  const seen = new Set<unknown>();
  for (const noteId of noteIds) {
    const staveNote = noteIdToStaveNote.get(noteId);
    if (!staveNote || seen.has(staveNote)) continue;
    seen.add(staveNote);
    const rect = staveNoteBounds(staveNote as BoundsSource);
    if (rect) bounds.push(rect);
  }
  return bounds;
}

export type RebuildRelationHitboxesInput = {
  registry: NotationRelationHitboxRegistry;
  instrumentId: string;
  /** StaveNote map from the paint session (typed loosely for VexFlow variance). */
  noteIdToStaveNote: ReadonlyMap<string, unknown>;
  ties: readonly PreparedTieRelation[];
  slurs: readonly PreparedSlurRelation[];
  tuplets: readonly PreparedTupletRelation[];
  beamOverrides: readonly PreparedBeamOverride[];
};

/**
 * Clear and rebuild notehead + relation hitboxes for the active Current Part.
 * Call after VexFlow formatting/draw so bounds are valid.
 */
export function rebuildRelationHitboxesAfterPaint(
  input: RebuildRelationHitboxesInput
): NotationRelationHitboxRegistry {
  beginRelationHitboxPaint(input.registry, input.instrumentId);

  for (const [noteId, staveNote] of input.noteIdToStaveNote) {
    const bounds = staveNoteBounds(staveNote as BoundsSource);
    if (bounds) {
      registerNoteheadHitbox(input.registry, noteId, bounds);
    }
  }

  for (const tie of input.ties) {
    const memberBounds = collectMemberBounds(
      [tie.fromNoteId, tie.toNoteId],
      input.noteIdToStaveNote
    );
    const hit = buildRelationHitFromNoteBounds({
      relationType: "tie",
      relationId: tie.tieId,
      instrumentId: input.instrumentId,
      voiceId: String(tie.voiceId),
      measureId:
        tie.fromMeasureIndex != null ? `m${tie.fromMeasureIndex}` : undefined,
      memberBounds,
      padX: 8,
      padY: 16,
    });
    if (hit) registerRelationHitbox(input.registry, hit);
  }

  for (const slur of input.slurs) {
    const memberBounds = collectMemberBounds(
      [slur.startNoteId, slur.endNoteId],
      input.noteIdToStaveNote
    );
    const hit = buildRelationHitFromNoteBounds({
      relationType: "slur",
      relationId: slur.slurId,
      instrumentId: input.instrumentId,
      voiceId: String(slur.voiceId),
      measureId:
        slur.startMeasureIndex != null
          ? `m${slur.startMeasureIndex}`
          : undefined,
      memberBounds,
      padX: 10,
      padY: 18,
    });
    if (hit) registerRelationHitbox(input.registry, hit);
  }

  for (const tuplet of input.tuplets) {
    const memberBounds = collectMemberBounds(
      tuplet.noteIds,
      input.noteIdToStaveNote
    );
    // Bracket/number sit above the group — taller pad for number hit.
    const hit = buildRelationHitFromNoteBounds({
      relationType: "tuplet",
      relationId: tuplet.tupletId,
      instrumentId: input.instrumentId,
      voiceId: String(tuplet.voiceId),
      measureId: `m${tuplet.measureIndex}`,
      memberBounds,
      padX: 6,
      padY: 22,
    });
    if (hit) registerRelationHitbox(input.registry, hit);
  }

  for (const beam of input.beamOverrides) {
    const memberBounds = collectMemberBounds(
      beam.noteIds,
      input.noteIdToStaveNote
    );
    const hit = buildRelationHitFromNoteBounds({
      relationType: "beam",
      relationId: beam.overrideId,
      instrumentId: input.instrumentId,
      voiceId: String(beam.voiceId),
      measureId: `m${beam.measureIndex}`,
      memberBounds,
      padX: 4,
      padY: beam.mode === "break" ? 10 : 8,
    });
    if (hit) registerRelationHitbox(input.registry, hit);
  }

  return input.registry;
}
