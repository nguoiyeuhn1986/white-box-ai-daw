"use client";

import { useMemo } from "react";
import { ProjectExplorer } from "@/components/ProjectExplorer";
import { ACCENT } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";

export function ProjectExplorerRail() {
  const explorerRailOpen = useMusicStore((s) => s.explorerRailOpen);
  const toggleExplorerRail = useMusicStore((s) => s.toggleExplorerRail);

  const collapsed = !explorerRailOpen;

  return (
    <aside
      className={`flex shrink-0 flex-col border-r border-[#2a2a2a] bg-[#0e0e0e] transition-[width] duration-200 ${
        collapsed ? "w-9" : "w-[212px]"
      }`}
      aria-label="Project Explorer"
    >
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#222] px-2">
        {!collapsed && (
          <span className="text-[9px] font-bold uppercase tracking-widest text-[#666]">
            Explorer
          </span>
        )}
        <button
          type="button"
          onClick={toggleExplorerRail}
          title={collapsed ? "Mở Project Explorer (E)" : "Thu gọn Explorer (E)"}
          className="ml-auto flex h-7 w-7 items-center justify-center rounded text-[11px] text-[#888] hover:bg-[#1a1a1a] hover:text-[#ddd]"
          style={!collapsed ? { color: ACCENT.control } : undefined}
        >
          {collapsed ? "☰" : "‹"}
        </button>
      </div>

      {!collapsed && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ProjectExplorer variant="rail" />
        </div>
      )}
    </aside>
  );
}
