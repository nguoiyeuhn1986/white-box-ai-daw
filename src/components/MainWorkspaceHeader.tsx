"use client";

import { useMemo } from "react";
import {
  estimatePipelineDuration,
  formatEstimatedDuration,
  nextRunnableStage,
  PIPELINE_STAGE_ESTIMATES_MS,
} from "@/lib/aiPipeline";
import { buildSymphonyDashboard } from "@/lib/symphonyDashboard";
import { ACCENT } from "@/lib/designTokens";
import { AiCommandCenter } from "@/components/AiCommandCenter";
import { useMusicStore } from "@/store/useMusicStore";

export function MainWorkspaceHeader() {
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
  const isGenerating = useMusicStore((s) => s.isGenerating);
  const completedStages = useMusicStore((s) => s.aiPipelineCompletedStages);
  const runAiPipelineStage = useMusicStore((s) => s.runAiPipelineStage);
  const runFullAiPipeline = useMusicStore((s) => s.runFullAiPipeline);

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

  const nextStage = nextRunnableStage(completedStages);
  const nextEstimate = formatEstimatedDuration(
    PIPELINE_STAGE_ESTIMATES_MS[nextStage]
  );
  const fullEstimate = formatEstimatedDuration(estimatePipelineDuration());

  return (
    <header className="flex h-11 shrink-0 items-center gap-4 border-b border-[#2a2a2a] bg-[#141414] px-4">
      <h1 className="shrink-0 text-sm font-semibold text-[#eee]">
        {dashboard.projectName}
      </h1>

      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="hidden h-1 max-w-[120px] flex-1 overflow-hidden rounded-full bg-[#2a2a2a] sm:block">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${dashboard.overallProgress}%`,
              backgroundColor: ACCENT.harmony,
            }}
          />
        </div>
        <span className="shrink-0 font-mono text-[11px] text-[#aaa]">
          Progress {dashboard.overallProgress}%
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <AiCommandCenter />
        <button
          type="button"
          onClick={() => runAiPipelineStage(nextStage)}
          disabled={isGenerating}
          className="rounded border border-[#444] bg-[#222] px-3 py-1 text-[11px] font-semibold text-[#ddd] hover:border-[#666] hover:bg-[#2a2a2a] disabled:opacity-50"
          title={`Run next AI stage (${nextEstimate})`}
        >
          {isGenerating ? "Running…" : "Run AI"}
        </button>
        <button
          type="button"
          onClick={() => runFullAiPipeline()}
          disabled={isGenerating}
          className="rounded px-3 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: ACCENT.ai }}
          title={`Run full pipeline (${fullEstimate})`}
        >
          {isGenerating ? "Pipeline…" : "Run Full Pipeline"}
        </button>
      </div>
    </header>
  );
}
