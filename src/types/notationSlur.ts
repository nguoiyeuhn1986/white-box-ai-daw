/**
 * Phase 2F.4A — Canonical SlurRelation (phrase / articulation curve).
 * Semantic only — does not alter duration. Never share a model with TieRelation.
 * Never inferred from legato or articulation markings.
 */

import type {
  InstrumentId,
  NoteId,
  VoiceId,
} from "@/types/orchestralScore";
import type { RelationPlacement } from "@/types/notationTie";

export type SlurRelationId = string & { readonly __brand: "SlurRelationId" };

export type SlurRelationOrigin = "explicit";

/**
 * Explicit slur spanning from start to end note in the same voice.
 * Intermediate notes are implied by timeline order between endpoints.
 */
export type SlurRelation = {
  /** Runtime discriminant — must never equal tie.relation. */
  readonly relation: "slur";
  id: SlurRelationId;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
  startNoteId: NoteId;
  endNoteId: NoteId;
  placement: RelationPlacement;
  origin: SlurRelationOrigin;
};

export type SlurRelationState = {
  slurs: Record<string, SlurRelation>;
};

export type SlurRelationDiagnosticCode =
  | "SLUR_REQUIRES_NOTE_RANGE"
  | "SLUR_MISSING_NOTE"
  | "SLUR_ENDPOINT_MISSING"
  | "SLUR_VOICE_MISMATCH"
  | "SLUR_INSTRUMENT_MISMATCH"
  | "SLUR_ORDER_INVALID"
  | "SLUR_SELF_REFERENCE"
  | "SLUR_DUPLICATE_ID"
  | "SLUR_INVALID_DISCRIMINANT"
  | "SLUR_RENDER_FRAGMENT_UNAVAILABLE";

export type SlurRelationDiagnostic = {
  code: SlurRelationDiagnosticCode;
  slurId?: string;
  noteId?: string;
  message: string;
};

export function asSlurRelationId(id: string): SlurRelationId {
  return id as SlurRelationId;
}

export function emptySlurRelationState(): SlurRelationState {
  return { slurs: {} };
}

export function cloneSlurRelationState(
  state: SlurRelationState
): SlurRelationState {
  const slurs: Record<string, SlurRelation> = {};
  for (const [id, slur] of Object.entries(state.slurs)) {
    slurs[id] = { ...slur };
  }
  return { slurs };
}

/** Drop slurs that reference any of the given note IDs. */
export function pruneSlurRelations(
  state: SlurRelationState,
  noteIds: readonly string[]
): SlurRelationState {
  if (noteIds.length === 0) return state;
  const remove = new Set(noteIds.map(String));
  let changed = false;
  const slurs: Record<string, SlurRelation> = {};

  for (const [id, slur] of Object.entries(state.slurs)) {
    if (
      remove.has(String(slur.startNoteId)) ||
      remove.has(String(slur.endNoteId))
    ) {
      changed = true;
      continue;
    }
    slurs[id] = slur;
  }

  return changed ? { slurs } : state;
}
