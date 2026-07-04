"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useComposerFocus } from "@/hooks/useComposerFocus";
import { useWorkspaceMenuPanelVisible } from "@/hooks/useWorkspaceMenuPanel";
import { useWorkspaceView } from "@/hooks/useWorkspaceView";
import { ACCENT } from "@/lib/designTokens";
import { toggleComposerFocus } from "@/lib/composerFocusStore";
import { resetWorkspaceLayout } from "@/lib/workspaceLayoutStore";
import { setWorkspaceView } from "@/lib/workspaceViewStore";
import { toggleWorkspaceMenuPanel } from "@/lib/workspacePanelStore";
import {
  WORKSPACE_PANEL_LABELS,
  WORKSPACE_PANEL_MENU_IDS,
  WORKSPACE_PANEL_SHORTCUTS,
  type WorkspacePanelId,
} from "@/types/workspacePanels";

export function ViewPanelsMenu() {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { view } = useWorkspaceView();
  const { active: focusScore } = useComposerFocus();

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

  const handleSelect = useCallback((panelId: WorkspacePanelId) => {
    toggleWorkspaceMenuPanel(panelId);
    setOpen(false);
  }, []);

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ffd166] ${
          open
            ? "text-white"
            : "text-[#aaa] hover:bg-[#1f1f1f] hover:text-white"
        }`}
        style={open ? { backgroundColor: `${ACCENT.control}33`, color: ACCENT.control } : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="View panels menu"
      >
        View
      </button>

      {open && (
        <div
          role="menu"
          className="absolute left-0 top-full z-50 mt-1 min-w-[240px] rounded border border-[#333] bg-[#1a1a1a] py-1 shadow-xl"
        >
          <p className="px-3 py-1.5 text-[9px] font-bold uppercase tracking-widest text-[#555]">
            Focus
          </p>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={focusScore}
            onClick={() => {
              toggleComposerFocus();
              setOpen(false);
            }}
            className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[11px] text-[#ccc] hover:bg-[#252525] focus:outline-none focus-visible:bg-[#252525]"
          >
            <span className={focusScore ? "text-white" : undefined}>Focus Score Mode</span>
            <span className="flex items-center gap-2">
              {focusScore && (
                <span className="text-[9px]" style={{ color: ACCENT.control }}>
                  ●
                </span>
              )}
              <kbd className="rounded border border-[#444] bg-[#111] px-1 font-mono text-[9px] text-[#888]">
                F
              </kbd>
            </span>
          </button>

          <div className="my-1 border-t border-[#2a2a2a]" />

          <p className="px-3 py-1.5 text-[9px] font-bold uppercase tracking-widest text-[#555]">
            Panels
          </p>
          {WORKSPACE_PANEL_MENU_IDS.map((panelId) => (
            <ViewPanelMenuItem
              key={panelId}
              panelId={panelId}
              onSelect={() => handleSelect(panelId)}
            />
          ))}

          <div className="my-1 border-t border-[#2a2a2a]" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setWorkspaceView("settings");
              setOpen(false);
            }}
            className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] hover:bg-[#252525] focus:outline-none focus-visible:bg-[#252525] ${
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
            className="block w-full px-3 py-1.5 text-left text-[11px] text-[#888] hover:bg-[#252525] hover:text-[#ccc] focus:outline-none focus-visible:bg-[#252525]"
          >
            Reset layout
          </button>
        </div>
      )}
    </div>
  );
}

function ViewPanelMenuItem({
  panelId,
  onSelect,
}: {
  panelId: WorkspacePanelId;
  onSelect: () => void;
}) {
  const active = useWorkspaceMenuPanelVisible(panelId);
  const shortcut = WORKSPACE_PANEL_SHORTCUTS[panelId];

  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={active}
      onClick={onSelect}
      className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[11px] text-[#ccc] hover:bg-[#252525] focus:outline-none focus-visible:bg-[#252525]"
    >
      <span className={active ? "text-white" : undefined}>
        {WORKSPACE_PANEL_LABELS[panelId]}
      </span>
      <span className="flex items-center gap-2">
        {active && (
          <span className="text-[9px]" style={{ color: ACCENT.control }}>
            ●
          </span>
        )}
        {shortcut && (
          <kbd className="rounded border border-[#444] bg-[#111] px-1 font-mono text-[9px] text-[#888]">
            {shortcut}
          </kbd>
        )}
      </span>
    </button>
  );
}

export function showMiniTimelinePanel(): void {
  toggleWorkspaceMenuPanel("timeline");
}
