import type { ProductionDockTab } from "@/types/workstationContext";
import {
  DEFAULT_WORKSPACE_LAYOUT,
  WORKSPACE_LAYOUT_LIMITS,
  WORKSPACE_PANEL_IDS,
  type WorkspaceLayoutState,
  type WorkspacePanelId,
  type WorkspacePanelRect,
} from "@/types/workspaceLayout";

const STORAGE_KEY = "white-box-workspace-layout-v1";

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function loadWorkspaceLayout(): WorkspaceLayoutState {
  if (typeof localStorage === "undefined") {
    return structuredClone(DEFAULT_WORKSPACE_LAYOUT);
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_WORKSPACE_LAYOUT);

    const parsed = JSON.parse(raw) as Partial<WorkspaceLayoutState>;
    const merged = structuredClone(DEFAULT_WORKSPACE_LAYOUT);

    if (typeof parsed.explorerWidth === "number") {
      merged.explorerWidth = parsed.explorerWidth;
    }
    if (typeof parsed.inspectorWidth === "number") {
      merged.inspectorWidth = parsed.inspectorWidth;
    }
    if (typeof parsed.timelineHeight === "number") {
      merged.timelineHeight = parsed.timelineHeight;
    }
    if (typeof parsed.bottomHeight === "number") {
      merged.bottomHeight = parsed.bottomHeight;
    }
    if (typeof parsed.inspectorAiRatio === "number") {
      merged.inspectorAiRatio = parsed.inspectorAiRatio;
    }

    if (typeof parsed.productionDockTab === "string") {
      merged.productionDockTab = parsed.productionDockTab as ProductionDockTab;
    }

    if (parsed.panels) {
      for (const id of WORKSPACE_PANEL_IDS) {
        const p = parsed.panels[id];
        if (!p) continue;
        merged.panels[id] = {
          visible: p.visible ?? merged.panels[id].visible,
          floating: p.floating ?? false,
          rect: p.rect ?? null,
        };
      }
    }

    return merged;
  } catch {
    return structuredClone(DEFAULT_WORKSPACE_LAYOUT);
  }
}

export function saveWorkspaceLayout(state: WorkspaceLayoutState): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export function clampWorkspaceLayout(state: WorkspaceLayoutState): WorkspaceLayoutState {
  const L = WORKSPACE_LAYOUT_LIMITS;
  return {
    ...state,
    explorerWidth: clamp(
      state.explorerWidth,
      L.explorerWidth.min,
      L.explorerWidth.max
    ),
    inspectorWidth: clamp(
      state.inspectorWidth,
      L.inspectorWidth.min,
      L.inspectorWidth.max
    ),
    timelineHeight: clamp(
      state.timelineHeight,
      L.timelineHeight.min,
      L.timelineHeight.max
    ),
    bottomHeight: clamp(
      state.bottomHeight,
      L.bottomHeight.min,
      L.bottomHeight.max
    ),
    inspectorAiRatio: clamp(
      state.inspectorAiRatio,
      L.inspectorAiRatio.min,
      L.inspectorAiRatio.max
    ),
  };
}

export function defaultFloatRect(panelId: WorkspacePanelId): WorkspacePanelRect {
  const offsets: Record<WorkspacePanelId, { x: number; y: number }> = {
    explorer: { x: 48, y: 72 },
    timeline: { x: 280, y: 72 },
    score: { x: 280, y: 220 },
    inspectorContext: { x: 720, y: 72 },
    inspectorAi: { x: 720, y: 360 },
    trackManager: { x: 48, y: 420 },
    mixer: { x: 720, y: 520 },
    automation: { x: 280, y: 520 },
  };
  const size: Record<WorkspacePanelId, { w: number; h: number }> = {
    explorer: { w: 260, h: 360 },
    timeline: { w: 520, h: 160 },
    score: { w: 520, h: 320 },
    inspectorContext: { w: 300, h: 280 },
    inspectorAi: { w: 300, h: 220 },
    trackManager: { w: 520, h: 220 },
    mixer: { w: 300, h: 200 },
    automation: { w: 520, h: 200 },
  };
  const o = offsets[panelId];
  const s = size[panelId];
  return { x: o.x, y: o.y, width: s.w, height: s.h };
}
