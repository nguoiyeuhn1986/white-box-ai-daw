"use client";

import { useMemo } from "react";
import { buildSymphonyDashboard } from "@/lib/symphonyDashboard";
import { OrchestrationHeatmap } from "@/components/OrchestrationHeatmap";
import { useMusicStore } from "@/store/useMusicStore";

function scoreColor(score: number): string {
  if (score >= 85) return "#7ddf7d";
  if (score >= 60) return "#ff764d";
  return "#888";
}

export function CounterpointPanel() {
  const projectTree = useMusicStore((s) => s.projectTree);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const tracks = useMusicStore((s) => s.tracks);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const tempoWord = useMusicStore((s) => s.tempoWord);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const themeLibrary = useMusicStore((s) => s.themeLibrary);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const aiPrompt = useMusicStore((s) => s.aiPrompt);
  const step = useMusicStore((s) => s.step);
  const validationIssues = useMusicStore((s) => s.validationIssues);

  const dashboard = useMemo(
    () =>
      buildSymphonyDashboard({
        projectTree,
        selectedProjectNodeId,
        tracks,
        globalSettings,
        measureChords,
        timeSignature,
        tempoWord,
        leitmotif,
        themeLibrary,
        harmonySystemId,
        aiPrompt,
        step,
        validationIssues,
      }),
    [
      projectTree,
      selectedProjectNodeId,
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      tempoWord,
      leitmotif,
      themeLibrary,
      harmonySystemId,
      aiPrompt,
      step,
      validationIssues,
    ]
  );

  const counterpointScore =
    dashboard.qualityMetrics.metrics.find((m) => m.id === "counterpoint")?.score ??
    dashboard.counterpointProgress;
  const color = scoreColor(counterpointScore);

  return (
    <section className="border-b border-[#333] bg-[#161616] p-4 lg:border-b-0 lg:border-r">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-widest text-[#888]">
            Counterpoint
          </h2>
          <p className="mt-0.5 text-[10px] text-[#666]">
            Voice interplay · register balance · density
          </p>
        </div>
        <span
          className="rounded-lg border border-[#333] bg-[#141414] px-2 py-1 font-mono text-sm font-semibold tabular-nums"
          style={{ color }}
        >
          {counterpointScore}
        </span>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-[#2a2a2a] bg-[#141414] px-2 py-1.5">
          <div className="text-[8px] uppercase tracking-wider text-[#666]">Status</div>
          <div className="mt-0.5 text-[11px] font-semibold text-[#ddd]">
            {dashboard.counterpointLabel}
          </div>
        </div>
        <div className="rounded-lg border border-[#2a2a2a] bg-[#141414] px-2 py-1.5">
          <div className="text-[8px] uppercase tracking-wider text-[#666]">Progress</div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#2a2a2a]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#7c3aed] to-[#7ddf7d]"
              style={{ width: `${dashboard.counterpointProgress}%` }}
            />
          </div>
        </div>
      </div>

      <OrchestrationHeatmap />
    </section>
  );
}
