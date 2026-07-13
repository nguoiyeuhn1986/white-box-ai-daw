/**
 * Phase 2F.4E — Command availability for explicit beam join / break (Current Part).
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import type { BeamOverrideState } from "@/types/beamOverride";
import { emptyBeamOverrideState } from "@/types/beamOverride";

export type BeamOverrideCommandKind =
  | "join"
  | "break"
  | "remove"
  | "restoreAuto";

export type BeamOverrideCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type BeamOverrideCommandsAvailability = {
  join: BeamOverrideCommandState;
  break: BeamOverrideCommandState;
  remove: BeamOverrideCommandState;
  restoreAuto: BeamOverrideCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export const BEAM_JOIN_TOOLTIP = "Beam selected notes together";
export const BEAM_BREAK_TOOLTIP = "Break beam before selected note";
export const BEAM_REMOVE_TOOLTIP = "Remove explicit beam override";
export const BEAM_RESTORE_AUTO_TOOLTIP = "Restore automatic beaming";

export type ResolveBeamOverrideCommandsInput = {
  layoutMode: ScoreLayoutMode;
  activeInstrument: string;
  selectedNoteIds: readonly string[];
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  beamOverrides?: BeamOverrideState | null;
};

function disabled(tooltip: string, reason: string): BeamOverrideCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function selectionIntersectsOverride(
  beamOverrides: BeamOverrideState,
  selectedNoteIds: readonly string[]
): boolean {
  const selected = new Set(selectedNoteIds.map(String));
  return Object.values(beamOverrides.overrides).some((override) =>
    override.noteIds.some((noteId) => selected.has(String(noteId)))
  );
}

export function resolveBeamOverrideCommands(
  input: ResolveBeamOverrideCommandsInput
): BeamOverrideCommandsAvailability {
  const joinTip = BEAM_JOIN_TOOLTIP;
  const breakTip = BEAM_BREAK_TOOLTIP;
  const removeTip = BEAM_REMOVE_TOOLTIP;
  const restoreTip = BEAM_RESTORE_AUTO_TOOLTIP;

  if (input.layoutMode !== "part") {
    const reason = "Not supported in read-only Full Score";
    return {
      join: disabled(joinTip, reason),
      break: disabled(breakTip, reason),
      remove: disabled(removeTip, reason),
      restoreAuto: disabled(restoreTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  if (input.selectedNoteIds.length === 0) {
    const reason = "Select notes to edit beam grouping";
    return {
      join: disabled(joinTip, reason),
      break: disabled(breakTip, reason),
      remove: disabled(removeTip, reason),
      restoreAuto: disabled(restoreTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const beamOverrides =
    input.beamOverrides ??
    input.orchestralDocument?.beamOverrides ??
    emptyBeamOverrideState();
  const hasOverride = selectionIntersectsOverride(
    beamOverrides,
    input.selectedNoteIds
  );

  const join: BeamOverrideCommandState =
    input.selectedNoteIds.length >= 2
      ? { enabled: true, tooltip: joinTip }
      : disabled(joinTip, "Select at least two notes to beam together");

  const breakCmd: BeamOverrideCommandState = {
    enabled: true,
    tooltip: breakTip,
  };

  const remove: BeamOverrideCommandState = hasOverride
    ? { enabled: true, tooltip: removeTip }
    : disabled(removeTip, "Selection has no explicit beam override");

  const restoreAuto: BeamOverrideCommandState = hasOverride
    ? { enabled: true, tooltip: restoreTip }
    : disabled(restoreTip, "Selection already uses automatic beaming");

  const anyEnabled =
    join.enabled || breakCmd.enabled || remove.enabled || restoreAuto.enabled;

  return {
    join,
    break: breakCmd,
    remove,
    restoreAuto,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}

export function listBeamOverrideCommands(): {
  kind: BeamOverrideCommandKind;
  label: string;
  shortcut: string;
}[] {
  return [
    {
      kind: "join",
      label: "Beam Notes Together",
      shortcut: "Ctrl+Alt+J",
    },
    {
      kind: "break",
      label: "Break Beam Before Note",
      shortcut: "Ctrl+Shift+Alt+J",
    },
    {
      kind: "remove",
      label: "Remove Beam Override",
      shortcut: "",
    },
    {
      kind: "restoreAuto",
      label: "Restore Automatic Beaming",
      shortcut: "",
    },
  ];
}
