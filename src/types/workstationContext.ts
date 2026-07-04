import type { AiSuggestion } from "@/types/aiSuggestions";
import type { InspectorContextKind } from "@/types/compositionInspector";
import type { ProjectNode } from "@/types/projectExplorer";
import type { TrackFamily } from "@/types/music";
import type { WorkspacePanelId } from "@/types/workspaceLayout";

/** Unified selection context driving inspector + status bar. */
export interface SelectionContext {
  selectedProjectNodeId: string | null;
  selectedNoteIds: string[];
  activeTrack: TrackFamily;
  activeInstrument: string;
  activeMeasure: number | null;
}

/** Maps selection context to inspector panel mode. */
export interface InspectorSelectionMapping {
  contextKind: InspectorContextKind;
  nodeType: ProjectNode["type"] | "note" | "chord" | "measure" | "rest" | "range" | "track";
  nodeId: string | null;
}

/** Dockable panel visibility snapshot (persisted via workspaceLayoutStore). */
export interface PanelVisibilityState {
  panelId: WorkspacePanelId;
  visible: boolean;
  floating: boolean;
}

export type ProductionDockTab = "tracks" | "mixer" | "automation";

export const PRODUCTION_DOCK_TAB_LABELS: Record<ProductionDockTab, string> = {
  tracks: "Track Manager",
  mixer: "Mixer",
  automation: "Automation",
};

/** Harmony timeline / copilot event for cross-panel sync. */
export interface HarmonyEvent {
  id: string;
  measure: number;
  kind: "chord_change" | "cadence" | "modulation" | "tension_peak";
  label: string;
  roman?: string;
}

/** Re-export AI suggestion card shape for workstation modules. */
export type WorkstationAiSuggestion = AiSuggestion;

export interface WorkstationKeyboardShortcut {
  key: string;
  label: string;
  action: string;
}

export const WORKSTATION_KEYBOARD_SHORTCUTS: WorkstationKeyboardShortcut[] = [
  { key: "F", label: "Focus Score", action: "toggleComposerFocus" },
  { key: "E", label: "Explorer", action: "togglePanel:explorer" },
  { key: "I", label: "Inspector", action: "togglePanel:inspectorContext" },
  { key: "H", label: "Harmony Timeline", action: "toggleTimeline:harmony" },
  { key: "T", label: "Track Manager", action: "toggleProductionDock:tracks" },
  { key: "M", label: "Mixer", action: "toggleProductionDock:mixer" },
  { key: "A", label: "AI Suggestions", action: "openAiSuggestions" },
];
