"use client";

import {
  WORKSPACE_VIEW_HINTS,
  WORKSPACE_VIEW_LABELS,
  WORKSPACE_VIEW_MODES,
} from "@/types/workspaceView";
import { useWorkspaceView } from "@/hooks/useWorkspaceView";

export function WorkspaceViewSwitcher({ compact = false }: { compact?: boolean }) {
  const { view, setView } = useWorkspaceView();

  return (
    <div
      className={
        compact
          ? "flex flex-wrap items-center gap-1"
          : "flex flex-col gap-1 border-b border-[#333] bg-[#1a1a1a] px-3 py-2"
      }
    >
      {!compact && (
        <span className="text-[9px] font-bold uppercase tracking-widest text-[#888]">
          Workspace Mode
        </span>
      )}
      <div className="flex flex-wrap gap-1">
        {WORKSPACE_VIEW_MODES.map((mode) => {
          const active = view === mode;
          return (
            <button
              key={mode}
              type="button"
              title={WORKSPACE_VIEW_HINTS[mode]}
              onClick={() => setView(mode)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors ${
                active
                  ? "bg-[#7c3aed] text-white"
                  : "border border-[#444] bg-[#222] text-[#aaa] hover:border-[#666] hover:text-[#ddd]"
              }`}
            >
              {compact && active ? "● " : ""}
              {WORKSPACE_VIEW_LABELS[mode]}
            </button>
          );
        })}
      </div>
      {!compact && (
        <p className="text-[9px] text-[#666]">{WORKSPACE_VIEW_HINTS[view]}</p>
      )}
    </div>
  );
}
