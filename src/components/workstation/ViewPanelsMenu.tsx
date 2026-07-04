"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useWorkspaceLayout } from "@/hooks/useWorkspaceLayout";
import { useWorkstationPanel } from "@/hooks/useWorkstationPanel";
import { useWorkspaceView } from "@/hooks/useWorkspaceView";
import { ACCENT } from "@/lib/designTokens";
import {
  resetWorkspaceLayout,
  showTimelineDockTab,
  toggleTimelineDockTab,
  toggleWorkspacePanel,
} from "@/lib/workspaceLayoutStore";
import { setWorkspaceView } from "@/lib/workspaceViewStore";
import type { WorkstationBottomTab } from "@/types/compositionWorkstation";
import type { WorkspacePanelId } from "@/types/workspaceLayout";

interface ViewPanelItem {
  id: string;
  label: string;
  shortcut?: string;
  panelId?: WorkspacePanelId;
  timelineTab?: WorkstationBottomTab;
  action?: () => void;
}

const VIEW_PANEL_ITEMS: ViewPanelItem[] = [
  { id: "explorer", label: "Project Explorer", shortcut: "E", panelId: "explorer" },
  { id: "inspector", label: "Inspector", shortcut: "I", panelId: "inspectorContext" },
  {
    id: "miniTimeline",
    label: "Mini Timeline",
    panelId: "timeline",
    timelineTab: "timeline",
  },
  {
    id: "harmonyTimeline",
    label: "Harmony Timeline",
    shortcut: "H",
    panelId: "timeline",
    timelineTab: "harmony",
  },
  { id: "trackManager", label: "Track Manager", shortcut: "T", panelId: "trackManager" },
  { id: "mixer", label: "Mixer", shortcut: "M", panelId: "mixer" },
  { id: "automation", label: "Automation", panelId: "automation" },
];

const SETTINGS_ITEM: ViewPanelItem = {
  id: "settings",
  label: "Settings",
  action: () => setWorkspaceView("settings"),
};

function isPanelActive(
  item: ViewPanelItem,
  layout: ReturnType<typeof useWorkspaceLayout>,
  bottomTab: WorkstationBottomTab
): boolean {
  if (item.timelineTab) {
    const panel = layout.panels.timeline;
    return panel.visible && !panel.floating && bottomTab === item.timelineTab;
  }
  if (item.panelId === "trackManager") {
    return (
      layout.panels.trackManager.visible &&
      !layout.panels.trackManager.floating &&
      layout.productionDockTab === "tracks"
    );
  }
  if (item.panelId === "mixer") {
    return (
      layout.panels.trackManager.visible &&
      !layout.panels.trackManager.floating &&
      layout.productionDockTab === "mixer"
    );
  }
  if (item.panelId === "automation") {
    return (
      layout.panels.trackManager.visible &&
      !layout.panels.trackManager.floating &&
      layout.productionDockTab === "automation"
    );
  }
  if (item.panelId) {
    const panel = layout.panels[item.panelId];
    return panel.visible && !panel.floating;
  }
  return false;
}

function togglePanelItem(item: ViewPanelItem): void {
  if (item.action) {
    item.action();
    return;
  }
  if (item.timelineTab) {
    toggleTimelineDockTab(item.timelineTab);
    return;
  }
  if (item.panelId) {
    toggleWorkspacePanel(item.panelId);
  }
}

export function ViewPanelsMenu() {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const layout = useWorkspaceLayout();
  const { bottomTab } = useWorkstationPanel();
  const { view } = useWorkspaceView();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const handleSelect = useCallback((item: ViewPanelItem) => {
    togglePanelItem(item);
    setOpen(false);
  }, []);

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
          open
            ? "text-white"
            : "text-[#aaa] hover:bg-[#1f1f1f] hover:text-white"
        }`}
        style={open ? { backgroundColor: `${ACCENT.control}33`, color: ACCENT.control } : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        View
      </button>

      {open && (
        <div
          role="menu"
          className="absolute left-0 top-full z-50 mt-1 min-w-[220px] rounded border border-[#333] bg-[#1a1a1a] py-1 shadow-xl"
        >
          <p className="px-3 py-1.5 text-[9px] font-bold uppercase tracking-widest text-[#555]">
            Panels
          </p>
          {VIEW_PANEL_ITEMS.map((item) => {
            const active = isPanelActive(item, layout, bottomTab);
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={active}
                onClick={() => handleSelect(item)}
                className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[11px] text-[#ccc] hover:bg-[#252525]"
              >
                <span className={active ? "text-white" : undefined}>{item.label}</span>
                <span className="flex items-center gap-2">
                  {active && (
                    <span className="text-[9px]" style={{ color: ACCENT.control }}>
                      ●
                    </span>
                  )}
                  {item.shortcut && (
                    <kbd className="rounded border border-[#444] bg-[#111] px-1 font-mono text-[9px] text-[#888]">
                      {item.shortcut}
                    </kbd>
                  )}
                </span>
              </button>
            );
          })}

          <div className="my-1 border-t border-[#2a2a2a]" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              handleSelect(SETTINGS_ITEM);
            }}
            className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] hover:bg-[#252525] ${
              view === "settings" ? "text-white" : "text-[#ccc]"
            }`}
          >
            Settings
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              resetWorkspaceLayout();
              setOpen(false);
            }}
            className="block w-full px-3 py-1.5 text-left text-[11px] text-[#888] hover:bg-[#252525] hover:text-[#ccc]"
          >
            Reset layout
          </button>

          <div className="my-1 border-t border-[#2a2a2a]" />

          <p className="px-3 py-1 text-[9px] leading-relaxed text-[#555]">
            <kbd className="rounded border border-[#444] bg-[#111] px-1 font-mono">F</kbd> Focus
            Score ·{" "}
            <kbd className="rounded border border-[#444] bg-[#111] px-1 font-mono">T</kbd> Tracks ·{" "}
            <kbd className="rounded border border-[#444] bg-[#111] px-1 font-mono">A</kbd> AI
            Suggestions
          </p>
        </div>
      )}
    </div>
  );
}

export function showMiniTimelinePanel(): void {
  showTimelineDockTab("timeline");
}
