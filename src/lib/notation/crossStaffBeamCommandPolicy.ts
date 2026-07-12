/**
 * Phase 2F.3F — Command availability for explicit cross-staff beams.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import type { CrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";

export type CrossStaffBeamCommandKind = "create" | "remove";

export type CrossStaffBeamCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type CrossStaffBeamCommandsAvailability = {
  create: CrossStaffBeamCommandState;
  remove: CrossStaffBeamCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export const CREATE_CROSS_STAFF_BEAM_TOOLTIP = "Create cross-staff beam";
export const REMOVE_CROSS_STAFF_BEAM_TOOLTIP = "Remove cross-staff beam";
export const CROSS_STAFF_BEAM_AVAILABLE_HINT =
  "Available for Piano and Harp Current Part";

export type ResolveCrossStaffBeamCommandsInput = {
  layoutMode: ScoreLayoutMode;
  activeInstrument: string;
  selectedNoteIds: readonly string[];
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  crossStaffBeams?: CrossStaffBeamState | null;
};

function disabled(tooltip: string, reason: string): CrossStaffBeamCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

export function resolveCrossStaffBeamCommands(
  input: ResolveCrossStaffBeamCommandsInput
): CrossStaffBeamCommandsAvailability {
  const createTip = CREATE_CROSS_STAFF_BEAM_TOOLTIP;
  const removeTip = REMOVE_CROSS_STAFF_BEAM_TOOLTIP;

  if (input.layoutMode !== "part") {
    const reason = "Not supported in read-only Full Score";
    return {
      create: disabled(createTip, reason),
      remove: disabled(removeTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const layout = resolveLegacyPartStaffLayout({
    activeInstrument: input.activeInstrument,
    orchestralDocument: input.orchestralDocument,
  });
  if (!layout.isPaired) {
    return {
      create: disabled(createTip, CROSS_STAFF_BEAM_AVAILABLE_HINT),
      remove: disabled(removeTip, CROSS_STAFF_BEAM_AVAILABLE_HINT),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  if (input.selectedNoteIds.length === 0) {
    const reason = "Select notes to create or remove a cross-staff beam";
    return {
      create: disabled(createTip, reason),
      remove: disabled(removeTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const beams =
    input.crossStaffBeams ??
    input.orchestralDocument?.crossStaffBeams ??
    emptyCrossStaffBeamState();
  const selected = new Set(input.selectedNoteIds.map(String));
  const selectionInBeam = Object.values(beams.groups).some((group) =>
    group.noteIds.some((noteId) => selected.has(String(noteId)))
  );

  const create: CrossStaffBeamCommandState =
    input.selectedNoteIds.length >= 2
      ? { enabled: true, tooltip: createTip }
      : disabled(createTip, "Select at least two notes to create a beam");

  const remove: CrossStaffBeamCommandState = selectionInBeam
    ? { enabled: true, tooltip: removeTip }
    : disabled(removeTip, "Selection is not part of a cross-staff beam");

  const anyEnabled = create.enabled || remove.enabled;
  return {
    create,
    remove,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}

export function listCrossStaffBeamCommands(): {
  kind: CrossStaffBeamCommandKind;
  label: string;
  shortcut: string;
}[] {
  return [
    {
      kind: "create",
      label: "Create Cross-Staff Beam",
      shortcut: "Ctrl+Alt+B",
    },
    {
      kind: "remove",
      label: "Remove Cross-Staff Beam",
      shortcut: "Ctrl+Shift+Alt+B",
    },
  ];
}
