/**
 * Phase 3B.7 — Full Score read-only mutation policy helpers.
 *
 * Every mutation attempt is rejected with EDIT_SURFACE_READ_ONLY.
 * No history, EditRevision, ChangeSet, or cache invalidation.
 */

import { EDIT_COMMAND_DIAGNOSTIC_CODES } from "@/lib/editing/commandBus/diagnostics";
import type { ScoreShortcutAction } from "@/lib/scoreEditorShortcuts";
import { FULL_SCORE_READ_ONLY_STATUS_SUFFIX } from "./selectionStatus";

export type FullScoreMutationAttemptKind =
  | "delete"
  | "backspace"
  | "noteInput"
  | "pitchEdit"
  | "staffMove"
  | "voiceAssign"
  | "relation"
  | "expressiveMark"
  | "performanceMark"
  | "paste"
  | "cut"
  | "dragMutation"
  | "inspectorEdit"
  | "other";

export type FullScoreMutationRejection = {
  allowed: false;
  code: typeof EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY;
  kind: FullScoreMutationAttemptKind;
  message: string;
};

export const FULL_SCORE_READ_ONLY_MUTATION_MESSAGE = `Editing is disabled — ${FULL_SCORE_READ_ONLY_STATUS_SUFFIX}`;

/** Cooldown so held keys do not spam status revisions. */
export const FULL_SCORE_READ_ONLY_FEEDBACK_COOLDOWN_MS = 900;

/**
 * Shortcuts still blocked on Full Score (Phase 3E.9).
 * Delete / duration / voice / staff / clipboard are handled by edit/clipboard paths.
 * Relation creation and Part-only placement remain blocked.
 */
const MUTATION_SHORTCUT_ACTIONS = new Set<ScoreShortcutAction>([
  "noteInputMode",
  "insertMode",
  "repitchMode",
  "chordInputMode",
  "rest",
  "tie",
  "dot",
  "insertAtCaret",
  "placeSelectionOnUpperStaff",
  "placeSelectionOnLowerStaff",
  "returnSelectionToHomeStaff",
  "createCrossStaffBeam",
  "removeCrossStaffBeam",
]);

export function isFullScoreBlockedScoreShortcutAction(
  action: ScoreShortcutAction
): boolean {
  return MUTATION_SHORTCUT_ACTIONS.has(action);
}

export function classifyFullScoreShortcutMutation(
  action: ScoreShortcutAction
): FullScoreMutationAttemptKind | null {
  if (!isFullScoreBlockedScoreShortcutAction(action)) return null;
  switch (action) {
    case "delete":
      return "delete";
    case "paste":
      return "paste";
    case "noteInputMode":
    case "insertMode":
    case "chordInputMode":
    case "rest":
    case "tie":
    case "dot":
    case "duration":
    case "insertAtCaret":
      return "noteInput";
    case "repitchMode":
      return "pitchEdit";
    case "moveSelectionToUpperStaff":
    case "moveSelectionToLowerStaff":
    case "placeSelectionOnUpperStaff":
    case "placeSelectionOnLowerStaff":
    case "returnSelectionToHomeStaff":
      return "staffMove";
    case "assignSelectionToVoice1":
    case "assignSelectionToVoice2":
    case "assignSelectionToVoice3":
    case "assignSelectionToVoice4":
      return "voiceAssign";
    case "createCrossStaffBeam":
    case "removeCrossStaffBeam":
    case "createTriplet":
    case "removeTuplet":
    case "beamJoin":
    case "beamBreak":
      return "relation";
    default:
      return "other";
  }
}

/**
 * Canonical rejection for any Full Score mutation attempt.
 * Does not mutate score state.
 */
export function evaluateFullScoreMutationAttempt(
  kind: FullScoreMutationAttemptKind
): FullScoreMutationRejection {
  return Object.freeze({
    allowed: false as const,
    code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY,
    kind,
    message: FULL_SCORE_READ_ONLY_MUTATION_MESSAGE,
  });
}

/** Inspector note fields allowlisted for Full Score commits (Phase 3D.7). */
const FULL_SCORE_INSPECTOR_NOTE_FIELD_IDS = new Set([
  "pitch",
  "octave",
  "duration",
  "voice",
]);

/** Inspector tie/slur fields allowlisted for Full Score commits (Phase 3G.2). */
const FULL_SCORE_INSPECTOR_RELATION_FIELD_IDS = new Set([
  "tie-placement",
  "tie-remove",
  "slur-placement",
  "slur-remove",
]);

/** Inspector tuplet/beam fields allowlisted for Full Score commits (Phase 3G.3). */
const FULL_SCORE_INSPECTOR_RHYTHMIC_FIELD_IDS = new Set([
  "tuplet-bracket",
  "tuplet-number",
  "tuplet-remove",
  "beam-remove",
  "beam-restore",
]);

/** Inspector articulation/dynamic fields allowlisted for Full Score commits (Phase 3G.4). */
const FULL_SCORE_INSPECTOR_EXPRESSIVE_FIELD_IDS = new Set([
  "art-kind",
  "art-placement",
  "art-remove",
  "dyn-kind",
  "dyn-placement",
  "dyn-remove",
]);

/** Inspector hairpin / expression-text fields allowlisted for Full Score (Phase 3G.5). */
const FULL_SCORE_INSPECTOR_HAIRPIN_EXPRESSION_FIELD_IDS = new Set([
  "hp-kind",
  "hp-placement",
  "hp-remove",
  "txt-text",
  "txt-category",
  "txt-placement",
  "txt-style",
  "txt-remove",
]);

/** Inspector performance-mark fields allowlisted for Full Score (Phase 3G.6–3G.7). */
const FULL_SCORE_INSPECTOR_PERFORMANCE_FIELD_IDS = new Set([
  "pedal-kind",
  "pedal-style",
  "pedal-remove",
  "ottava-kind",
  "ottava-placement",
  "ottava-remove",
  "tremolo-strokes",
  "tremolo-remove",
  "arp-direction",
  "arp-style",
  "arp-spans",
  "arp-remove",
  "gliss-kind",
  "gliss-line",
  "gliss-text",
  "gliss-remove",
]);

export function canCommitCompositionInspectorEdit(
  layoutMode: "part" | "full" | undefined
): boolean {
  // Omitted layoutMode preserves Current Part backward compatibility.
  // Full Score may commit allowlisted note fields (see canCommitFullScoreInspectorNoteEdit).
  return (
    layoutMode === undefined || layoutMode === "part" || layoutMode === "full"
  );
}

/**
 * Field-level gate for Full Score inspector note edits.
 * Use with canCommitCompositionInspectorEdit("full") when wiring Inspector.
 */
export function canCommitFullScoreInspectorNoteEdit(
  layoutMode: "part" | "full" | undefined,
  fieldId: string
): boolean {
  if (layoutMode !== "full") return false;
  return FULL_SCORE_INSPECTOR_NOTE_FIELD_IDS.has(fieldId);
}

/**
 * Field-level gate for Full Score inspector tie/slur edits.
 * Use with canCommitCompositionInspectorEdit("full") when wiring Inspector.
 */
export function canCommitFullScoreInspectorRelationEdit(
  layoutMode: "part" | "full" | undefined,
  fieldId: string
): boolean {
  if (layoutMode !== "full") return false;
  return FULL_SCORE_INSPECTOR_RELATION_FIELD_IDS.has(fieldId);
}

/**
 * Field-level gate for Full Score inspector tuplet/beam edits.
 * Use with canCommitCompositionInspectorEdit("full") when wiring Inspector.
 */
export function canCommitFullScoreInspectorRhythmicEdit(
  layoutMode: "part" | "full" | undefined,
  fieldId: string
): boolean {
  if (layoutMode !== "full") return false;
  return FULL_SCORE_INSPECTOR_RHYTHMIC_FIELD_IDS.has(fieldId);
}

/**
 * Field-level gate for Full Score inspector articulation/dynamic edits.
 * Use with canCommitCompositionInspectorEdit("full") when wiring Inspector.
 */
export function canCommitFullScoreInspectorExpressiveEdit(
  layoutMode: "part" | "full" | undefined,
  fieldId: string
): boolean {
  if (layoutMode !== "full") return false;
  return FULL_SCORE_INSPECTOR_EXPRESSIVE_FIELD_IDS.has(fieldId);
}

/**
 * Field-level gate for Full Score inspector hairpin / expression-text edits.
 * Use with canCommitCompositionInspectorEdit("full") when wiring Inspector.
 */
export function canCommitFullScoreInspectorHairpinExpressionEdit(
  layoutMode: "part" | "full" | undefined,
  fieldId: string
): boolean {
  if (layoutMode !== "full") return false;
  return FULL_SCORE_INSPECTOR_HAIRPIN_EXPRESSION_FIELD_IDS.has(fieldId);
}

/**
 * Field-level gate for Full Score inspector pedal / ottava / tremolo edits.
 * Use with canCommitCompositionInspectorEdit("full") when wiring Inspector.
 */
export function canCommitFullScoreInspectorPerformanceEdit(
  layoutMode: "part" | "full" | undefined,
  fieldId: string
): boolean {
  if (layoutMode !== "full") return false;
  return FULL_SCORE_INSPECTOR_PERFORMANCE_FIELD_IDS.has(fieldId);
}

// --- Debounced status feedback (no toast spam) ---

type FeedbackSnapshot = {
  message: string | null;
  revision: number;
  lastKind: FullScoreMutationAttemptKind | null;
};

let feedback: FeedbackSnapshot = {
  message: null,
  revision: 0,
  lastKind: null,
};
let lastSignalAt = 0;
let clearTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emitFeedback(): void {
  for (const listener of listeners) listener();
}

function scheduleClear(): void {
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    clearTimer = null;
    if (feedback.message === null) return;
    feedback = {
      message: null,
      revision: feedback.revision + 1,
      lastKind: null,
    };
    emitFeedback();
  }, FULL_SCORE_READ_ONLY_FEEDBACK_COOLDOWN_MS);
}

/**
 * Surface a restrained read-only indication.
 * Held-key repeats within the cooldown do not bump revision.
 */
export function signalFullScoreReadOnlyMutation(
  kind: FullScoreMutationAttemptKind = "other",
  nowMs: number = Date.now()
): FullScoreMutationRejection {
  const rejection = evaluateFullScoreMutationAttempt(kind);
  const withinCooldown =
    feedback.message !== null &&
    nowMs - lastSignalAt < FULL_SCORE_READ_ONLY_FEEDBACK_COOLDOWN_MS;

  lastSignalAt = nowMs;
  scheduleClear();

  if (withinCooldown) {
    // Keep message visible; do not spam revision/listeners.
    return rejection;
  }

  feedback = {
    message: rejection.message,
    revision: feedback.revision + 1,
    lastKind: kind,
  };
  emitFeedback();
  return rejection;
}

export function getFullScoreReadOnlyFeedbackSnapshot(): FeedbackSnapshot {
  return feedback;
}

export function getFullScoreReadOnlyFeedbackServerSnapshot(): FeedbackSnapshot {
  return {
    message: null,
    revision: 0,
    lastKind: null,
  };
}

export function subscribeFullScoreReadOnlyFeedback(
  listener: () => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test-only reset. */
export function resetFullScoreReadOnlyFeedbackForTests(): void {
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  lastSignalAt = 0;
  feedback = { message: null, revision: 0, lastKind: null };
}
