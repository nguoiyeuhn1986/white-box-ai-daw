"use client";

import type { TrackFamily } from "@/types/music";
import { getDensityLabel } from "@/lib/mockAI";
import { useMusicStore } from "@/store/useMusicStore";
import { AiSuggestionsPanel } from "@/components/AiSuggestionsPanel";
import { MusicIntelligencePanel } from "@/components/MusicIntelligencePanel";
import { MusicalHeatmapsPanel } from "@/components/MusicalHeatmapsPanel";
import { OrchestrationHeatmap } from "@/components/OrchestrationHeatmap";
import { InstrumentInspector } from "@/components/InstrumentInspector";
import {
  CollapsiblePanel,
  CollapsiblePanelContent,
} from "@/components/CollapsiblePanel";

const FAMILIES: { id: TrackFamily; label: string; icon: string }[] = [
  { id: "strings", label: "Dây", icon: "🎻" },
  { id: "woodwinds", label: "Gỗ", icon: "🎷" },
  { id: "brass", label: "Đồng", icon: "🎺" },
  { id: "percussion", label: "Gõ", icon: "🥁" },
];

export function OrchestraInspector() {
  const density = useMusicStore((s) => s.globalSettings.density);
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const validationIssues = useMusicStore((s) => s.validationIssues);
  const updateDensity = useMusicStore((s) => s.updateDensity);
  const setMixerLevel = useMusicStore((s) => s.setMixerLevel);
  const fixNote = useMusicStore((s) => s.fixNote);
  const runValidation = useMusicStore((s) => s.runValidation);

  const densityLabel = getDensityLabel(density);

  return (
    <aside className="flex w-full flex-col overflow-y-auto border-t border-[#333] bg-[#1a1a1a] xl:h-full xl:border-t-0 xl:border-l">
      <AiSuggestionsPanel prominent />

      <CollapsiblePanelContent panelId="harmony_analysis">
        <MusicIntelligencePanel />
        <MusicalHeatmapsPanel />
        <InstrumentInspector />
        <OrchestrationHeatmap />
      </CollapsiblePanelContent>

      <CollapsiblePanel
        panelId="mixer"
        summary={`Density ${density} · ${validationIssues.length} issues`}
        className="border-b-0"
      >
        <div className="border-b border-[#333] p-3">
          {FAMILIES.map((f) => (
            <div key={f.id} className="mb-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] text-[#aaa]">
                  {f.icon} {f.label}
                </span>
                <div className="flex items-center gap-1">
                  <div
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor:
                        mixerLevels[f.id] > 70
                          ? "#7ddf7d"
                          : mixerLevels[f.id] > 30
                            ? "#ffd166"
                            : "#444",
                    }}
                  />
                  <span className="w-6 text-right text-[10px] text-[#666]">
                    {mixerLevels[f.id]}
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={mixerLevels[f.id]}
                onChange={(e) => setMixerLevel(f.id, Number(e.target.value))}
                className="h-1 w-full accent-[#ff764d]"
              />
            </div>
          ))}
        </div>

        <div className="border-b border-[#333] p-3">
          <p className="mb-2 text-[9px] text-[#666]">
            Tham số gửi cho AI — điều khiển số bè nhạc cụ
          </p>
          <input
            type="range"
            min={0}
            max={100}
            value={density}
            onChange={(e) => updateDensity(Number(e.target.value))}
            className="w-full accent-[#7c3aed]"
          />
          <div className="mt-1 flex justify-between">
            <span className="font-mono text-[10px] text-[#ff764d]">{density}</span>
            <span className="text-[10px] text-[#888]">{densityLabel}</span>
          </div>
          <div className="mt-2 flex justify-between text-[9px] text-[#555]">
            <span>&lt;30 Solo</span>
            <span>&gt;80 Symphony</span>
          </div>
        </div>

        <div className="p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[#888]">
              Constraint Checker
            </h3>
            <button
              type="button"
              onClick={runValidation}
              className="text-[9px] text-[#666] hover:text-[#aaa]"
            >
              Re-validate
            </button>
          </div>

          {validationIssues.length === 0 ? (
            <p className="text-[10px] text-[#7ddf7d]">
              ✓ Không có lỗi vật lý nhạc cụ
            </p>
          ) : (
            <ul className="space-y-2">
              {validationIssues.map((issue, i) => (
                <li
                  key={`${issue.noteId}-${i}`}
                  className="rounded border border-[#ff4444]/40 bg-[#2a1515] p-2 text-[10px] text-[#ff8888]"
                >
                  <p>{issue.message}</p>
                  {issue.suggestion && (
                    <button
                      type="button"
                      onClick={() => fixNote(issue)}
                      className="mt-1 text-[#7ddf7d] hover:underline"
                    >
                      Sửa → {issue.suggestion}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CollapsiblePanel>
    </aside>
  );
}
