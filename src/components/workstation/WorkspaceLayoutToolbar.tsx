"use client";

import { useWorkspaceLayout } from "@/hooks/useWorkspaceLayout";
import { ACCENT } from "@/lib/designTokens";
import {
  resetWorkspaceLayout,
  toggleWorkspacePanel,
} from "@/lib/workspaceLayoutStore";
import {
  WORKSPACE_PANEL_IDS,
  WORKSPACE_PANEL_LABELS,
} from "@/types/workspaceLayout";

export function WorkspaceLayoutToolbar() {
  const layout = useWorkspaceLayout();

  return (
    <div className="flex h-8 shrink-0 items-center gap-2 border-b border-[#222] bg-[#0c0c0c] px-3">
      <span className="text-[8px] font-bold uppercase tracking-widest text-[#555]">
        Panels
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1">
        {WORKSPACE_PANEL_IDS.map((id) => {
          const panel = layout.panels[id];
          const active = panel.visible && !panel.floating;
          const floated = panel.floating;
          return (
            <button
              key={id}
              type="button"
              onClick={() => toggleWorkspacePanel(id)}
              className={`rounded px-2 py-0.5 text-[8px] font-semibold transition-colors ${
                active
                  ? "text-white"
                  : floated
                    ? "text-[#c9a227]"
                    : "text-[#666] hover:text-[#aaa]"
              }`}
              style={
                active
                  ? { backgroundColor: `${ACCENT.control}33`, color: ACCENT.control }
                  : undefined
              }
              title={
                floated
                  ? `${WORKSPACE_PANEL_LABELS[id]} (floating)`
                  : WORKSPACE_PANEL_LABELS[id]
              }
            >
              {WORKSPACE_PANEL_LABELS[id]}
              {floated && " ⧉"}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={resetWorkspaceLayout}
        className="shrink-0 rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#888] hover:border-[#555] hover:text-[#ccc]"
        title="Reset layout to defaults"
      >
        Reset layout
      </button>
    </div>
  );
}
