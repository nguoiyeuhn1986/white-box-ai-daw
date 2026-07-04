import type { PanelLayoutState } from "@/types/panelLayout";
import type { WorkspaceViewLayout, WorkspaceViewMode } from "@/types/workspaceView";

export interface ComposerFocusSnapshot {
  workspaceView: WorkspaceViewMode;
  panelLayout: PanelLayoutState;
  workspaceLayout?: import("@/types/workspaceLayout").WorkspaceLayoutState;
  composeMainTab?: import("@/types/composeMainTab").ComposeMainTabId;
  scoreEditorView?: import("@/lib/scoreEditorViewStore").ScoreEditorViewState;
}

/** Layout used while Focus Score Mode is active — score editor only, no chrome rails. */
export const COMPOSER_FOCUS_LAYOUT: WorkspaceViewLayout = {
  showNotation: true,
  showFullScore: false,
  showLeftRail: false,
  showRightRail: false,
  showAnalysisWorkspace: false,
  showBottomTimeline: false,
  showBottomHarmony: false,
  showLeftPanel: false,
  showRightPanel: false,
  leftFlex: 0,
  centerFlex: 1,
  rightFlex: 0,
  notationFlex: 1,
  scoreFlex: 0,
};
