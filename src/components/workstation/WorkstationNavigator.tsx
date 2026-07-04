"use client";

import { ProjectExplorer } from "@/components/ProjectExplorer";
import { OrchestralTrackManager } from "@/components/workstation/OrchestralTrackManager";
import {
  setWorkstationNavTab,
  toggleWorkstationBottomPanel,
} from "@/lib/workstationStore";
import { useWorkstationPanel } from "@/hooks/useWorkstationPanel";
import { useMusicStore } from "@/store/useMusicStore";
import {
  WORKSTATION_NAV_TAB_LABELS,
  WORKSTATION_NAV_TABS,
} from "@/types/compositionWorkstation";

export function WorkstationNavigator() {
  const explorerRailOpen = useMusicStore((s) => s.explorerRailOpen);
  const toggleExplorerRail = useMusicStore((s) => s.toggleExplorerRail);
  const { navTab } = useWorkstationPanel();

  const collapsed = !explorerRailOpen;

  return (
    <aside
      className={`flex shrink-0 flex-col border-r border-[#2a2a2a] bg-[#0e0e0e] transition-[width] duration-200 ${
        collapsed ? "w-9" : navTab === "parts" ? "w-[300px]" : "w-[240px]"
      }`}
      aria-label="Project navigator"
    >
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#222] px-2">
        {!collapsed && (
          <span className="text-[9px] font-bold uppercase tracking-widest text-[#666]">
            Navigator
          </span>
        )}
        <button
          type="button"
          onClick={toggleExplorerRail}
          title={collapsed ? "Mở Navigator (E)" : "Thu gọn Navigator (E)"}
          className="ml-auto flex h-7 w-7 items-center justify-center rounded text-[11px] text-[#888] hover:bg-[#1a1a1a] hover:text-[#ddd]"
        >
          {collapsed ? "☰" : "‹"}
        </button>
      </div>

      {!collapsed && (
        <>
          <div className="flex shrink-0 border-b border-[#222]">
            {WORKSTATION_NAV_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setWorkstationNavTab(tab)}
                className={`flex-1 border-b-2 px-2 py-1.5 text-[9px] font-semibold uppercase tracking-wide ${
                  navTab === tab
                    ? "border-[#5b9cf5] text-[#eee]"
                    : "border-transparent text-[#666] hover:text-[#aaa]"
                }`}
              >
                {WORKSTATION_NAV_TAB_LABELS[tab]}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            {navTab === "form" ? (
              <ProjectExplorer variant="rail" />
            ) : (
              <OrchestralTrackManager />
            )}
          </div>

          <div className="shrink-0 border-t border-[#222] p-1.5">
            <button
              type="button"
              onClick={toggleWorkstationBottomPanel}
              className="w-full rounded border border-[#333] bg-[#141414] px-2 py-1 text-[9px] font-medium text-[#888] hover:border-[#444] hover:text-[#ccc]"
            >
              Toggle bottom panel
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
