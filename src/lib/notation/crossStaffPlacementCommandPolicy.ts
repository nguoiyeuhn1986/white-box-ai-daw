/**
 * Phase 2F.3E — Command availability for explicit cross-staff display placement.
 */

import type { NotationStaffClef } from "@/types/music";
import type { OrchestralScoreDocument, StaffId } from "@/types/orchestralScore";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";

export type CrossStaffPlacementTarget = "upper" | "lower" | "home";

export type CrossStaffPlacementCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
  targetStaffId?: StaffId;
  targetClef?: NotationStaffClef;
  targetStaffIndex?: 0 | 1;
};

export type CrossStaffPlacementCommandsAvailability = {
  upper: CrossStaffPlacementCommandState;
  lower: CrossStaffPlacementCommandState;
  home: CrossStaffPlacementCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export const PLACE_ON_UPPER_STAFF_TOOLTIP =
  "Display selected notes on upper staff";
export const PLACE_ON_LOWER_STAFF_TOOLTIP =
  "Display selected notes on lower staff";
export const RETURN_TO_HOME_STAFF_TOOLTIP =
  "Return selected notes to voice home staff";
export const CROSS_STAFF_PLACEMENT_AVAILABLE_HINT =
  "Available for Piano and Harp Current Part";

export type ResolveCrossStaffPlacementCommandsInput = {
  layoutMode: ScoreLayoutMode;
  activeInstrument: string;
  selectedNoteIds: readonly string[];
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
};

function buildDisabled(
  tooltip: string,
  reason: string
): CrossStaffPlacementCommandState {
  return {
    enabled: false,
    tooltip,
    disabledReason: reason,
  };
}

/**
 * Availability for Current Part Piano/Harp cross-staff display commands.
 */
export function resolveCrossStaffPlacementCommands(
  input: ResolveCrossStaffPlacementCommandsInput
): CrossStaffPlacementCommandsAvailability {
  const upperTooltip = PLACE_ON_UPPER_STAFF_TOOLTIP;
  const lowerTooltip = PLACE_ON_LOWER_STAFF_TOOLTIP;
  const homeTooltip = RETURN_TO_HOME_STAFF_TOOLTIP;

  if (input.layoutMode !== "part") {
    const reason = "Not supported in read-only Full Score";
    return {
      upper: buildDisabled(upperTooltip, reason),
      lower: buildDisabled(lowerTooltip, reason),
      home: buildDisabled(homeTooltip, reason),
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
      upper: buildDisabled(upperTooltip, CROSS_STAFF_PLACEMENT_AVAILABLE_HINT),
      lower: buildDisabled(lowerTooltip, CROSS_STAFF_PLACEMENT_AVAILABLE_HINT),
      home: buildDisabled(homeTooltip, CROSS_STAFF_PLACEMENT_AVAILABLE_HINT),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  if (input.selectedNoteIds.length === 0) {
    const reason = "Select one or more notes to place across staves";
    return {
      upper: buildDisabled(upperTooltip, reason),
      lower: buildDisabled(lowerTooltip, reason),
      home: buildDisabled(homeTooltip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const document = input.orchestralDocument ?? null;
  const resolveTarget = (
    staffIndex: 0 | 1,
    tooltip: string
  ): CrossStaffPlacementCommandState => {
    const slot = layout.staves.find((staff) => staff.staffIndex === staffIndex);
    if (!slot) return buildDisabled(tooltip, "Invalid target staff");
    const targetStaffId = document
      ? findStaffForLegacyInstrument(
          document,
          input.activeInstrument,
          staffIndex
        )
      : undefined;
    if (!targetStaffId) return buildDisabled(tooltip, "Invalid target staff");
    return {
      enabled: true,
      tooltip,
      targetStaffId,
      targetClef: slot.clef,
      targetStaffIndex: staffIndex,
    };
  };

  const upper = resolveTarget(0, upperTooltip);
  const lower = resolveTarget(1, lowerTooltip);
  const home: CrossStaffPlacementCommandState = {
    enabled: true,
    tooltip: homeTooltip,
  };
  const anyEnabled = upper.enabled || lower.enabled || home.enabled;

  return {
    upper,
    lower,
    home,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}

export function listCrossStaffPlacementCommands(): {
  target: CrossStaffPlacementTarget;
  label: string;
  shortcut: string;
}[] {
  return [
    {
      target: "upper",
      label: "Display on upper staff",
      shortcut: "Shift+Alt+↑",
    },
    {
      target: "lower",
      label: "Display on lower staff",
      shortcut: "Shift+Alt+↓",
    },
    {
      target: "home",
      label: "Return to home staff",
      shortcut: "Shift+Alt+0",
    },
  ];
}
