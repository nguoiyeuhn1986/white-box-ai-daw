/**
 * Phase 2F.4A — Canonical TupletGroup (rhythmic ratio group).
 * Semantic only — never store VexFlow Tuplet objects.
 */

import type {
  InstrumentId,
  NoteId,
  VoiceId,
} from "@/types/orchestralScore";

export type TupletGroupId = string & { readonly __brand: "TupletGroupId" };

export type TupletBracketDisplay = "auto" | "show" | "hide";

export type TupletNumberDisplay = "number" | "ratio";

export type TupletGroupOrigin = "explicit";

/**
 * Explicit tuplet membership. actualNotes occur in the time of normalNotes.
 */
export type TupletGroup = {
  readonly relation: "tuplet";
  id: TupletGroupId;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
  noteIds: NoteId[];
  actualNotes: number;
  normalNotes: number;
  bracket: TupletBracketDisplay;
  numberDisplay: TupletNumberDisplay;
  origin: TupletGroupOrigin;
};

export type TupletGroupState = {
  tuplets: Record<string, TupletGroup>;
};

export type TupletGroupDiagnosticCode =
  | "TUPLET_TOO_FEW_NOTES"
  | "TUPLET_TOO_FEW_MEMBERS"
  | "TUPLET_MISSING_NOTE"
  | "TUPLET_VOICE_MISMATCH"
  | "TUPLET_INSTRUMENT_MISMATCH"
  | "TUPLET_RATIO_INVALID"
  | "TUPLET_DUPLICATE_NOTE"
  | "TUPLET_DUPLICATE_ID"
  | "TUPLET_MEASURE_CONFLICT"
  | "TUPLET_MEMBERS_NOT_CONTIGUOUS"
  | "TUPLET_OVERLAP_UNSUPPORTED"
  | "TUPLET_NESTING_UNSUPPORTED"
  | "TUPLET_RENDER_DURATION_INVALID";

export type TupletGroupDiagnostic = {
  code: TupletGroupDiagnosticCode;
  tupletId?: string;
  noteId?: string;
  message: string;
};

export function asTupletGroupId(id: string): TupletGroupId {
  return id as TupletGroupId;
}

export function emptyTupletGroupState(): TupletGroupState {
  return { tuplets: {} };
}

export function cloneTupletGroupState(
  state: TupletGroupState
): TupletGroupState {
  const tuplets: Record<string, TupletGroup> = {};
  for (const [id, tuplet] of Object.entries(state.tuplets)) {
    tuplets[id] = {
      ...tuplet,
      noteIds: [...tuplet.noteIds],
    };
  }
  return { tuplets };
}

/**
 * Drop tuplets that reference any of the given note IDs.
 * Also drops groups that fall below two members after prune.
 */
export function pruneTupletGroups(
  state: TupletGroupState,
  noteIds: readonly string[]
): TupletGroupState {
  if (noteIds.length === 0) return state;
  const remove = new Set(noteIds.map(String));
  let changed = false;
  const tuplets: Record<string, TupletGroup> = {};

  for (const [id, tuplet] of Object.entries(state.tuplets)) {
    const remaining = tuplet.noteIds.filter(
      (noteId) => !remove.has(String(noteId))
    );
    if (remaining.length !== tuplet.noteIds.length) {
      changed = true;
    }
    if (remaining.length < 2) {
      if (tuplet.noteIds.length >= 2) changed = true;
      continue;
    }
    tuplets[id] = {
      ...tuplet,
      noteIds: remaining,
    };
  }

  return changed ? { tuplets } : state;
}
