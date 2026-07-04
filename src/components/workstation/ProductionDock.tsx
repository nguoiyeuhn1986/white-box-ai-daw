"use client";

import { ComposeMixerPanel } from "@/components/notation/ComposeMixerPanel";
import { OrchestralTrackManager } from "@/components/workstation/OrchestralTrackManager";
import { AutomationPanel } from "@/components/workstation/AutomationPanel";
import { useWorkspaceLayout } from "@/hooks/useWorkspaceLayout";
import { setProductionDockTab } from "@/lib/workspaceLayoutStore";
import {
  PRODUCTION_DOCK_TAB_LABELS,
  type ProductionDockTab,
} from "@/types/workstationContext";
import { ACCENT } from "@/lib/designTokens";

const TABS: ProductionDockTab[] = ["tracks", "mixer", "automation"];

export function ProductionDock() {
  const layout = useWorkspaceLayout();
  const tab = layout.productionDockTab;

  return (
    <div className="flex h-full flex-col bg-[#0a0a0a]">
      <div className="flex shrink-0 items-center gap-0.5 border-b border-[#222] px-1 py-0.5">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setProductionDockTab(id)}
            className={`rounded px-2 py-0.5 text-[8px] font-semibold uppercase tracking-wide ${
              tab === id ? "text-white" : "text-[#666] hover:text-[#aaa]"
            }`}
            style={
              tab === id
                ? { backgroundColor: `${ACCENT.control}33`, color: ACCENT.control }
                : undefined
            }
          >
            {PRODUCTION_DOCK_TAB_LABELS[id]}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === "tracks" && <OrchestralTrackManager />}
        {tab === "mixer" && <ComposeMixerPanel />}
        {tab === "automation" && <AutomationPanel />}
      </div>
    </div>
  );
}
