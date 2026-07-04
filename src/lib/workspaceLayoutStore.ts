import {
  clampWorkspaceLayout,
  defaultFloatRect,
  loadWorkspaceLayout,
  saveWorkspaceLayout,
} from "@/lib/workspaceLayoutStorage";
import type {
  WorkspaceLayoutState,
  WorkspacePanelId,
  WorkspacePanelRect,
} from "@/types/workspaceLayout";
import {
  getWorkstationBottomTabSnapshot,
  setWorkstationBottomTab,
} from "@/lib/workstationStore";
import type { WorkstationBottomTab } from "@/types/compositionWorkstation";
import type { ProductionDockTab } from "@/types/workstationContext";
import { DEFAULT_WORKSPACE_LAYOUT } from "@/types/workspaceLayout";

let layout: WorkspaceLayoutState = structuredClone(DEFAULT_WORKSPACE_LAYOUT);
let cachedSnapshot: WorkspaceLayoutState = structuredClone(DEFAULT_WORKSPACE_LAYOUT);
const SERVER_SNAPSHOT: WorkspaceLayoutState = structuredClone(DEFAULT_WORKSPACE_LAYOUT);
const listeners = new Set<() => void>();

function emit(): void {
  cachedSnapshot = layout;
  for (const listener of listeners) listener();
}

if (typeof localStorage !== "undefined") {
  layout = loadWorkspaceLayout();
  cachedSnapshot = structuredClone(layout);
}

export function getWorkspaceLayoutSnapshot(): WorkspaceLayoutState {
  return cachedSnapshot;
}

export function getWorkspaceLayoutServerSnapshot(): WorkspaceLayoutState {
  return SERVER_SNAPSHOT;
}

export function subscribeWorkspaceLayout(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function hydrateWorkspaceLayout(): void {
  const next = loadWorkspaceLayout();
  layout = next;
  emit();
}

function commit(next: WorkspaceLayoutState, persist = true): void {
  layout = clampWorkspaceLayout(next);
  cachedSnapshot = structuredClone(layout);
  if (persist) {
    saveWorkspaceLayout(layout);
  }
  emit();
}

export function setWorkspaceDimension(
  key: "explorerWidth" | "inspectorWidth" | "timelineHeight" | "bottomHeight" | "inspectorAiRatio",
  value: number
): void {
  commit({ ...layout, [key]: value });
}

export function toggleWorkspacePanel(panelId: WorkspacePanelId): void {
  if (
    panelId === "trackManager" ||
    panelId === "mixer" ||
    panelId === "automation"
  ) {
    const tab: ProductionDockTab =
      panelId === "mixer"
        ? "mixer"
        : panelId === "automation"
          ? "automation"
          : "tracks";
    toggleProductionDockTab(tab);
    return;
  }

  const panel = layout.panels[panelId];
  commit({
    ...layout,
    panels: {
      ...layout.panels,
      [panelId]: { ...panel, visible: !panel.visible },
    },
  });
}

export function isProductionDockVisible(): boolean {
  return layout.panels.trackManager.visible;
}

export function setProductionDockTab(tab: ProductionDockTab): void {
  commit({
    ...layout,
    productionDockTab: tab,
    panels: {
      ...layout.panels,
      trackManager: { ...layout.panels.trackManager, visible: true },
    },
  });
}

export function showProductionDockTab(tab: ProductionDockTab): void {
  setProductionDockTab(tab);
}

export function toggleProductionDockTab(tab: ProductionDockTab): void {
  const visible = layout.panels.trackManager.visible;
  const sameTab = layout.productionDockTab === tab;
  if (visible && sameTab) {
    commit({
      ...layout,
      panels: {
        ...layout.panels,
        trackManager: { ...layout.panels.trackManager, visible: false },
      },
    });
    return;
  }
  setProductionDockTab(tab);
}

export function setWorkspacePanelVisible(
  panelId: WorkspacePanelId,
  visible: boolean,
  options?: { persist?: boolean }
): void {
  commit(
    {
      ...layout,
      panels: {
        ...layout.panels,
        [panelId]: { ...layout.panels[panelId], visible },
      },
    },
    options?.persist ?? true
  );
}

export function floatWorkspacePanel(panelId: WorkspacePanelId): void {
  const panel = layout.panels[panelId];
  commit({
    ...layout,
    panels: {
      ...layout.panels,
      [panelId]: {
        ...panel,
        floating: true,
        visible: true,
        rect: panel.rect ?? defaultFloatRect(panelId),
      },
    },
  });
}

export function dockWorkspacePanel(panelId: WorkspacePanelId): void {
  commit({
    ...layout,
    panels: {
      ...layout.panels,
      [panelId]: {
        ...layout.panels[panelId],
        floating: false,
        visible: true,
        rect: null,
      },
    },
  });
}

export function setWorkspacePanelFloatRect(
  panelId: WorkspacePanelId,
  rect: WorkspacePanelRect
): void {
  commit({
    ...layout,
    panels: {
      ...layout.panels,
      [panelId]: {
        ...layout.panels[panelId],
        rect,
      },
    },
  });
}

export function showTimelineDockTab(tab: WorkstationBottomTab): void {
  setWorkspacePanelVisible("timeline", true);
  setWorkstationBottomTab(tab);
}

export function toggleTimelineDockTab(tab: WorkstationBottomTab): void {
  const panel = layout.panels.timeline;
  const currentTab = getWorkstationBottomTabSnapshot();
  if (panel.visible && !panel.floating && currentTab === tab) {
    setWorkspacePanelVisible("timeline", false);
  } else {
    showTimelineDockTab(tab);
  }
}

export function resetWorkspaceLayout(): void {
  commit(structuredClone(DEFAULT_WORKSPACE_LAYOUT));
}

export function applyWorkspaceLayoutState(
  next: WorkspaceLayoutState,
  options?: { persist?: boolean }
): void {
  commit(structuredClone(next), options?.persist ?? true);
}

/** Test-only */
export function resetWorkspaceLayoutForTests(): void {
  layout = structuredClone(DEFAULT_WORKSPACE_LAYOUT);
  cachedSnapshot = layout;
  emit();
}
