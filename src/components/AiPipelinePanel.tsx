"use client";

import { useMemo } from "react";
import {
  AI_PIPELINE_STAGES,
  estimatePipelineDuration,
  formatEstimatedDuration,
  getPipelineStageViews,
  nextRunnableStage,
  PIPELINE_STAGE_ESTIMATES_MS,
} from "@/lib/aiPipeline";
import { useMusicStore } from "@/store/useMusicStore";
import type { AiPipelineStage, AiPipelineStageStatus } from "@/types/aiPipeline";

const STATUS_STYLES: Record<
  AiPipelineStageStatus,
  { ring: string; bg: string; text: string; badge: string }
> = {
  completed: {
    ring: "ring-[#3d6b3d]",
    bg: "bg-[#1a2e1a]",
    text: "text-[#7ddf7d]",
    badge: "bg-[#1a2e1a] text-[#7ddf7d]",
  },
  current: {
    ring: "ring-[#ff764d]",
    bg: "bg-gradient-to-b from-[#3d2818] to-[#2a1f18]",
    text: "text-white",
    badge: "bg-[#3d2818] text-[#ff764d]",
  },
  pending: {
    ring: "ring-[#333]",
    bg: "bg-[#1a1a1a]",
    text: "text-[#666]",
    badge: "bg-[#2a2a2a] text-[#666]",
  },
};

const STATUS_LABELS: Record<AiPipelineStageStatus, string> = {
  completed: "Completed",
  current: "Current",
  pending: "Pending",
};

function StageStatusIcon({ status }: { status: AiPipelineStageStatus }) {
  if (status === "completed") return <span className="text-[10px]">✓</span>;
  if (status === "current") return <span className="text-[10px] animate-pulse">●</span>;
  return <span className="text-[10px] opacity-50">○</span>;
}

export function AiPipelinePanel() {
  const isGenerating = useMusicStore((s) => s.isGenerating);
  const completedStages = useMusicStore((s) => s.aiPipelineCompletedStages);
  const runningStage = useMusicStore((s) => s.aiPipelineRunningStage);
  const runAiPipelineStage = useMusicStore((s) => s.runAiPipelineStage);
  const runFullAiPipeline = useMusicStore((s) => s.runFullAiPipeline);

  const stages = useMemo(
    () => getPipelineStageViews(completedStages, runningStage, isGenerating),
    [completedStages, runningStage, isGenerating]
  );

  const nextStage = nextRunnableStage(completedStages);
  const fullEstimate = formatEstimatedDuration(estimatePipelineDuration());
  const nextEstimate = formatEstimatedDuration(
    PIPELINE_STAGE_ESTIMATES_MS[nextStage]
  );

  const completedCount = completedStages.length;

  return (
    <div className="flex shrink-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-bold uppercase tracking-widest text-[#888]">
          AI Pipeline
        </span>
        <span className="rounded bg-[#2a2a2a] px-1.5 py-0.5 text-[9px] font-mono text-[#7ddf7d]">
          {completedCount}/{AI_PIPELINE_STAGES.length}
        </span>
        <span className="text-[9px] text-[#666]">
          Full run {fullEstimate}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => runAiPipelineStage(nextStage)}
          disabled={isGenerating}
          className="rounded bg-[#2a2a2a] px-3 py-1.5 text-[10px] font-semibold text-[#ccc] transition-colors hover:bg-[#333] disabled:opacity-50"
          title={`Run ${STATUS_LABELS.current.toLowerCase()} stage: ${nextStage}`}
        >
          {isGenerating ? "Running…" : `Run ${stages.find((s) => s.stage === nextStage)?.shortLabel ?? nextStage}`}
          <span className="ml-1 font-normal text-[#666]">({nextEstimate})</span>
        </button>
        <button
          type="button"
          onClick={() => runFullAiPipeline()}
          disabled={isGenerating}
          className="rounded bg-gradient-to-r from-[#7c3aed] to-[#ff764d] px-3 py-1.5 text-[10px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {isGenerating ? "Pipeline…" : "Run Full Pipeline"}
          <span className="ml-1 font-normal opacity-80">({fullEstimate})</span>
        </button>
      </div>

      <div className="overflow-x-auto">
        <div className="flex min-w-max gap-1">
          {stages.map((stage, i) => {
            const styles = STATUS_STYLES[stage.status];
            return (
              <div key={stage.stage} className="flex items-center">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => runAiPipelineStage(stage.stage)}
                  title={`${stage.description} · ${formatEstimatedDuration(stage.estimatedMs)} · ${STATUS_LABELS[stage.status]}`}
                  className={`flex w-[76px] flex-col rounded-lg px-1.5 py-1 text-left ring-1 transition-all ${styles.ring} ${styles.bg} ${
                    isGenerating
                      ? "cursor-wait opacity-80"
                      : "cursor-pointer hover:brightness-110"
                  }`}
                >
                  <div className="flex items-center justify-between gap-0.5">
                    <span className={`text-[8px] font-bold tabular-nums ${styles.text}`}>
                      {i + 1}
                    </span>
                    <StageStatusIcon status={stage.status} />
                  </div>
                  <span
                    className={`mt-0.5 truncate text-[9px] font-semibold leading-tight ${styles.text}`}
                  >
                    {stage.shortLabel}
                  </span>
                  <span
                    className={`mt-0.5 truncate text-[7px] font-medium uppercase tracking-wide ${styles.text} opacity-80`}
                  >
                    {STATUS_LABELS[stage.status]}
                  </span>
                </button>
                {i < stages.length - 1 && (
                  <div
                    className={`mx-0.5 h-px w-1.5 shrink-0 ${
                      stage.status === "completed" ? "bg-[#7ddf7d]/60" : "bg-[#333]"
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
