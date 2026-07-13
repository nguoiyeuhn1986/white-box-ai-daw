/**
 * Phase 2F.4D — Pure tuplet render preparation / VexFlow option mapping.
 * Never stores VexFlow Tuplet objects or tick values on the document.
 */

import type {
  TupletBracketDisplay,
  TupletGroup,
  TupletGroupDiagnostic,
  TupletNumberDisplay,
} from "@/types/notationTuplet";
import type { VoiceId } from "@/types/orchestralScore";
import { tupletOccupiedBeats } from "@/lib/notation/tupletRatios";

export type PreparedTupletGroup = {
  tupletId: string;
  voiceId: VoiceId;
  measureIndex: number;
  noteIds: string[];
  actualNotes: number;
  normalNotes: number;
  bracket: TupletBracketDisplay;
  numberDisplay: TupletNumberDisplay;
};

export type TupletVexflowOptions = {
  numNotes: number;
  notesOccupied: number;
  bracketed: boolean;
  ratioed: boolean;
};

/**
 * Map bracket / numberDisplay policies to VexFlow Tuplet constructor options.
 * `auto` brackets when actualNotes !== normalNotes (always true for presets).
 */
export function tupletDisplayToVexflowOptions(
  tuplet: Pick<
    TupletGroup,
    "actualNotes" | "normalNotes" | "bracket" | "numberDisplay"
  >
): TupletVexflowOptions {
  const bracketed =
    tuplet.bracket === "show"
      ? true
      : tuplet.bracket === "hide"
        ? false
        : true;
  return {
    numNotes: tuplet.actualNotes,
    notesOccupied: tuplet.normalNotes,
    bracketed,
    ratioed: tuplet.numberDisplay === "ratio",
  };
}

/**
 * Validate that written beat totals produce a positive occupied duration.
 */
export function validateTupletRenderDuration(
  tuplet: Pick<TupletGroup, "id" | "actualNotes" | "normalNotes">,
  writtenBeats: number
): TupletGroupDiagnostic | null {
  if (!(writtenBeats > 0)) {
    return {
      code: "TUPLET_RENDER_DURATION_INVALID",
      tupletId: String(tuplet.id),
      message: `Tuplet ${String(tuplet.id)} has no positive written duration`,
    };
  }
  const occupied = tupletOccupiedBeats(writtenBeats, {
    actualNotes: tuplet.actualNotes,
    normalNotes: tuplet.normalNotes,
  });
  if (!(occupied > 0) || !Number.isFinite(occupied)) {
    return {
      code: "TUPLET_RENDER_DURATION_INVALID",
      tupletId: String(tuplet.id),
      message: `Tuplet ${String(tuplet.id)} occupied duration is invalid`,
    };
  }
  return null;
}

/**
 * Resolve which prepared tuplet note IDs are currently mounted as StaveNotes.
 */
export function resolveMountedTupletNoteIds(
  tuplet: Pick<PreparedTupletGroup, "noteIds">,
  mountedNoteIds: ReadonlySet<string>
): string[] {
  return tuplet.noteIds.filter((noteId) => mountedNoteIds.has(noteId));
}
