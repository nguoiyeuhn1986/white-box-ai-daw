/** View-menu panel identifiers (unified across grid + score sub-panels). */
export type WorkspacePanelId =
  | "explorer"
  | "timeline"
  | "inspector"
  | "harmonyLane"
  | "aiSuggestions"
  | "trackManager"
  | "mixer"
  | "automation"
  | "trackControlLane";

export const WORKSPACE_PANEL_MENU_IDS: WorkspacePanelId[] = [
  "explorer",
  "timeline",
  "inspector",
  "harmonyLane",
  "aiSuggestions",
  "trackManager",
  "mixer",
  "automation",
  "trackControlLane",
];

export const WORKSPACE_PANEL_LABELS: Record<WorkspacePanelId, string> = {
  explorer: "Project Explorer",
  timeline: "Timeline",
  inspector: "Inspector",
  harmonyLane: "Harmony Lane",
  aiSuggestions: "AI Suggestions",
  trackManager: "Track Manager",
  mixer: "Mixer",
  automation: "Automation",
  trackControlLane: "Track Control Lane",
};

/** Keyboard shortcuts shown in the View menu where applicable. */
export const WORKSPACE_PANEL_SHORTCUTS: Partial<Record<WorkspacePanelId, string>> = {
  explorer: "E",
  inspector: "I",
  harmonyLane: "Shift+H",
  aiSuggestions: "A",
  trackManager: "T",
  mixer: "M",
};
