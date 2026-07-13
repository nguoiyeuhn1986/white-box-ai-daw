/**
 * Phase 2F.6C — Command availability for explicit ottava spans.
 * Current Part only; Full Score remains read-only.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import {
  SUPPORTED_OTTAVA_KINDS,
  SUPPORTED_OTTAVA_PLACEMENTS,
  emptyPerformanceMarkState,
  type OttavaKind,
  type OttavaPlacement,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
import {
  compareOttavaAnchors,
  resolveOttavaAnchor,
  type OttavaAnchorInput,
} from "@/lib/notation/performance/ottavaCommands";

export type OttavaCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type OttavaCommandsAvailability = {
  add: Record<OttavaKind, OttavaCommandState>;
  remove: OttavaCommandState;
  placement: Record<OttavaPlacement, OttavaCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  rangeValid: boolean;
  hasSelectedOttava: boolean;
};

const ADD_TOOLTIP: Record<OttavaKind, string> = {
  "8va": "Add 8va",
  "8vb": "Add 8vb",
  "15ma": "Add 15ma",
  "15mb": "Add 15mb",
};

export type ResolveOttavaCommandsInput = {
  layoutMode: ScoreLayoutMode;
  start?: OttavaAnchorInput | null;
  end?: OttavaAnchorInput | null;
  selectedOttavaId?: string | null;
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  performanceMarks?: PerformanceMarkState | null;
  activeInstrumentId?: string | null;
};

function disabled(tooltip: string, reason: string): OttavaCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

export function resolveOttavaRangeValidity(input: {
  start?: OttavaAnchorInput | null;
  end?: OttavaAnchorInput | null;
  document?: OrchestralScoreDocument | null;
}): { valid: boolean; reason?: string } {
  if (!input.start || !input.end) {
    return {
      valid: false,
      reason: "Set start and end caret anchors for an ottava span",
    };
  }
  const start = resolveOttavaAnchor(input.start, input.document);
  const end = resolveOttavaAnchor(input.end, input.document);
  if (!start.anchor || !end.anchor) {
    return { valid: false, reason: "Ottava start/end anchors are incomplete" };
  }
  if (String(start.anchor.instrumentId) !== String(end.anchor.instrumentId)) {
    return { valid: false, reason: "Ottava must stay on one instrument" };
  }
  if (String(start.anchor.staffId) !== String(end.anchor.staffId)) {
    return { valid: false, reason: "Ottava must stay on one staff" };
  }
  const order = compareOttavaAnchors(start.anchor, end.anchor, input.document);
  if (order == null) {
    return { valid: false, reason: "Ottava range cannot be ordered" };
  }
  if (order === 0) {
    return { valid: false, reason: "Ottava duration must be non-zero" };
  }
  if (order > 0) {
    return { valid: false, reason: "Ottava start must be before end" };
  }
  return { valid: true };
}

export function resolveOttavaCommands(
  input: ResolveOttavaCommandsInput
): OttavaCommandsAvailability {
  const marks =
    input.performanceMarks ??
    input.orchestralDocument?.performanceMarks ??
    emptyPerformanceMarkState();
  const selectedId = input.selectedOttavaId
    ? String(input.selectedOttavaId)
    : null;
  const hasSelectedOttava = Boolean(
    selectedId && marks.ottavas[selectedId]
  );

  const range = resolveOttavaRangeValidity({
    start: input.start,
    end: input.end,
    document: input.orchestralDocument,
  });

  const partEditable =
    input.layoutMode === "part" && input.scoreEditorFocused;
  const baseBlock = !partEditable
    ? input.layoutMode === "full"
      ? "Full Score is read-only"
      : "Score editor is not focused"
    : null;

  const add = {} as Record<OttavaKind, OttavaCommandState>;
  for (const kind of SUPPORTED_OTTAVA_KINDS) {
    if (baseBlock) {
      add[kind] = disabled(ADD_TOOLTIP[kind], baseBlock);
    } else if (!range.valid) {
      add[kind] = disabled(ADD_TOOLTIP[kind], range.reason ?? "Invalid range");
    } else {
      add[kind] = { enabled: true, tooltip: ADD_TOOLTIP[kind] };
    }
  }

  const remove: OttavaCommandState = !partEditable
    ? disabled("Remove ottava", baseBlock ?? "Unavailable")
    : hasSelectedOttava
      ? { enabled: true, tooltip: "Remove selected ottava" }
      : disabled("Remove ottava", "Select an ottava span");

  const placement = {} as Record<OttavaPlacement, OttavaCommandState>;
  for (const ottavaPlacement of SUPPORTED_OTTAVA_PLACEMENTS) {
    const tooltip =
      ottavaPlacement === "auto"
        ? "Ottava placement: Auto"
        : ottavaPlacement === "above"
          ? "Ottava placement: Above"
          : "Ottava placement: Below";
    if (!partEditable) {
      placement[ottavaPlacement] = disabled(tooltip, baseBlock ?? "Unavailable");
    } else if (!hasSelectedOttava) {
      placement[ottavaPlacement] = disabled(tooltip, "Select an ottava span");
    } else {
      placement[ottavaPlacement] = { enabled: true, tooltip };
    }
  }

  const anyEnabled =
    Object.values(add).some((entry) => entry.enabled) ||
    remove.enabled ||
    Object.values(placement).some((entry) => entry.enabled);

  return {
    add,
    remove,
    placement,
    anyEnabled,
    shortcutsEnabled: partEditable,
    rangeValid: range.valid,
    hasSelectedOttava,
  };
}

export function listOttavaInsertCommands(): {
  kind: OttavaKind;
  label: string;
}[] {
  return [
    { kind: "8va", label: "Add 8va" },
    { kind: "8vb", label: "Add 8vb" },
    { kind: "15ma", label: "Add 15ma" },
    { kind: "15mb", label: "Add 15mb" },
  ];
}

export function listOttavaPlacementCommands(): {
  placement: OttavaPlacement;
  label: string;
}[] {
  return [
    { placement: "auto", label: "Auto" },
    { placement: "above", label: "Above" },
    { placement: "below", label: "Below" },
  ];
}
