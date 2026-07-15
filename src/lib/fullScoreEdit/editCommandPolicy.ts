/**
 * Phase 3D.7 — Full Score staff/voice UI availability (independent of Part).
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { FullScoreSelectionState } from "@/lib/fullScoreInteraction/types";
import type { VoiceOrdinal } from "@/lib/notation/voices/types";
import {
  resolveFullScoreStaffTargetsByDirection,
  resolveFullScoreVoiceTargetsByOrdinal,
  selectionHasFullScoreNotes,
  type FullScoreStaffMoveDirection,
} from "./resolveEditTargets";

export type FullScoreEditCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScoreStaffMoveAvailability = {
  upper: FullScoreEditCommandState;
  lower: FullScoreEditCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export type FullScoreVoiceAssignAvailability = {
  byOrdinal: Record<VoiceOrdinal, FullScoreEditCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

function disabled(tooltip: string, reason: string): FullScoreEditCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScoreEditCommandState {
  return { enabled: true, tooltip };
}

export function resolveFullScoreStaffMoveCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  selection: FullScoreSelectionState;
  document: OrchestralScoreDocument | null | undefined;
  scoreEditorFocused: boolean;
}): FullScoreStaffMoveAvailability {
  const upperTip = "Move selected notes to upper staff";
  const lowerTip = "Move selected notes to lower staff";

  if (input.layoutMode !== "full") {
    const reason = "Full Score staff move only";
    return {
      upper: disabled(upperTip, reason),
      lower: disabled(lowerTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }
  if (!input.document) {
    const reason = "Open a score document";
    return {
      upper: disabled(upperTip, reason),
      lower: disabled(lowerTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }
  if (!selectionHasFullScoreNotes(input.selection)) {
    const reason = "Select one or more notes to move between staves";
    return {
      upper: disabled(upperTip, reason),
      lower: disabled(lowerTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const upper = resolveFullScoreStaffTargetsByDirection({
    selection: input.selection,
    document: input.document,
    direction: "upper",
  });
  const lower = resolveFullScoreStaffTargetsByDirection({
    selection: input.selection,
    document: input.document,
    direction: "lower",
  });

  const upperState = upper.ok
    ? enabled(upperTip)
    : disabled(upperTip, upper.reason);
  const lowerState = lower.ok
    ? enabled(lowerTip)
    : disabled(lowerTip, lower.reason);
  const anyEnabled = upperState.enabled || lowerState.enabled;

  return {
    upper: upperState,
    lower: lowerState,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}

export function resolveFullScoreVoiceAssignCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  selection: FullScoreSelectionState;
  document: OrchestralScoreDocument | null | undefined;
  scoreEditorFocused: boolean;
}): FullScoreVoiceAssignAvailability {
  const byOrdinal = {
    1: disabled("Assign to Voice 1", "Unavailable"),
    2: disabled("Assign to Voice 2", "Unavailable"),
    3: disabled("Assign to Voice 3", "Unavailable"),
    4: disabled("Assign to Voice 4", "Unavailable"),
  } as Record<VoiceOrdinal, FullScoreEditCommandState>;

  if (input.layoutMode !== "full" || !input.document) {
    return { byOrdinal, anyEnabled: false, shortcutsEnabled: false };
  }
  if (!selectionHasFullScoreNotes(input.selection)) {
    const reason = "Select one or more notes to assign a voice";
    for (const o of [1, 2, 3, 4] as const) {
      byOrdinal[o] = disabled(`Assign to Voice ${o}`, reason);
    }
    return { byOrdinal, anyEnabled: false, shortcutsEnabled: false };
  }

  let anyEnabled = false;
  for (const ordinal of [1, 2, 3, 4] as const) {
    const resolved = resolveFullScoreVoiceTargetsByOrdinal({
      selection: input.selection,
      document: input.document,
      ordinal,
    });
    if (resolved.ok) {
      byOrdinal[ordinal] = enabled(`Assign to Voice ${ordinal}`);
      anyEnabled = true;
    } else {
      byOrdinal[ordinal] = disabled(`Assign to Voice ${ordinal}`, resolved.reason);
    }
  }

  return {
    byOrdinal,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}

export function canResolveFullScoreStaffMove(
  selection: FullScoreSelectionState,
  document: OrchestralScoreDocument,
  direction: FullScoreStaffMoveDirection
): boolean {
  return resolveFullScoreStaffTargetsByDirection({
    selection,
    document,
    direction,
  }).ok;
}
