import type { WorkspaceViewMode } from "@/types/workspaceView";

/** VS Code–style zones — each solves a workflow problem, not decoration. */
export const WORKSTATION_ZONES = [
  "activity",
  "navigator",
  "editor",
  "inspector",
  "bottom",
  "status",
] as const;

export type WorkstationZone = (typeof WORKSTATION_ZONES)[number];

export const WORKSTATION_BOTTOM_TABS = [
  "timeline",
  "harmony",
  "versions",
  "tasks",
  "mixer",
  "ai",
] as const;
export type WorkstationBottomTab = (typeof WORKSTATION_BOTTOM_TABS)[number];

export const WORKSTATION_NAV_TABS = ["form", "parts"] as const;
export type WorkstationNavTab = (typeof WORKSTATION_NAV_TABS)[number];

export const WORKSTATION_BOTTOM_TAB_LABELS: Record<WorkstationBottomTab, string> = {
  timeline: "Form Timeline",
  harmony: "Harmony Timeline",
  versions: "Versions",
  tasks: "Tasks",
  mixer: "Mixer",
  ai: "AI Console",
};

export const WORKSTATION_NAV_TAB_LABELS: Record<WorkstationNavTab, string> = {
  form: "Form",
  parts: "Tracks",
};

export interface WorkstationModeConfig {
  /** Primary editor surface for this mode */
  primarySurface:
    | "notation"
    | "full_score"
    | "harmony"
    | "counterpoint"
    | "analysis"
    | "settings";
  /** Show form + parts navigator (left) */
  showNavigator: boolean;
  /** Contextual property inspector (right) */
  showInspector: boolean;
  /** Timeline / mixer / AI bottom dock */
  showBottomPanel: boolean;
  /** Default bottom tab when opening panel */
  defaultBottomTab: WorkstationBottomTab;
  /** Default navigator tab */
  defaultNavTab: WorkstationNavTab;
  /** Workflow problem this mode optimizes */
  workflowFocus: string;
}

export const WORKSTATION_MODE_CONFIG: Record<WorkspaceViewMode, WorkstationModeConfig> =
  {
    compose: {
      primarySurface: "notation",
      showNavigator: true,
      showInspector: true,
      showBottomPanel: true,
      defaultBottomTab: "timeline",
      defaultNavTab: "form",
      workflowFocus: "Thematic drafting and phrase-level editing",
    },
    harmony: {
      primarySurface: "harmony",
      showNavigator: true,
      showInspector: true,
      showBottomPanel: true,
      defaultBottomTab: "harmony",
      defaultNavTab: "form",
      workflowFocus: "Harmonic function, cadence, and chord timeline",
    },
    counterpoint: {
      primarySurface: "counterpoint",
      showNavigator: true,
      showInspector: true,
      showBottomPanel: true,
      defaultBottomTab: "tasks",
      defaultNavTab: "parts",
      workflowFocus: "Voice leading and contrapuntal balance",
    },
    orchestration: {
      primarySurface: "full_score",
      showNavigator: true,
      showInspector: true,
      showBottomPanel: true,
      defaultBottomTab: "mixer",
      defaultNavTab: "parts",
      workflowFocus: "Per-part orchestration and timbral balance",
    },
    analysis: {
      primarySurface: "analysis",
      showNavigator: true,
      showInspector: false,
      showBottomPanel: true,
      defaultBottomTab: "ai",
      defaultNavTab: "form",
      workflowFocus: "Structural analysis and AI recommendations",
    },
    settings: {
      primarySurface: "settings",
      showNavigator: false,
      showInspector: false,
      showBottomPanel: false,
      defaultBottomTab: "timeline",
      defaultNavTab: "form",
      workflowFocus: "Project metadata and library",
    },
  };

export function workstationConfigFor(
  mode: WorkspaceViewMode
): WorkstationModeConfig {
  return WORKSTATION_MODE_CONFIG[mode];
}
