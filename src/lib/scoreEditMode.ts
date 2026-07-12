import type { NotationTool } from "@/types/music";
import {
  DEFAULT_INPUT_CARET,
  type ScoreEditMode,
  type ScoreInputCaret,
} from "@/types/scoreEditMode";
import type { StaffId } from "@/types/orchestralScore";

/** Modes that permit note/rest insertion on the score surface. */
export function allowsNoteEntry(mode: ScoreEditMode): boolean {
  return mode === "noteInput";
}

export function allowsRestEntry(mode: ScoreEditMode): boolean {
  return mode === "noteInput";
}

export function isSelectLikeMode(mode: ScoreEditMode): boolean {
  return mode === "select" || mode === "insert" || mode === "repitch" || mode === "chordInput";
}

export function syncNotationToolForMode(mode: ScoreEditMode): NotationTool {
  if (mode === "noteInput") return "pen";
  return "select";
}

export function createDefaultCaret(measure = 0): ScoreInputCaret {
  return { ...DEFAULT_INPUT_CARET, measure };
}

export function caretFromStaffHit(
  hit: {
    measure: number;
    beatInMeasure: number;
    clef: ScoreInputCaret["clef"];
    pitch: string;
    staffId?: StaffId;
    staffIndex?: number;
    instrumentId?: string;
  },
  voice: ScoreInputCaret["voice"] = 1
): ScoreInputCaret {
  return {
    measure: hit.measure,
    beatInMeasure: hit.beatInMeasure,
    clef: hit.clef,
    pitch: hit.pitch,
    voice,
    staffId: hit.staffId,
    staffIndex: hit.staffIndex,
    instrumentId: hit.instrumentId,
  };
}
