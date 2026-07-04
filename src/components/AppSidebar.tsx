"use client";

import {
  WORKSPACE_VIEW_HINTS,
  WORKSPACE_VIEW_ICONS,
  WORKSPACE_VIEW_LABELS,
  WORKSPACE_VIEW_MODES,
} from "@/types/workspaceView";
import { useWorkspaceView } from "@/hooks/useWorkspaceView";

const PRIMARY_MODES = WORKSPACE_VIEW_MODES.filter((m) => m !== "settings");

export function AppSidebar() {
  const { view, setView } = useWorkspaceView();

  return (
    <nav
      aria-label="Workspace navigation"
      className="flex w-[52px] shrink-0 flex-col border-r border-[#2a2a2a] bg-[#0c0c0c] lg:w-[148px]"
    >
      <div className="hidden border-b border-[#222] px-3 py-2.5 lg:block">
        <p className="text-[9px] font-bold uppercase tracking-widest text-[#555]">
          Workspace
        </p>
      </div>

      <div className="flex flex-1 flex-col gap-0.5 p-1.5">
        {PRIMARY_MODES.map((mode) => (
          <SidebarItem
            key={mode}
            active={view === mode}
            icon={WORKSPACE_VIEW_ICONS[mode]}
            label={WORKSPACE_VIEW_LABELS[mode]}
            hint={WORKSPACE_VIEW_HINTS[mode]}
            onClick={() => setView(mode)}
          />
        ))}
      </div>
    </nav>
  );
}

function SidebarItem({
  active,
  icon,
  label,
  hint,
  onClick,
}: {
  active: boolean;
  icon: string;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={hint}
      onClick={onClick}
      className={`group flex w-full items-center gap-2 rounded-md px-2 py-2 text-left transition-colors ${
        active
          ? "bg-[#7c3aed]/20 text-white ring-1 ring-[#7c3aed]/40"
          : "text-[#888] hover:bg-[#1a1a1a] hover:text-[#ddd]"
      }`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded text-sm ${
          active ? "bg-[#7c3aed]/30" : "bg-[#1a1a1a] group-hover:bg-[#222]"
        }`}
      >
        {icon}
      </span>
      <span className="hidden truncate text-[11px] font-medium lg:block">{label}</span>
    </button>
  );
}
