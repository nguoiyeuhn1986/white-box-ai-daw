"use client";

import { useMemo, useState } from "react";
import { buildTaskCenter } from "@/lib/taskCenter";
import { ACCENT } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";
import type { CompositionTask, TaskCategory, TaskSeverity } from "@/types/taskCenter";
import { TASK_CATEGORY_LABELS } from "@/types/taskCenter";

const SEVERITY_STYLES: Record<TaskSeverity, { color: string; bg: string }> = {
  error: { color: "#f87171", bg: "#2a1515" },
  warning: { color: "#fbbf24", bg: "#2a2210" },
  info: { color: "#6ecbf5", bg: "#102030" },
};

function TaskRow({
  task,
  onGoTo,
  onFix,
}: {
  task: CompositionTask;
  onGoTo: (task: CompositionTask) => void;
  onFix: (task: CompositionTask) => void;
}) {
  const style = SEVERITY_STYLES[task.severity];
  const hasFix =
    task.fix &&
    task.fix.type !== "jump";

  return (
    <div
      className="group flex items-start gap-2 rounded border border-[#2a2a2a] bg-[#141414] px-2 py-2 hover:border-[#444]"
      style={{ borderLeftColor: style.color, borderLeftWidth: 2 }}
    >
      <button
        type="button"
        onClick={() => onGoTo(task)}
        className="min-w-0 flex-1 text-left"
        title="Go to score"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="rounded px-1.5 py-0.5 text-[8px] font-bold uppercase"
            style={{ color: style.color, backgroundColor: style.bg }}
          >
            {task.title}
          </span>
          <span className="text-[8px] uppercase text-[#555]">
            {TASK_CATEGORY_LABELS[task.category]}
          </span>
          {task.measure != null && (
            <span className="font-mono text-[8px] text-[#666]">
              m{task.measure + 1}
            </span>
          )}
        </div>
        <p className="mt-1 text-[10px] leading-snug text-[#bbb]">{task.detail}</p>
      </button>
      <div className="flex shrink-0 flex-col gap-0.5">
        <button
          type="button"
          onClick={() => onGoTo(task)}
          className="rounded border border-[#333] px-2 py-0.5 text-[8px] text-[#aaa] hover:bg-[#222] hover:text-white"
        >
          Score
        </button>
        {hasFix && (
          <button
            type="button"
            onClick={() => onFix(task)}
            className="rounded px-2 py-0.5 text-[8px] font-semibold text-white hover:opacity-90"
            style={{ backgroundColor: ACCENT.control }}
          >
            Fix
          </button>
        )}
      </div>
    </div>
  );
}

interface TaskCenterProps {
  embedded?: boolean;
}

export function TaskCenter({ embedded = false }: TaskCenterProps) {
  const tracks = useMusicStore((s) => s.tracks);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const validationIssues = useMusicStore((s) => s.validationIssues);
  const jumpToMeasure = useMusicStore((s) => s.jumpToMeasure);
  const setSelectedNoteIds = useMusicStore((s) => s.setSelectedNoteIds);
  const applyAiSuggestion = useMusicStore((s) => s.applyAiSuggestion);
  const applyConductorFix = useMusicStore((s) => s.applyConductorFix);
  const fixNote = useMusicStore((s) => s.fixNote);
  const regenerateTensionMeasure = useMusicStore((s) => s.regenerateTensionMeasure);

  const [categoryFilter, setCategoryFilter] = useState<TaskCategory | "all">("all");

  const snapshot = useMemo(
    () =>
      buildTaskCenter({
        tracks,
        measureChords,
        timeSignature,
        globalSettings,
        mixerLevels,
        harmonySystemId,
        validationIssues,
      }),
    [
      tracks,
      measureChords,
      timeSignature,
      globalSettings,
      mixerLevels,
      harmonySystemId,
      validationIssues,
    ]
  );

  const filteredTasks = useMemo(() => {
    if (categoryFilter === "all") return snapshot.tasks;
    return snapshot.tasks.filter((t) => t.category === categoryFilter);
  }, [snapshot.tasks, categoryFilter]);

  const goToTask = (task: CompositionTask) => {
    const measure = task.measure ?? 0;
    jumpToMeasure(measure);
    if (task.noteId) {
      setSelectedNoteIds([task.noteId]);
    }
  };

  const fixTask = (task: CompositionTask) => {
    if (!task.fix) {
      goToTask(task);
      return;
    }
    switch (task.fix.type) {
      case "apply_ai_suggestion":
        applyAiSuggestion(task.fix.kind);
        break;
      case "apply_conductor_fix":
        applyConductorFix(task.fix.kind);
        break;
      case "fix_note": {
        const noteId =
          task.fix.type === "fix_note" ? task.fix.noteId : task.noteId;
        const issue = validationIssues.find((i) => i.noteId === noteId);
        if (issue) fixNote(issue);
        break;
      }
      case "regenerate_tension":
        regenerateTensionMeasure(task.fix.measure);
        jumpToMeasure(task.fix.measure);
        break;
      default:
        goToTask(task);
    }
  };

  const categories: (TaskCategory | "all")[] = [
    "all",
    "harmony",
    "counterpoint",
    "orchestration",
    "balance",
    "ai",
  ];

  return (
    <section
      className={`flex h-full flex-col overflow-hidden ${
        embedded ? "bg-[#0f0f0f]" : "ui-section bg-[#161616]"
      }`}
      aria-label="Task center"
    >
      <div className="shrink-0 border-b border-[#222] px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span
              className="text-[10px] font-bold uppercase tracking-widest"
              style={{ color: ACCENT.warning }}
            >
              Task Center
            </span>
            <span className="ml-2 text-[9px] text-[#666]">
              {snapshot.errorCount} errors · {snapshot.warningCount} warnings ·{" "}
              {snapshot.infoCount} suggestions
            </span>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded px-2 py-0.5 text-[8px] font-semibold uppercase ${
                categoryFilter === cat ? "text-white" : "text-[#666] hover:text-[#aaa]"
              }`}
              style={
                categoryFilter === cat
                  ? { backgroundColor: `${ACCENT.warning}33`, color: ACCENT.warning }
                  : undefined
              }
            >
              {cat === "all" ? "All" : TASK_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {filteredTasks.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-[11px] text-[#666]">
            No open tasks — add notes and harmony to surface issues like missing dominants,
            parallel fifths, and AI recommendations.
          </div>
        ) : (
          <div className="space-y-1.5">
            {filteredTasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onGoTo={goToTask}
                onFix={fixTask}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
