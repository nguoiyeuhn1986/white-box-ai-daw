"use client";

import { LeftPanel } from "@/components/LeftPanel";
import { useWorkspaceRails } from "@/hooks/useWorkspaceRails";
import { useMusicStore } from "@/store/useMusicStore";

export function AiWorkspaceRail() {
  const { leftExpanded, toggleLeftRail, setLeftExpanded } = useWorkspaceRails();
  const aiPrompt = useMusicStore((s) => s.aiPrompt);
  const isGenerating = useMusicStore((s) => s.isGenerating);

  if (leftExpanded) {
    return (
      <aside className="flex h-full w-[min(24rem,42vw)] shrink-0 flex-col border-r border-[#ff764d]/25 bg-[#141414] shadow-[8px_0_24px_rgba(0,0,0,0.35)]">
        <div className="flex items-center justify-between border-b border-[#333] px-3 py-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-[#ff764d]">
              AI Workspace
            </p>
            <p className="text-[9px] text-[#666]">Copilot · Chat · Quick Actions</p>
          </div>
          <button
            type="button"
            onClick={() => setLeftExpanded(false)}
            className="rounded px-2 py-1 text-[10px] text-[#888] hover:bg-[#2a2a2a] hover:text-white"
            title="Collapse AI Workspace"
          >
            ▸
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <LeftPanel embedded />
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex h-full w-11 shrink-0 flex-col items-center border-r border-[#333] bg-[#1f1814]/90 py-3">
      <button
        type="button"
        onClick={toggleLeftRail}
        title="Expand AI Workspace"
        className="group flex flex-col items-center gap-2 rounded-lg px-1 py-2 text-[#ff764d] transition-colors hover:bg-[#ff764d]/10"
      >
        <span className="text-base leading-none">✎</span>
        <span
          className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#888] [writing-mode:vertical-rl] group-hover:text-[#ff764d]"
          style={{ textOrientation: "mixed" }}
        >
          AI
        </span>
        {isGenerating && (
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#ff764d]" />
        )}
        {aiPrompt.trim() && !isGenerating && (
          <span
            className="max-h-16 truncate text-[8px] text-[#666] [writing-mode:vertical-rl]"
            style={{ textOrientation: "mixed" }}
            title={aiPrompt}
          >
            …
          </span>
        )}
      </button>
    </aside>
  );
}
