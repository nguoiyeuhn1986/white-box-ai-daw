"use client";

import { useMemo } from "react";
import { CompositionTimeline } from "@/components/CompositionTimeline";
import { HarmonyTimeline } from "@/components/HarmonyTimeline";
import { TaskCenter } from "@/components/TaskCenter";
import { VersionManager } from "@/components/VersionManager";
import { LeftPanel } from "@/components/LeftPanel";
import { ComposeMixerPanel } from "@/components/notation/ComposeMixerPanel";
import { ACCENT } from "@/lib/designTokens";
import {
  setWorkstationBottomOpen,
  setWorkstationBottomTab,
} from "@/lib/workstationStore";
import { useWorkstationPanel } from "@/hooks/useWorkstationPanel";
import {
  WORKSTATION_BOTTOM_TAB_LABELS,
  WORKSTATION_BOTTOM_TABS,
} from "@/types/compositionWorkstation";

export function WorkstationBottomPanel() {
  const { bottomOpen, bottomTab } = useWorkstationPanel();

  if (!bottomOpen) {
    return (
      <div className="flex h-7 shrink-0 items-center border-t border-[#2a2a2a] bg-[#0f0f0f] px-2">
        <button
          type="button"
          onClick={() => setWorkstationBottomOpen(true)}
          className="text-[9px] font-semibold uppercase tracking-wide text-[#666] hover:text-[#aaa]"
        >
          Show panel
        </button>
      </div>
    );
  }

  return (
    <section
      className="flex max-h-[min(48vh,360px)] min-h-[200px] shrink-0 flex-col border-t border-[#2a2a2a] bg-[#0f0f0f]"
      aria-label="Workstation bottom panel"
    >
      <div className="flex h-8 shrink-0 items-center border-b border-[#222] px-1">
        {WORKSTATION_BOTTOM_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setWorkstationBottomTab(tab)}
            className={`rounded px-3 py-1 text-[10px] font-semibold ${
              bottomTab === tab ? "text-white" : "text-[#666] hover:text-[#aaa]"
            }`}
            style={
              bottomTab === tab
                ? { backgroundColor: `${ACCENT.control}22`, color: ACCENT.control }
                : undefined
            }
          >
            {WORKSTATION_BOTTOM_TAB_LABELS[tab]}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setWorkstationBottomOpen(false)}
          className="ml-auto px-2 text-[10px] text-[#666] hover:text-[#aaa]"
          title="Hide bottom panel"
        >
          ▾
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {bottomTab === "timeline" && <CompositionTimeline embedded />}
        {bottomTab === "harmony" && <HarmonyTimeline embedded />}
        {bottomTab === "versions" && <VersionManager embedded />}
        {bottomTab === "tasks" && <TaskCenter embedded />}
        {bottomTab === "mixer" && (
          <div className="h-full overflow-y-auto p-2">
            <ComposeMixerPanel />
          </div>
        )}
        {bottomTab === "ai" && (
          <div className="h-full overflow-y-auto">
            <LeftPanel embedded />
          </div>
        )}
      </div>
    </section>
  );
}
