import { getComposerFocusSnapshot } from "@/lib/composerFocusStore";
import {
  getScoreEditorViewSnapshot,
  setAiSuggestionsVisible,
  setFocusInspectorVisible,
  setHarmonyLaneExpanded,
  setTrackControlLaneVisible,
} from "@/lib/scoreEditorViewStore";
import {
  getWorkspaceLayoutSnapshot,
  setWorkspacePanelVisible,
  toggleProductionDockTab,
  toggleWorkspacePanel,
} from "@/lib/workspaceLayoutStore";
import type { WorkstationBottomTab } from "@/types/compositionWorkstation";
import type { ProductionDockTab } from "@/types/workstationContext";
import type { WorkspacePanelId } from "@/types/workspacePanels";

function gridPanelVisible(
  panelId: keyof ReturnType<typeof getWorkspaceLayoutSnapshot>["panels"]
): boolean {
  const panel = getWorkspaceLayoutSnapshot().panels[panelId];
  return panel.visible && !panel.floating;
}

export function isWorkspaceMenuPanelVisible(panelId: WorkspacePanelId): boolean {
  switch (panelId) {
    case "explorer":
      return gridPanelVisible("explorer");
    case "timeline":
      return gridPanelVisible("timeline");
    case "inspector":
      return gridPanelVisible("inspectorContext");
    case "harmonyLane": {
      const view = getScoreEditorViewSnapshot();
      return view.harmonyLaneExpanded;
    }
    case "aiSuggestions":
      return getScoreEditorViewSnapshot().aiSuggestionsVisible;
    case "trackManager":
      return (
        gridPanelVisible("trackManager") &&
        getWorkspaceLayoutSnapshot().productionDockTab === "tracks"
      );
    case "mixer":
      return (
        gridPanelVisible("trackManager") &&
        getWorkspaceLayoutSnapshot().productionDockTab === "mixer"
      );
    case "automation":
      return (
        gridPanelVisible("trackManager") &&
        getWorkspaceLayoutSnapshot().productionDockTab === "automation"
      );
    case "trackControlLane":
      return getScoreEditorViewSnapshot().trackControlLaneVisible;
    default:
      return false;
  }
}

export function toggleWorkspaceMenuPanel(panelId: WorkspacePanelId): void {
  switch (panelId) {
    case "explorer":
      toggleWorkspacePanel("explorer");
      return;
    case "timeline":
      toggleWorkspacePanel("timeline");
      return;
    case "inspector":
      if (getComposerFocusSnapshot()) {
        const next = !getScoreEditorViewSnapshot().focusInspectorVisible;
        setFocusInspectorVisible(next);
        setWorkspacePanelVisible("inspectorContext", next, { persist: false });
        return;
      }
      toggleWorkspacePanel("inspectorContext");
      return;
    case "harmonyLane":
      setHarmonyLaneExpanded(!getScoreEditorViewSnapshot().harmonyLaneExpanded);
      return;
    case "aiSuggestions":
      setAiSuggestionsVisible(!getScoreEditorViewSnapshot().aiSuggestionsVisible);
      return;
    case "trackManager":
      toggleProductionDockTab("tracks");
      return;
    case "mixer":
      toggleProductionDockTab("mixer");
      return;
    case "automation":
      toggleProductionDockTab("automation");
      return;
    case "trackControlLane":
      setTrackControlLaneVisible(
        !getScoreEditorViewSnapshot().trackControlLaneVisible
      );
      return;
    default:
      return;
  }
}

export function showWorkspaceMenuPanel(panelId: WorkspacePanelId): void {
  if (isWorkspaceMenuPanelVisible(panelId)) return;
  toggleWorkspaceMenuPanel(panelId);
}

/** Score sub-panels hidden while Focus Score Mode is active regardless of prefs. */
export function isScoreSubPanelRendered(panelId: WorkspacePanelId): boolean {
  if (getComposerFocusSnapshot()) {
    if (
      panelId === "harmonyLane" ||
      panelId === "aiSuggestions" ||
      panelId === "trackControlLane"
    ) {
      return false;
    }
  }
  return isWorkspaceMenuPanelVisible(panelId);
}

export function timelineDockTabForPanel(
  panelId: WorkspacePanelId
): WorkstationBottomTab | null {
  if (panelId === "timeline") return "timeline";
  return null;
}

export function productionDockTabForPanel(
  panelId: WorkspacePanelId
): ProductionDockTab | null {
  if (panelId === "trackManager") return "tracks";
  if (panelId === "mixer") return "mixer";
  if (panelId === "automation") return "automation";
  return null;
}
