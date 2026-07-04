export const PANEL_IDS = [
  "ai_dashboard",
  "ai_conductor",
  "ai_workspace",
  "global_timeline",
  "harmony_analysis",
  "notation",
  "full_score",
  "mixer",
] as const;

export type PanelId = (typeof PANEL_IDS)[number];

export const PANEL_LABELS: Record<PanelId, string> = {
  ai_dashboard: "AI Dashboard",
  ai_conductor: "AI Conductor",
  ai_workspace: "AI Workspace",
  global_timeline: "Global Timeline",
  harmony_analysis: "Harmony Framework",
  notation: "Notation",
  full_score: "Full Score",
  mixer: "Mixer",
};

/** Defaults tuned for lower first-screen density. */
export const DEFAULT_PANEL_OPEN: Record<PanelId, boolean> = {
  ai_dashboard: false,
  ai_conductor: false,
  ai_workspace: true,
  global_timeline: true,
  harmony_analysis: false,
  notation: true,
  full_score: false,
  mixer: false,
};

export type PanelLayoutState = Record<PanelId, boolean>;
