import { applyUnifiedSuggestion } from "@/lib/unifiedAiSuggestions";
import type { SuggestionApplyState } from "@/lib/aiSuggestions";
import type { AiSuggestion } from "@/types/aiSuggestions";
import type { HarmonyPreviewOverlay } from "@/lib/harmonyLanePreviewStore";

export function confidenceLabel(confidence: number): "High" | "Medium" | "Low" {
  if (confidence >= 80) return "High";
  if (confidence >= 60) return "Medium";
  return "Low";
}

export function canApplyHarmonySuggestion(
  suggestion: AiSuggestion,
  state: SuggestionApplyState & { activeMeasure: number | null }
): { enabled: boolean; reason?: string } {
  const [start, end] = suggestion.measureRange;
  if (start < 0 || end < start) {
    return { enabled: false, reason: "Invalid measure range for this suggestion" };
  }
  if (!suggestion.harmonicRec && !suggestion.beforeAfter) {
    return { enabled: false, reason: "Suggestion data is incomplete — preview only" };
  }
  if (
    suggestion.category === "harmony" &&
    state.activeMeasure != null &&
    (state.activeMeasure < start || state.activeMeasure > end)
  ) {
    // Harmony edits remain valid; selection outside range is informational only
  }
  return { enabled: true };
}

export function buildHarmonyPreviewOverlay(
  suggestion: AiSuggestion,
  state: SuggestionApplyState
): HarmonyPreviewOverlay | null {
  if (suggestion.harmonicRec?.patch?.measureChords) {
    const ghostChords = suggestion.harmonicRec.patch.measureChords;
    return {
      suggestionId: suggestion.id,
      measureRange: suggestion.measureRange,
      ghostChords,
      label: suggestion.actionSummary,
    };
  }

  if (!suggestion.beforeAfter) return null;

  try {
    const patched = applyUnifiedSuggestion(suggestion, state);
    const ghostChords: Record<number, string> = {};
    const [start, end] = suggestion.measureRange;
    for (let m = start; m <= end; m++) {
      const next = patched.measureChords[m];
      const prev = state.measureChords[m];
      if (next && next !== prev) {
        ghostChords[m] = next;
      }
    }
    if (Object.keys(ghostChords).length === 0) {
      return {
        suggestionId: suggestion.id,
        measureRange: suggestion.measureRange,
        ghostChords: {},
        label: suggestion.actionSummary,
      };
    }
    return {
      suggestionId: suggestion.id,
      measureRange: suggestion.measureRange,
      ghostChords,
      label: suggestion.actionSummary,
    };
  } catch {
    return null;
  }
}
