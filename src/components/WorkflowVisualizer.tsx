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
import {
  evaluateWorkflow,
  WORKFLOW_STEPS,
  type WorkflowStageStatus,
} from "@/lib/workflowProgress";
import { useMusicStore } from "@/store/useMusicStore";
import type { WorkflowStep } from "@/types/music";

const STATUS_STYLES: Record<
  WorkflowStageStatus,
  { ring: string; bg: string; text: string; dot: string }
> = {
  locked: {
    ring: "ring-[#333]",
    bg: "bg-[#1a1a1a]",
    text: "text-[#555]",
    dot: "bg-[#444]",
  },
  ready: {
    ring: "ring-[#444]",
    bg: "bg-[#252525]",
    text: "text-[#aaa]",
    dot: "bg-[#888]",
  },
  in_progress: {
    ring: "ring-[#ff764d]",
    bg: "bg-gradient-to-b from-[#3d2818] to-[#2a1f18]",
    text: "text-white",
    dot: "bg-[#ff764d]",
  },
  complete: {
    ring: "ring-[#3d6b3d]",
    bg: "bg-[#1a2e1a]",
    text: "text-[#7ddf7d]",
    dot: "bg-[#7ddf7d]",
  },
};

function StatusIcon({ status }: { status: WorkflowStageStatus }) {
  if (status === "complete") return <span className="text-[10px]">✓</span>;
  if (status === "locked") return <span className="text-[10px] opacity-50">🔒</span>;
  if (status === "in_progress") return <span className="text-[10px]">●</span>;
  return <span className="text-[10px] opacity-70">○</span>;
}

export function WorkflowVisualizer({
  embedded = false,
  compact = false,
}: {
  embedded?: boolean;
  compact?: boolean;
}) {
  const step = useMusicStore((s) => s.step);
  const setStep = useMusicStore((s) => s.setStep);
  const isGenerating = useMusicStore((s) => s.isGenerating);
  const tracks = useMusicStore((s) => s.tracks);
  const aiPrompt = useMusicStore((s) => s.aiPrompt);
  const leitmotif = useMusicStore((s) => s.leitmotif);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const completedStages = useMusicStore((s) => s.aiPipelineCompletedStages);
  const runningStage = useMusicStore((s) => s.aiPipelineRunningStage);
  const runAiPipelineStage = useMusicStore((s) => s.runAiPipelineStage);
  const runFullAiPipeline = useMusicStore((s) => s.runFullAiPipeline);

  const snapshot = useMemo(
    () =>
      evaluateWorkflow({
        tracks,
        aiPrompt,
        leitmotif,
        measureChords,
        activeStep: step,
        timeSignature,
      }),
    [tracks, aiPrompt, leitmotif, measureChords, step, timeSignature]
  );

  const pipelineStages = useMemo(
    () => getPipelineStageViews(completedStages, runningStage, isGenerating),
    [completedStages, runningStage, isGenerating]
  );

  const nextStage = nextRunnableStage(completedStages);
  const fullEstimate = formatEstimatedDuration(estimatePipelineDuration());
  const nextEstimate = formatEstimatedDuration(
    PIPELINE_STAGE_ESTIMATES_MS[nextStage]
  );
  const pipelineCompleted = completedStages.length;

  const activeStage =
    snapshot.stages.find((s) => s.step === step) ?? snapshot.stages[0];

  return (
    <div className={embedded ? "bg-[#161616]" : "border-b border-[#333] bg-[#161616]"}>
      <div
        className={`flex flex-wrap items-center gap-2 ${compact ? "px-0 py-1" : "px-4 py-2"}`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-widest text-[#888]">
              Composition Pipeline
            </span>
            <span className="rounded bg-[#2a2a2a] px-1.5 py-0.5 text-[9px] font-mono text-[#7ddf7d]">
              {snapshot.completedCount}/{WORKFLOW_STEPS.length}
            </span>
            <span className="text-[9px] text-[#555]">
              AI {pipelineCompleted}/{AI_PIPELINE_STAGES.length}
            </span>
          </div>
          <div
            className={`mt-1 h-1 overflow-hidden rounded-full bg-[#2a2a2a] ${
              compact ? "w-full" : "max-w-md"
            }`}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#7c3aed] to-[#ff764d] transition-all duration-500"
              style={{ width: `${snapshot.overallProgress}%` }}
            />
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => runAiPipelineStage(nextStage)}
            disabled={isGenerating}
            className="rounded border border-[#333] bg-[#222] px-2 py-1 text-[10px] font-medium text-[#ccc] hover:bg-[#2a2a2a] disabled:opacity-50"
          >
            {isGenerating ? "Running…" : `Run stage`}{" "}
            <span className="text-[#666]">({nextEstimate})</span>
          </button>
          <button
            type="button"
            onClick={() => runFullAiPipeline()}
            disabled={isGenerating}
            className="rounded bg-gradient-to-r from-[#7c3aed] to-[#ff764d] px-2 py-1 text-[10px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            {isGenerating ? "Pipeline…" : "Full run"}{" "}
            <span className="font-normal opacity-80">({fullEstimate})</span>
          </button>
        </div>
      </div>

      <div className={`overflow-x-auto ${compact ? "pb-1" : "px-3 pb-2"}`}>
        <div className="flex min-w-max gap-1">
          {snapshot.stages.map((stage, i) => {
            const styles = STATUS_STYLES[stage.status];
            const clickable = stage.isAccessible && !isGenerating;
            const pipelineMatch = pipelineStages[i];

            return (
              <div key={stage.step} className="flex items-center">
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && setStep(stage.step as WorkflowStep)}
                  title={
                    stage.isAccessible
                      ? `${stage.description}${pipelineMatch ? ` · AI: ${pipelineMatch.status}` : ""}`
                      : `Locked — ${stage.requirement}`
                  }
                  className={`group relative flex flex-col items-stretch rounded-lg px-2 py-1.5 text-left ring-1 transition-all ${styles.ring} ${styles.bg} ${
                    compact ? "w-[72px]" : "w-[88px]"
                  } ${
                    clickable
                      ? "cursor-pointer hover:brightness-110"
                      : "cursor-not-allowed opacity-60"
                  } ${stage.isActive ? "shadow-[0_0_0_1px_#ff764d]" : ""}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[9px] font-bold tabular-nums ${styles.text}`}
                    >
                      {i + 1}
                    </span>
                    <StatusIcon status={stage.status} />
                  </div>
                  <span
                    className={`mt-0.5 truncate text-[10px] font-semibold leading-tight ${styles.text}`}
                  >
                    {stage.shortLabel}
                  </span>
                  <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-[#333]">
                    <div
                      className={`h-full rounded-full transition-all ${styles.dot}`}
                      style={{ width: `${stage.progress}%` }}
                    />
                  </div>
                </button>
                {i < snapshot.stages.length - 1 && (
                  <div
                    className={`mx-0.5 h-px w-2 shrink-0 ${
                      stage.isComplete ? "bg-[#7ddf7d]/60" : "bg-[#333]"
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {!compact && (
        <div className="border-t border-[#2a2a2a] bg-[#1a1a1a] px-4 py-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#ff764d]">
                {activeStage.label}
                <span className="ml-2 font-normal normal-case text-[#666]">
                  — {activeStage.description}
                </span>
              </p>
              <p className="mt-0.5 text-[10px] text-[#888]">
                Stage progress {activeStage.progress}%
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
