"use client";

import { useMemo } from "react";
import { generateUnifiedAiSuggestions } from "@/lib/unifiedAiSuggestions";
import { useWorkspaceRails } from "@/hooks/useWorkspaceRails";
import { useMusicStore } from "@/store/useMusicStore";
import { AiSuggestionsPanel } from "@/components/AiSuggestionsPanel";

export function AiSuggestionsRail() {
  const { rightExpanded, toggleRightRail, setRightExpanded } = useWorkspaceRails();

  const tracks = useMusicStore((s) => s.tracks);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);

  const suggestionCount = useMemo(() => {
    return generateUnifiedAiSuggestions({
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      mixerLevels,
      harmonySystemId,
    }).length;
  }, [
    tracks,
    globalSettings,
    measureChords,
    timeSignature,
    mixerLevels,
    harmonySystemId,
  ]);

  if (rightExpanded) {
    return (
      <aside className="flex h-full w-[min(22rem,38vw)] shrink-0 flex-col border-l border-[#7c3aed]/30 bg-[#141414] shadow-[-8px_0_24px_rgba(0,0,0,0.35)]">
        <div className="flex items-center justify-between border-b border-[#333] px-3 py-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-[#c4b5fd]">
              AI Suggestions
            </p>
            <p className="text-[9px] text-[#666]">Floating panel · expand anytime</p>
          </div>
          <button
            type="button"
            onClick={() => setRightExpanded(false)}
            className="rounded px-2 py-1 text-[10px] text-[#888] hover:bg-[#2a2a2a] hover:text-white"
            title="Collapse suggestions"
          >
            ◂
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <AiSuggestionsPanel variant="rail" />
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex h-full w-11 shrink-0 flex-col items-center border-l border-[#333] bg-[#1a1428]/90 py-3">
      <button
        type="button"
        onClick={toggleRightRail}
        title="Expand AI Suggestions"
        className="group flex flex-col items-center gap-2 rounded-lg px-1 py-2 text-[#c4b5fd] transition-colors hover:bg-[#7c3aed]/15"
      >
        <span className="text-base leading-none">✦</span>
        <span
          className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#888] [writing-mode:vertical-rl] group-hover:text-[#c4b5fd]"
          style={{ textOrientation: "mixed" }}
        >
          AI
        </span>
        {suggestionCount > 0 && (
          <span className="rounded-full bg-[#7c3aed] px-1.5 py-0.5 text-[9px] font-mono font-semibold text-white">
            {suggestionCount}
          </span>
        )}
      </button>
    </aside>
  );
}
