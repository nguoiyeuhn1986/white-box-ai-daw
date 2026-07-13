/**
 * Phase 2F.6D — Command availability for explicit tremolo notation.
 * Current Part only; Full Score remains read-only.
 * Availability never inspects pitch content beyond selection size.
 */

import type { Tracks } from "@/types/music";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import {
  emptyPerformanceMarkState,
  pitchedEventTargetNoteIds,
  SUPPORTED_TREMOLO_STROKES,
  type PerformanceMarkState,
  type TremoloStrokes,
} from "@/types/performanceMarks";

export type TremoloCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type TremoloCommandsAvailability = {
  addSingle: Record<TremoloStrokes, TremoloCommandState>;
  createBetween: Record<TremoloStrokes, TremoloCommandState>;
  remove: TremoloCommandState;
  setStrokes: Record<TremoloStrokes, TremoloCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  hasSelectedTremolo: boolean;
  singleAvailable: boolean;
  betweenAvailable: boolean;
};

const ADD_SINGLE_TOOLTIP: Record<TremoloStrokes, string> = {
  1: "Add tremolo 1",
  2: "Add tremolo 2",
  3: "Add tremolo 3",
  4: "Add tremolo 4",
};

const CREATE_BETWEEN_TOOLTIP: Record<TremoloStrokes, string> = {
  1: "Between tremolo 1",
  2: "Between tremolo 2",
  3: "Between tremolo 3",
  4: "Between tremolo 4",
};

const SET_STROKES_TOOLTIP: Record<TremoloStrokes, string> = {
  1: "Set tremolo strokes: 1",
  2: "Set tremolo strokes: 2",
  3: "Set tremolo strokes: 3",
  4: "Set tremolo strokes: 4",
};

export type ResolveTremoloCommandsInput = {
  layoutMode: ScoreLayoutMode;
  selectedNoteIds: readonly string[];
  selectedTremoloId?: string | null;
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  performanceMarks?: PerformanceMarkState | null;
  tracks?: Tracks | null;
  activeInstrument?: string | null;
};

function disabled(tooltip: string, reason: string): TremoloCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function selectionIntersectsTremolo(
  marks: PerformanceMarkState,
  selectedNoteIds: readonly string[]
): boolean {
  if (selectedNoteIds.length === 0) return false;
  const selected = new Set(selectedNoteIds.map(String));
  for (const mark of Object.values(marks.tremolos)) {
    if (mark.mark === "singleTremolo") {
      if (pitchedEventTargetNoteIds(mark.target).some((id) => selected.has(id))) {
        return true;
      }
      continue;
    }
    const ids = [
      ...pitchedEventTargetNoteIds(mark.firstTarget),
      ...pitchedEventTargetNoteIds(mark.secondTarget),
    ];
    if (ids.some((id) => selected.has(id))) return true;
  }
  return false;
}

export function resolveTremoloCommands(
  input: ResolveTremoloCommandsInput
): TremoloCommandsAvailability {
  const marks =
    input.performanceMarks ??
    input.orchestralDocument?.performanceMarks ??
    emptyPerformanceMarkState();
  const selectedId = input.selectedTremoloId
    ? String(input.selectedTremoloId)
    : null;
  const hasSelectedTremolo = Boolean(
    selectedId && marks.tremolos[selectedId]
  );
  const partEditable =
    input.layoutMode === "part" && input.scoreEditorFocused;

  const makeAllDisabled = (
    reason: string
  ): TremoloCommandsAvailability => {
    const addSingle = {} as Record<TremoloStrokes, TremoloCommandState>;
    const createBetween = {} as Record<TremoloStrokes, TremoloCommandState>;
    const setStrokes = {} as Record<TremoloStrokes, TremoloCommandState>;
    for (const strokes of SUPPORTED_TREMOLO_STROKES) {
      addSingle[strokes] = disabled(ADD_SINGLE_TOOLTIP[strokes], reason);
      createBetween[strokes] = disabled(
        CREATE_BETWEEN_TOOLTIP[strokes],
        reason
      );
      setStrokes[strokes] = disabled(SET_STROKES_TOOLTIP[strokes], reason);
    }
    return {
      addSingle,
      createBetween,
      setStrokes,
      remove: disabled("Remove tremolo", reason),
      anyEnabled: false,
      shortcutsEnabled: false,
      hasSelectedTremolo,
      singleAvailable: false,
      betweenAvailable: false,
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

  const singleAvailable = selectionCount >= 1;
  const betweenAvailable = selectionCount >= 2;
  const hasIntersecting = selectionIntersectsTremolo(
    marks,
    input.selectedNoteIds
  );

  const addSingle = {} as Record<TremoloStrokes, TremoloCommandState>;
  const createBetween = {} as Record<TremoloStrokes, TremoloCommandState>;
  const setStrokes = {} as Record<TremoloStrokes, TremoloCommandState>;

  for (const strokes of SUPPORTED_TREMOLO_STROKES) {
    addSingle[strokes] = singleAvailable
      ? { enabled: true, tooltip: ADD_SINGLE_TOOLTIP[strokes] }
      : disabled(
          ADD_SINGLE_TOOLTIP[strokes],
          "Select a note or chord to add a tremolo"
        );
    createBetween[strokes] = betweenAvailable
      ? { enabled: true, tooltip: CREATE_BETWEEN_TOOLTIP[strokes] }
      : disabled(
          CREATE_BETWEEN_TOOLTIP[strokes],
          "Select two pitched events to create a between-tremolo"
        );
    setStrokes[strokes] =
      hasSelectedTremolo || hasIntersecting
        ? { enabled: true, tooltip: SET_STROKES_TOOLTIP[strokes] }
        : disabled(
            SET_STROKES_TOOLTIP[strokes],
            "Select a tremolo to change strokes"
          );
  }

  const remove: TremoloCommandState =
    hasSelectedTremolo || hasIntersecting
      ? { enabled: true, tooltip: "Remove tremolo" }
      : disabled("Remove tremolo", "Select a tremolo or note to remove");

  const anyEnabled =
    Object.values(addSingle).some((entry) => entry.enabled) ||
    Object.values(createBetween).some((entry) => entry.enabled) ||
    Object.values(setStrokes).some((entry) => entry.enabled) ||
    remove.enabled;

  return {
    addSingle,
    createBetween,
    setStrokes,
    remove,
    anyEnabled,
    shortcutsEnabled: partEditable && anyEnabled,
    hasSelectedTremolo,
    singleAvailable,
    betweenAvailable,
  };
}

export function listTremoloStrokeCommands(): {
  strokes: TremoloStrokes;
  label: string;
}[] {
  return SUPPORTED_TREMOLO_STROKES.map((strokes) => ({
    strokes,
    label: `Tremolo ${strokes}`,
  }));
}

export function listBetweenTremoloCommands(): {
  strokes: TremoloStrokes;
  label: string;
}[] {
  return SUPPORTED_TREMOLO_STROKES.map((strokes) => ({
    strokes,
    label: `Between ${strokes}`,
  }));
}
