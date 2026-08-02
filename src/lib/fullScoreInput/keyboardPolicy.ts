/**
 * Phase 3C.6 — Full Score input keyboard allowlist (pure).
 *
 * Does not globally intercept shortcuts. Callers gate by surface/input mode/focus.
 */

import type { ScoreShortcutAction } from "@/lib/scoreEditorShortcuts";
import { DURATION_KEY_MAP } from "@/lib/scoreEditorShortcuts";
import type { FullScorePitchInput } from "./types";

/** Shortcuts permitted while Full Score limited input mode is active. */
const ALLOWED_INPUT_SHORTCUTS = new Set<ScoreShortcutAction>([
  "noteInputMode",
  "chordInputMode",
  "duration",
  "selectMode",
  "insertAtCaret",
  "rest",
  "dot",
]);

export function isFullScoreInputAllowedShortcut(
  action: ScoreShortcutAction
): boolean {
  return ALLOWED_INPUT_SHORTCUTS.has(action);
}

const PITCH_STEPS = new Set(["a", "b", "c", "d", "e", "f", "g"]);

/**
 * Map a letter key to a diatonic pitch near the session default octave.
 */
export function parseFullScorePitchEntryKey(
  key: string,
  defaultOctave = 4
): FullScorePitchInput | null {
  const lower = key.toLowerCase();
  if (!PITCH_STEPS.has(lower)) return null;
  if (lower.length !== 1) return null;
  const step = lower.toUpperCase() as FullScorePitchInput["step"];
  return { step, octave: defaultOctave };
}

export function parseFullScoreDurationKey(
  key: string
): import("@/types/music").NotationDuration | null {
  return DURATION_KEY_MAP[key] ?? null;
}

export function notationDurationToFullScoreBase(
  duration: import("@/types/music").NotationDuration
): import("./types").FullScoreInputDurationBase | null {
  switch (duration) {
    case "w":
      return "whole";
    case "h":
      return "half";
    case "q":
      return "quarter";
    case "8":
      return "eighth";
    case "16":
      return "sixteenth";
    case "32":
      return "thirtySecond";
    default:
      return null;
  }
}
