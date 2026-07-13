/**
 * Phase 2F.6E — Command availability for explicit arpeggio notation.
 * Current Part only; Full Score remains read-only.
 */

import type { Tracks } from "@/types/music";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import {
  emptyPerformanceMarkState,
  SUPPORTED_ARPEGGIO_DIRECTIONS,
  SUPPORTED_ARPEGGIO_STYLES,
  type ArpeggioDirection,
  type ArpeggioStyle,
  type PerformanceMarkState,
} from "@/types/performanceMarks";

export type ArpeggioCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type ArpeggioCommandsAvailability = {
  addNormal: ArpeggioCommandState;
  addStraight: ArpeggioCommandState;
  remove: ArpeggioCommandState;
  direction: Record<ArpeggioDirection, ArpeggioCommandState>;
  style: Record<ArpeggioStyle, ArpeggioCommandState>;
  spansStaves: ArpeggioCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  hasSelectedArpeggio: boolean;
  chordAvailable: boolean;
};

export type ResolveArpeggioCommandsInput = {
  layoutMode: ScoreLayoutMode;
  selectedNoteIds: readonly string[];
  selectedArpeggioId?: string | null;
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  performanceMarks?: PerformanceMarkState | null;
  tracks?: Tracks | null;
  activeInstrument?: string | null;
};

function disabled(tooltip: string, reason: string): ArpeggioCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function selectionIntersectsArpeggio(
  marks: PerformanceMarkState,
  selectedNoteIds: readonly string[]
): boolean {
  if (selectedNoteIds.length === 0) return false;
  const selected = new Set(selectedNoteIds.map(String));
  for (const mark of Object.values(marks.arpeggios)) {
    if (mark.targetNoteIds.some((id) => selected.has(String(id)))) {
      return true;
    }
  }
  return false;
}

export function resolveArpeggioCommands(
  input: ResolveArpeggioCommandsInput
): ArpeggioCommandsAvailability {
  const marks =
    input.performanceMarks ??
    input.orchestralDocument?.performanceMarks ??
    emptyPerformanceMarkState();
  const selectedId = input.selectedArpeggioId
    ? String(input.selectedArpeggioId)
    : null;
  const hasSelectedArpeggio = Boolean(
    selectedId && marks.arpeggios[selectedId]
  );
  const partEditable =
    input.layoutMode === "part" && input.scoreEditorFocused;

  const makeAllDisabled = (reason: string): ArpeggioCommandsAvailability => {
    const direction = {} as Record<ArpeggioDirection, ArpeggioCommandState>;
    const style = {} as Record<ArpeggioStyle, ArpeggioCommandState>;
    for (const entry of SUPPORTED_ARPEGGIO_DIRECTIONS) {
      direction[entry] = disabled(`Direction: ${entry}`, reason);
    }
    for (const entry of SUPPORTED_ARPEGGIO_STYLES) {
      style[entry] = disabled(`Style: ${entry}`, reason);
    }
    return {
      addNormal: disabled("Add arpeggio", reason),
      addStraight: disabled("Add rolled chord", reason),
      remove: disabled("Remove arpeggio", reason),
      direction,
      style,
      spansStaves: disabled("Span paired staves", reason),
      anyEnabled: false,
      shortcutsEnabled: false,
      hasSelectedArpeggio,
      chordAvailable: false,
    };
  };

  if (!partEditable) {
    return makeAllDisabled(
      input.layoutMode === "full"
        ? "Full Score is read-only"
        : "Score editor is not focused"
    );
  }

  const selectionCount = new Set(input.selectedNoteIds.map(String)).size;
  const chordAvailable = selectionCount >= 2;
  const hasIntersecting = selectionIntersectsArpeggio(
    marks,
    input.selectedNoteIds
  );
  const canMutate = hasSelectedArpeggio || hasIntersecting;

  const direction = {} as Record<ArpeggioDirection, ArpeggioCommandState>;
  for (const entry of SUPPORTED_ARPEGGIO_DIRECTIONS) {
    direction[entry] = canMutate
      ? { enabled: true, tooltip: `Direction: ${entry}` }
      : disabled(
          `Direction: ${entry}`,
          "Select an arpeggio or chord to change direction"
        );
  }

  const style = {} as Record<ArpeggioStyle, ArpeggioCommandState>;
  for (const entry of SUPPORTED_ARPEGGIO_STYLES) {
    style[entry] = canMutate
      ? { enabled: true, tooltip: `Style: ${entry}` }
      : disabled(
          `Style: ${entry}`,
          "Select an arpeggio or chord to change style"
        );
  }

  const addNormal = chordAvailable
    ? { enabled: true, tooltip: "Add arpeggio" }
    : disabled("Add arpeggio", "Select a chord (≥2 notes) to add an arpeggio");
  const addStraight = chordAvailable
    ? { enabled: true, tooltip: "Add rolled chord" }
    : disabled(
        "Add rolled chord",
        "Select a chord (≥2 notes) to add a rolled chord"
      );
  const remove: ArpeggioCommandState = canMutate
    ? { enabled: true, tooltip: "Remove arpeggio" }
    : disabled("Remove arpeggio", "Select an arpeggio or chord to remove");
  const spansStaves: ArpeggioCommandState = canMutate
    ? { enabled: true, tooltip: "Span paired staves" }
    : disabled(
        "Span paired staves",
        "Select an arpeggio or chord to toggle cross-staff span"
      );

  const anyEnabled =
    addNormal.enabled ||
    addStraight.enabled ||
    remove.enabled ||
    Object.values(direction).some((entry) => entry.enabled) ||
    Object.values(style).some((entry) => entry.enabled) ||
    spansStaves.enabled;

  return {
    addNormal,
    addStraight,
    remove,
    direction,
    style,
    spansStaves,
    anyEnabled,
    shortcutsEnabled: partEditable && anyEnabled,
    hasSelectedArpeggio,
    chordAvailable,
  };
}

export function listArpeggioInsertCommands(): {
  style: ArpeggioStyle;
  label: string;
}[] {
  return [
    { style: "normal", label: "Add Arpeggio" },
    { style: "straight", label: "Add Rolled Chord" },
  ];
}

export function listArpeggioDirectionCommands(): {
  direction: ArpeggioDirection;
  label: string;
}[] {
  return SUPPORTED_ARPEGGIO_DIRECTIONS.map((direction) => ({
    direction,
    label:
      direction === "none"
        ? "Direction None"
        : direction === "up"
          ? "Direction Up"
          : "Direction Down",
  }));
}

export function listArpeggioStyleCommands(): {
  style: ArpeggioStyle;
  label: string;
}[] {
  return SUPPORTED_ARPEGGIO_STYLES.map((style) => ({
    style,
    label: style === "normal" ? "Style Normal" : "Style Straight",
  }));
}
