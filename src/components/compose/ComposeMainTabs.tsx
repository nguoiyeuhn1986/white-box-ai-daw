"use client";

import { type TrackFamily } from "@/types/music";
import { useMusicStore } from "@/store/useMusicStore";
import {
  COMPOSE_MAIN_TAB_LABELS,
  COMPOSE_MAIN_TABS,
} from "@/types/composeMainTab";
import { useComposeMainTab } from "@/hooks/useComposeMainTab";
import { NotationEditor } from "@/components/notation/NotationEditor";
import { ScoreViewer } from "@/components/ScoreViewer";
import { HarmonyFramework } from "@/components/HarmonyFramework";
import { AiSuggestionsPanel } from "@/components/AiSuggestionsPanel";
import { AiConductorPanel } from "@/components/AiConductorPanel";
import { CompositionGraphView } from "@/components/compose/CompositionBlueprintCanvas";
import { CompositionPipelineStrip } from "@/components/compose/ComposeCockpitSections";
import { ACCENT } from "@/lib/designTokens";

const TRACK_TABS: { id: TrackFamily; label: string }[] = [
  { id: "strings", label: "Dây" },
  { id: "woodwinds", label: "Gỗ" },
  { id: "brass", label: "Đồng" },
  { id: "percussion", label: "Gõ" },
];

export function ComposeMainTabs() {
  const { tab, setTab } = useComposeMainTab();
  const aiConductor = useMusicStore((s) => s.aiConductor);
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const setActiveTrack = useMusicStore((s) => s.setActiveTrack);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#121212]">
      <div className="flex shrink-0 items-stretch overflow-x-auto border-b border-[#2a2a2a] bg-[#0f0f0f]">
        {COMPOSE_MAIN_TABS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`shrink-0 border-b-2 px-4 py-2 text-[11px] font-medium transition-colors ${
              tab === id
                ? "border-accent-ai text-white"
                : "border-transparent text-[#777] hover:text-[#ccc]"
            }`}
            style={tab === id ? { borderColor: ACCENT.ai } : undefined}
          >
            {COMPOSE_MAIN_TAB_LABELS[id]}
          </button>
        ))}
      </div>

      {tab === "compose" && (
        <>
          <div className="flex h-7 shrink-0 items-stretch border-b border-[#333] bg-[#1e1e1e]">
            {TRACK_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTrack(t.id)}
                className={`shrink-0 border-b-2 px-3 py-1 text-[11px] font-medium transition-colors ${
                  activeTrack === t.id
                    ? "border-[#888] text-white"
                    : "border-transparent text-[#666] hover:text-[#aaa]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#161616]">
            <NotationEditor />
          </section>
        </>
      )}

      {tab === "analyze" && (
        <div className="min-h-0 flex-1 overflow-y-auto py-5">
          <CompositionPipelineStrip />
          <HarmonyFramework />
        </div>
      )}

      {tab === "orchestrate" && (
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#f0ebe3]">
          <ScoreViewer expanded />
        </section>
      )}

      {tab === "ai_suggestions" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="shrink-0 border-b border-[#2a2a2a] bg-[#0f0f0f] px-4 py-2">
            <p className="text-[11px] text-[#aaa]">
              Ranked suggestions with Explain, Compare, and Apply. Press{" "}
              <kbd className="rounded border border-[#444] bg-[#111] px-1 font-mono text-[10px] text-[#888]">
                A
              </kbd>{" "}
              to toggle this panel.
            </p>
          </div>
          {aiConductor && (
            <div className="shrink-0 max-h-[40%] overflow-y-auto">
              <AiConductorPanel embedded />
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            <AiSuggestionsPanel prominent fill />
          </div>
        </div>
      )}

      {tab === "composition_map" && <CompositionGraphView fullScreen />}
    </div>
  );
}
