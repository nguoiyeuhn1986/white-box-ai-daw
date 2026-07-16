/**
 * Phase 3E.9 — Enable/disable clipboard and range commands from selection + clipboard state.
 */

import type { FullScoreSelectionState } from "@/lib/fullScoreInteraction/types";
import { selectionHasFullScoreNotes } from "./resolveEditTargets";

export type FullScoreClipboardCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScoreClipboardCommandAvailability = {
  copy: FullScoreClipboardCommandState;
  cut: FullScoreClipboardCommandState;
  paste: FullScoreClipboardCommandState;
  deleteRange: FullScoreClipboardCommandState;
  duplicateRange: FullScoreClipboardCommandState;
  transposeRange: FullScoreClipboardCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

function disabled(
  tooltip: string,
  reason: string
): FullScoreClipboardCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScoreClipboardCommandState {
  return { enabled: true, tooltip };
}

export function resolveFullScoreClipboardCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  selection: FullScoreSelectionState;
  hasClipboardFragment: boolean;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreClipboardCommandAvailability {
  const copyTip = "Copy selection";
  const cutTip = "Cut selection";
  const pasteTip = "Paste clipboard";
  const deleteTip = "Delete range";
  const dupTip = "Duplicate range";
  const transposeTip = "Transpose range";

  if (input.layoutMode !== "full") {
    const reason = "Full Score clipboard only";
    return {
      copy: disabled(copyTip, reason),
      cut: disabled(cutTip, reason),
      paste: disabled(pasteTip, reason),
      deleteRange: disabled(deleteTip, reason),
      duplicateRange: disabled(dupTip, reason),
      transposeRange: disabled(transposeTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  if (input.textOrInspectorFocused) {
    const reason = "Editor text field focused";
    return {
      copy: disabled(copyTip, reason),
      cut: disabled(cutTip, reason),
      paste: disabled(pasteTip, reason),
      deleteRange: disabled(deleteTip, reason),
      duplicateRange: disabled(dupTip, reason),
      transposeRange: disabled(transposeTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const hasNotes = selectionHasFullScoreNotes(input.selection);
  const noSel = "Select one or more notes";
  const noClip = "Clipboard is empty";

  const copy = hasNotes
    ? enabled(copyTip)
    : disabled(copyTip, noSel);
  const cut = hasNotes ? enabled(cutTip) : disabled(cutTip, noSel);
  const paste = input.hasClipboardFragment
    ? enabled(pasteTip)
    : disabled(pasteTip, noClip);
  const deleteRange = hasNotes
    ? enabled(deleteTip)
    : disabled(deleteTip, noSel);
  const duplicateRange = hasNotes
    ? enabled(dupTip)
    : disabled(dupTip, noSel);
  const transposeRange = hasNotes
    ? enabled(transposeTip)
    : disabled(transposeTip, noSel);

  const anyEnabled =
    copy.enabled ||
    cut.enabled ||
    paste.enabled ||
    deleteRange.enabled ||
    duplicateRange.enabled ||
    transposeRange.enabled;

  return {
    copy,
    cut,
    paste,
    deleteRange,
    duplicateRange,
    transposeRange,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}
