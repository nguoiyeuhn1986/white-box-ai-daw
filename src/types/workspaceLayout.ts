import type { ProductionDockTab } from "@/types/workstationContext";

export const WORKSPACE_PANEL_IDS = [
  "explorer",
  "timeline",
  "score",
  "inspectorContext",
  "inspectorAi",
  "trackManager",
  "mixer",
  "automation",
] as const;

export type WorkspacePanelId = (typeof WORKSPACE_PANEL_IDS)[number];

export interface WorkspacePanelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WorkspacePanelConfig {
  visible: boolean;
  floating: boolean;
  rect: WorkspacePanelRect | null;
}

export interface WorkspaceLayoutState {
  panels: Record<WorkspacePanelId, WorkspacePanelConfig>;
  explorerWidth: number;
  inspectorWidth: number;
  timelineHeight: number;
  bottomHeight: number;
  inspectorAiRatio: number;
  /** Active tab in the unified bottom production dock */
  productionDockTab: ProductionDockTab;
}

export const WORKSPACE_PANEL_LABELS: Record<WorkspacePanelId, string> = {
  explorer: "Explorer",
  timeline: "Timeline",
  score: "Score Editor",
  inspectorContext: "Inspector",
  inspectorAi: "AI",
  trackManager: "Track Manager",
  mixer: "Mixer",
  automation: "Automation",
};

export const DEFAULT_WORKSPACE_LAYOUT: WorkspaceLayoutState = {
  panels: {
    explorer: { visible: true, floating: false, rect: null },
    timeline: { visible: false, floating: false, rect: null },
    score: { visible: true, floating: false, rect: null },
    inspectorContext: { visible: true, floating: false, rect: null },
    inspectorAi: { visible: false, floating: false, rect: null },
    trackManager: { visible: true, floating: false, rect: null },
    mixer: { visible: false, floating: false, rect: null },
    automation: { visible: false, floating: false, rect: null },
  },
  explorerWidth: 228,
  inspectorWidth: 300,
  timelineHeight: 120,
  bottomHeight: 208,
  inspectorAiRatio: 0.42,
  productionDockTab: "tracks",
};

export const WORKSPACE_LAYOUT_LIMITS = {
  explorerWidth: { min: 160, max: 420 },
  inspectorWidth: { min: 220, max: 480 },
  timelineHeight: { min: 80, max: 360 },
  bottomHeight: { min: 120, max: 420 },
  inspectorAiRatio: { min: 0.22, max: 0.65 },
} as const;
