/**
 * Phase 2F.6B — Command availability for explicit piano pedal spans.
 * Current Part only; Full Score remains read-only.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import {
  SUPPORTED_PEDAL_KINDS,
  SUPPORTED_PEDAL_STYLES,
  emptyPerformanceMarkState,
  type PedalKind,
  type PedalStyle,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
import { documentInstrumentSupportsPedalNotation } from "@/lib/notation/performance/pedalCapability";
import {
  comparePedalAnchors,
  resolvePedalAnchor,
  type PedalAnchorInput,
} from "@/lib/notation/performance/pedalCommands";

export type PedalCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type PedalCommandsAvailability = {
  add: Record<PedalKind, PedalCommandState>;
  remove: PedalCommandState;
  style: Record<PedalStyle, PedalCommandState>;
  addChange: PedalCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  rangeValid: boolean;
  hasSelectedPedal: boolean;
  instrumentSupported: boolean;
};

const ADD_TOOLTIP: Record<PedalKind, string> = {
  sustain: "Add sustain pedal",
  sostenuto: "Add sostenuto pedal",
  unaCorda: "Add una corda",
};

export type ResolvePedalCommandsInput = {
  layoutMode: ScoreLayoutMode;
  start?: PedalAnchorInput | null;
  end?: PedalAnchorInput | null;
  selectedPedalId?: string | null;
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  performanceMarks?: PerformanceMarkState | null;
  activeInstrumentId?: string | null;
};

function disabled(tooltip: string, reason: string): PedalCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

export function resolvePedalRangeValidity(input: {
  start?: PedalAnchorInput | null;
  end?: PedalAnchorInput | null;
  document?: OrchestralScoreDocument | null;
}): { valid: boolean; reason?: string } {
  if (!input.start || !input.end) {
    return {
      valid: false,
      reason: "Set start and end caret anchors for a pedal span",
    };
  }
  const start = resolvePedalAnchor(input.start, input.document);
  const end = resolvePedalAnchor(input.end, input.document);
  if (!start.anchor || !end.anchor) {
    return { valid: false, reason: "Pedal start/end anchors are incomplete" };
  }
  if (String(start.anchor.instrumentId) !== String(end.anchor.instrumentId)) {
    return { valid: false, reason: "Pedal must stay on one instrument" };
  }
  if (String(start.anchor.staffId) !== String(end.anchor.staffId)) {
    return { valid: false, reason: "Pedal must stay on one staff" };
  }
  if (
    !documentInstrumentSupportsPedalNotation(
      input.document,
      String(start.anchor.instrumentId)
    )
  ) {
    return {
      valid: false,
      reason: "Active instrument does not support pedal notation",
    };
  }
  const order = comparePedalAnchors(start.anchor, end.anchor, input.document);
  if (order == null) {
    return { valid: false, reason: "Pedal range cannot be ordered" };
  }
  if (order === 0) {
    return { valid: false, reason: "Pedal duration must be non-zero" };
  }
  if (order > 0) {
    return { valid: false, reason: "Pedal start must be before end" };
  }
  return { valid: true };
}

export function resolvePedalCommands(
  input: ResolvePedalCommandsInput
): PedalCommandsAvailability {
  const marks =
    input.performanceMarks ??
    input.orchestralDocument?.performanceMarks ??
    emptyPerformanceMarkState();
  const selectedId = input.selectedPedalId
    ? String(input.selectedPedalId)
    : null;
  const hasSelectedPedal = Boolean(
    selectedId && marks.pedals[selectedId]
  );

  const instrumentId =
    input.start?.instrumentId ??
    input.activeInstrumentId ??
    input.orchestralDocument?.instruments[0]?.id ??
    null;
  const instrumentSupported = instrumentId
    ? documentInstrumentSupportsPedalNotation(
        input.orchestralDocument,
        String(instrumentId)
      )
    : false;

  const range = resolvePedalRangeValidity({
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
    : !instrumentSupported
      ? "Instrument does not support pedal notation"
      : null;

  const add = {} as Record<PedalKind, PedalCommandState>;
  for (const kind of SUPPORTED_PEDAL_KINDS) {
    if (baseBlock) {
      add[kind] = disabled(ADD_TOOLTIP[kind], baseBlock);
    } else if (!range.valid) {
      add[kind] = disabled(ADD_TOOLTIP[kind], range.reason ?? "Invalid range");
    } else {
      add[kind] = { enabled: true, tooltip: ADD_TOOLTIP[kind] };
    }
  }

  const remove: PedalCommandState = !partEditable
    ? disabled("Remove pedal", baseBlock ?? "Unavailable")
    : hasSelectedPedal
      ? { enabled: true, tooltip: "Remove selected pedal" }
      : disabled("Remove pedal", "Select a pedal span");

  const style = {} as Record<PedalStyle, PedalCommandState>;
  for (const pedalStyle of SUPPORTED_PEDAL_STYLES) {
    const tooltip = `Pedal style: ${pedalStyle}`;
    if (!partEditable) {
      style[pedalStyle] = disabled(tooltip, baseBlock ?? "Unavailable");
    } else if (!hasSelectedPedal) {
      style[pedalStyle] = disabled(tooltip, "Select a pedal span");
    } else {
      style[pedalStyle] = { enabled: true, tooltip };
    }
  }

  const addChange: PedalCommandState = !partEditable
    ? disabled("Add pedal change", baseBlock ?? "Unavailable")
    : hasSelectedPedal
      ? { enabled: true, tooltip: "Add pedal change" }
      : disabled("Add pedal change", "Select a pedal span");

  const anyEnabled =
    Object.values(add).some((entry) => entry.enabled) ||
    remove.enabled ||
    Object.values(style).some((entry) => entry.enabled) ||
    addChange.enabled;

  return {
    add,
    remove,
    style,
    addChange,
    anyEnabled,
    shortcutsEnabled: partEditable && instrumentSupported,
    rangeValid: range.valid,
    hasSelectedPedal,
    instrumentSupported,
  };
}

export function listPedalInsertCommands(): {
  kind: PedalKind;
  label: string;
}[] {
  return [
    { kind: "sustain", label: "Add Sustain Pedal" },
    { kind: "sostenuto", label: "Add Sostenuto Pedal" },
    { kind: "unaCorda", label: "Add Una Corda" },
  ];
}

export function listPedalStyleCommands(): {
  style: PedalStyle;
  label: string;
}[] {
  return [
    { style: "line", label: "Pedal Style: Line" },
    { style: "text", label: "Pedal Style: Text" },
    { style: "mixed", label: "Pedal Style: Mixed" },
  ];
}
