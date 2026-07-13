/**
 * Phase 2F.4A — Canonical TieRelation (duration continuity).
 * Semantic only — never store VexFlow objects or SVG coordinates.
 * Never share a model with SlurRelation.
 */

import type {
  InstrumentId,
  NoteId,
  VoiceId,
} from "@/types/orchestralScore";

export type TieRelationId = string & { readonly __brand: "TieRelationId" };

export type RelationPlacement = "auto" | "above" | "below";

export type TieRelationOrigin = "explicit";

/**
 * Explicit tie between two notes of the same voice.
 * Pitch continuity is validated separately; duration is joined at render time later.
 */
export type TieRelation = {
  /** Runtime discriminant — must never equal slur.relation. */
  readonly relation: "tie";
  id: TieRelationId;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
  fromNoteId: NoteId;
  toNoteId: NoteId;
  placement: RelationPlacement;
  origin: TieRelationOrigin;
};

export type TieRelationState = {
  ties: Record<string, TieRelation>;
};

export type TieRelationDiagnosticCode =
  | "TIE_REQUIRES_TWO_NOTES"
  | "TIE_MISSING_NOTE"
  | "TIE_ENDPOINT_MISSING"
  | "TIE_VOICE_MISMATCH"
  | "TIE_INSTRUMENT_MISMATCH"
  | "TIE_PITCH_MISMATCH"
  | "TIE_TIME_NOT_CONTIGUOUS"
  | "TIE_SELF_REFERENCE"
  | "TIE_DUPLICATE_ID"
  | "TIE_INVALID_DISCRIMINANT"
  | "TIE_RENDER_ENDPOINT_UNAVAILABLE";

export type TieRelationDiagnostic = {
  code: TieRelationDiagnosticCode;
  tieId?: string;
  noteId?: string;
  message: string;
};

export function asTieRelationId(id: string): TieRelationId {
  return id as TieRelationId;
}

export function emptyTieRelationState(): TieRelationState {
  return { ties: {} };
}

export function cloneTieRelationState(
  state: TieRelationState
): TieRelationState {
  const ties: Record<string, TieRelation> = {};
  for (const [id, tie] of Object.entries(state.ties)) {
    ties[id] = { ...tie };
  }
  return { ties };
}

/** Drop ties that reference any of the given note IDs. */
export function pruneTieRelations(
  state: TieRelationState,
  noteIds: readonly string[]
): TieRelationState {
  if (noteIds.length === 0) return state;
  const remove = new Set(noteIds.map(String));
  let changed = false;
  const ties: Record<string, TieRelation> = {};

  for (const [id, tie] of Object.entries(state.ties)) {
    if (
      remove.has(String(tie.fromNoteId)) ||
      remove.has(String(tie.toNoteId))
    ) {
      changed = true;
      continue;
    }
    ties[id] = tie;
  }

  return changed ? { ties } : state;
}
