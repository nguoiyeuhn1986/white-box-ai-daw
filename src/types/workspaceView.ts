export const WORKSPACE_VIEW_MODES = [
  "compose",
  "harmony",
  "counterpoint",
  "orchestration",
  "analysis",
  "settings",
] as const;

export type WorkspaceViewMode = (typeof WORKSPACE_VIEW_MODES)[number];

/** @deprecated Legacy modes migrated on read. */
export type LegacyWorkspaceViewMode =
  | "piano_only"
  | "full_score"
  | "split_view"
  | "orchestration_legacy";

export const WORKSPACE_VIEW_LABELS: Record<WorkspaceViewMode, string> = {
  compose: "Compose",
  harmony: "Harmony",
  counterpoint: "Counterpoint",
  orchestration: "Orchestration",
  analysis: "Analysis",
  settings: "Settings",
};

export const WORKSPACE_VIEW_HINTS: Record<WorkspaceViewMode, string> = {
  compose: "Notation editor · form navigator · AI console",
  harmony: "Harmonic timeline · tension · cadences",
  counterpoint: "Voice leading · parts browser · contrapuntal balance",
  orchestration: "Full score · per-part mixer · orchestration",
  analysis: "Structural analysis · AI recommendations",
  settings: "Project · tempo · leitmotif · themes",
};

export const WORKSPACE_VIEW_ICONS: Record<WorkspaceViewMode, string> = {
  compose: "🎹",
  harmony: "♯",
  counterpoint: "≡",
  orchestration: "🎼",
  analysis: "📊",
  settings: "⚙",
};

export interface WorkspaceViewLayout {
  showNotation: boolean;
  showFullScore: boolean;
  /** Collapsed AI workspace rail (compose). */
  showLeftRail: boolean;
  /** Collapsed AI suggestions rail (compose). */
  showRightRail: boolean;
  /** Dedicated analysis workspace instead of score editors. */
  showAnalysisWorkspace: boolean;
  showBottomTimeline: boolean;
  showBottomHarmony: boolean;
  /** Legacy column panels — disabled in dynamic layout. */
  showLeftPanel: boolean;
  showRightPanel: boolean;
  leftFlex: number;
  centerFlex: number;
  rightFlex: number;
  notationFlex: number;
  scoreFlex: number;
}

const BASE_HIDDEN: Omit<
  WorkspaceViewLayout,
  | "showNotation"
  | "showFullScore"
  | "showLeftRail"
  | "showRightRail"
  | "showAnalysisWorkspace"
> = {
  showBottomTimeline: false,
  showBottomHarmony: false,
  showLeftPanel: false,
  showRightPanel: false,
  leftFlex: 0,
  centerFlex: 1,
  rightFlex: 0,
  notationFlex: 0,
  scoreFlex: 0,
};

export const WORKSPACE_VIEW_LAYOUTS: Record<WorkspaceViewMode, WorkspaceViewLayout> =
  {
    compose: {
      ...BASE_HIDDEN,
      showNotation: true,
      showFullScore: false,
      showLeftRail: false,
      showRightRail: true,
      showAnalysisWorkspace: false,
      notationFlex: 1,
    },
    harmony: {
      ...BASE_HIDDEN,
      showNotation: false,
      showFullScore: false,
      showLeftRail: false,
      showRightRail: false,
      showAnalysisWorkspace: false,
    },
    counterpoint: {
      ...BASE_HIDDEN,
      showNotation: false,
      showFullScore: false,
      showLeftRail: false,
      showRightRail: false,
      showAnalysisWorkspace: false,
    },
    orchestration: {
      ...BASE_HIDDEN,
      showNotation: false,
      showFullScore: true,
      showLeftRail: false,
      showRightRail: false,
      showAnalysisWorkspace: false,
      scoreFlex: 1,
    },
    analysis: {
      ...BASE_HIDDEN,
      showNotation: false,
      showFullScore: false,
      showLeftRail: false,
      showRightRail: false,
      showAnalysisWorkspace: true,
    },
    settings: {
      ...BASE_HIDDEN,
      showNotation: false,
      showFullScore: false,
      showLeftRail: false,
      showRightRail: false,
      showAnalysisWorkspace: false,
    },
  };

export const DEFAULT_WORKSPACE_VIEW: WorkspaceViewMode = "compose";

export const LEGACY_WORKSPACE_VIEW_MAP: Record<string, WorkspaceViewMode> = {
  piano_only: "compose",
  full_score: "orchestration",
  split_view: "compose",
  orchestration: "orchestration",
};

export function normalizeWorkspaceViewMode(
  raw: string | null | undefined
): WorkspaceViewMode {
  if (
    raw === "compose" ||
    raw === "harmony" ||
    raw === "counterpoint" ||
    raw === "orchestration" ||
    raw === "analysis" ||
    raw === "settings"
  ) {
    return raw;
  }
  if (raw && LEGACY_WORKSPACE_VIEW_MAP[raw]) {
    return LEGACY_WORKSPACE_VIEW_MAP[raw];
  }
  return DEFAULT_WORKSPACE_VIEW;
}
