"use client";

import { useComposerFocus } from "@/hooks/useComposerFocus";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { useWorkspaceLayout } from "@/hooks/useWorkspaceLayout";
import type { WorkspacePanelId } from "@/types/workspacePanels";

function useScoreEditorViewExternal() {
  return useScoreEditorView();
}

/** Reactive visibility for score sub-panels (harmony lane, AI suggestions, track control). */
export function useScoreSubPanelVisible(panelId: WorkspacePanelId): boolean {
  const { active: focusScore } = useComposerFocus();
  const {
    harmonyLaneExpanded,
    aiSuggestionsVisible,
    trackControlLaneVisible,
  } = useScoreEditorViewExternal();

  if (focusScore) {
    if (
      panelId === "harmonyLane" ||
      panelId === "aiSuggestions" ||
      panelId === "trackControlLane"
    ) {
      return false;
    }
  }

  switch (panelId) {
    case "harmonyLane":
      return harmonyLaneExpanded;
    case "aiSuggestions":
      return aiSuggestionsVisible;
    case "trackControlLane":
      return trackControlLaneVisible;
    default:
      return true;
  }
}

/** Reactive visibility for any view-menu panel. */
export function useWorkspaceMenuPanelVisible(panelId: WorkspacePanelId): boolean {
  const layout = useWorkspaceLayout();
  const {
    harmonyLaneExpanded,
    aiSuggestionsVisible,
    trackControlLaneVisible,
  } = useScoreEditorViewExternal();

  switch (panelId) {
    case "explorer": {
      const p = layout.panels.explorer;
      return p.visible && !p.floating;
    }
    case "timeline": {
      const p = layout.panels.timeline;
      return p.visible && !p.floating;
    }
    case "inspector": {
      const p = layout.panels.inspectorContext;
      return p.visible && !p.floating;
    }
    case "harmonyLane":
      return harmonyLaneExpanded;
    case "aiSuggestions":
      return aiSuggestionsVisible;
    case "trackManager":
      return (
        layout.panels.trackManager.visible &&
        !layout.panels.trackManager.floating &&
        layout.productionDockTab === "tracks"
      );
    case "mixer":
      return (
        layout.panels.trackManager.visible &&
        !layout.panels.trackManager.floating &&
        layout.productionDockTab === "mixer"
      );
    case "automation":
      return (
        layout.panels.trackManager.visible &&
        !layout.panels.trackManager.floating &&
        layout.productionDockTab === "automation"
      );
    case "trackControlLane":
      return trackControlLaneVisible;
    default:
      return false;
  }
}

export function useFocusInspectorVisible(): boolean {
  const { focusInspectorVisible } = useScoreEditorView();
  return focusInspectorVisible;
}
