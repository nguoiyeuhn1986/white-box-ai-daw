import type { WorkspaceLayoutState, WorkspacePanelId } from "@/types/workspaceLayout";
import type { PanelVisibilityState } from "@/types/workstationContext";

/** Snapshot of all docked panel visibility for tests and debug HUDs. */
export function panelVisibilitySnapshot(
  layout: WorkspaceLayoutState
): PanelVisibilityState[] {
  return (Object.keys(layout.panels) as WorkspacePanelId[]).map((panelId) => ({
    panelId,
    visible: layout.panels[panelId].visible,
    floating: layout.panels[panelId].floating,
  }));
}
