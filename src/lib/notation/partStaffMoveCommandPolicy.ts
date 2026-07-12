import type { NotationStaffClef } from "@/types/music";
import type { OrchestralScoreDocument, StaffId } from "@/types/orchestralScore";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";

export type PartStaffMoveTarget = "upper" | "lower";

export type PartStaffMoveCommandState = {
  enabled: boolean;
  /** Primary button / menu tooltip. */
  tooltip: string;
  /** Why the command is disabled (when enabled is false). */
  disabledReason?: string;
  targetStaffId?: StaffId;
  targetClef?: NotationStaffClef;
  targetStaffIndex?: 0 | 1;
};

export type PartStaffMoveCommandsAvailability = {
  upper: PartStaffMoveCommandState;
  lower: PartStaffMoveCommandState;
  /** True when either direction is enabled for UI. */
  anyEnabled: boolean;
  /** True when shortcuts may fire (UI enabled + score editor focused). */
  shortcutsEnabled: boolean;
};

export const MOVE_TO_UPPER_STAFF_TOOLTIP =
  "Move selected notes to upper staff";
export const MOVE_TO_LOWER_STAFF_TOOLTIP =
  "Move selected notes to lower staff";
export const PAIRED_STAFF_MOVE_AVAILABLE_HINT =
  "Available for Piano and Harp Current Part";

export type ResolvePartStaffMoveCommandsInput = {
  layoutMode: ScoreLayoutMode;
  activeInstrument: string;
  selectedNoteIds: readonly string[];
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
};

function staffIndexForTarget(target: PartStaffMoveTarget): 0 | 1 {
  return target === "upper" ? 0 : 1;
}

function buildDisabled(
  tooltip: string,
  reason: string
): PartStaffMoveCommandState {
  return {
    enabled: false,
    tooltip,
    disabledReason: reason,
  };
}

/**
 * Availability for Current Part paired-staff move commands (Phase 2F.2B).
 * Shortcuts additionally require notation-editor focus; UI does not require
 * focus so menu clicks that blur the canvas still expose the actions.
 */
export function resolvePartStaffMoveCommands(
  input: ResolvePartStaffMoveCommandsInput
): PartStaffMoveCommandsAvailability {
  const upperTooltip = MOVE_TO_UPPER_STAFF_TOOLTIP;
  const lowerTooltip = MOVE_TO_LOWER_STAFF_TOOLTIP;

  if (input.layoutMode !== "part") {
    const reason = "Not supported in read-only Full Score";
    return {
      upper: buildDisabled(upperTooltip, reason),
      lower: buildDisabled(lowerTooltip, reason),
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
      upper: buildDisabled(upperTooltip, PAIRED_STAFF_MOVE_AVAILABLE_HINT),
      lower: buildDisabled(lowerTooltip, PAIRED_STAFF_MOVE_AVAILABLE_HINT),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  if (input.selectedNoteIds.length === 0) {
    const reason = "Select one or more notes to move between staves";
    return {
      upper: buildDisabled(upperTooltip, reason),
      lower: buildDisabled(lowerTooltip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const document = input.orchestralDocument ?? null;
  const resolveTarget = (
    target: PartStaffMoveTarget,
    tooltip: string
  ): PartStaffMoveCommandState => {
    const staffIndex = staffIndexForTarget(target);
    const slot = layout.staves.find((staff) => staff.staffIndex === staffIndex);
    if (!slot) {
      return buildDisabled(tooltip, "Invalid target staff");
    }
    const targetStaffId = document
      ? findStaffForLegacyInstrument(document, input.activeInstrument, staffIndex)
      : undefined;
    if (!targetStaffId) {
      return buildDisabled(tooltip, "Invalid target staff");
    }
    return {
      enabled: true,
      tooltip,
      targetStaffId,
      targetClef: slot.clef,
      targetStaffIndex: staffIndex,
    };
  };

  const upper = resolveTarget("upper", upperTooltip);
  const lower = resolveTarget("lower", lowerTooltip);
  const anyEnabled = upper.enabled || lower.enabled;

  return {
    upper,
    lower,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}
