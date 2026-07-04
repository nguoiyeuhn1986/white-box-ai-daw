import type { AiSuggestionKind } from "@/types/aiSuggestions";
import type { ConductorFixKind } from "@/types/aiConductor";

export type TaskCategory =
  | "harmony"
  | "counterpoint"
  | "orchestration"
  | "balance"
  | "ai";

export type TaskKind =
  | "missing_dominant"
  | "weak_cadence"
  | "parallel_fifth"
  | "parallel_octave"
  | "unresolved_leading_tone"
  | "incomplete_orchestration"
  | "weak_balance"
  | "counterpoint_warning"
  | "ai_recommendation"
  | "weak_tension"
  | "validation";

export type TaskSeverity = "error" | "warning" | "info";

export type TaskFixAction =
  | { type: "jump" }
  | { type: "apply_ai_suggestion"; kind: AiSuggestionKind }
  | { type: "apply_conductor_fix"; kind: ConductorFixKind }
  | { type: "fix_note"; noteId: string }
  | { type: "regenerate_tension"; measure: number };

export interface CompositionTask {
  id: string;
  kind: TaskKind;
  category: TaskCategory;
  title: string;
  detail: string;
  severity: TaskSeverity;
  measure: number | null;
  noteId?: string;
  fix?: TaskFixAction;
}

export interface TaskCenterSnapshot {
  tasks: CompositionTask[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
}

export const TASK_KIND_LABELS: Record<TaskKind, string> = {
  missing_dominant: "Missing dominant",
  weak_cadence: "Weak cadence",
  parallel_fifth: "Parallel fifth",
  parallel_octave: "Parallel octave",
  unresolved_leading_tone: "Unresolved leading tone",
  incomplete_orchestration: "Incomplete orchestration",
  weak_balance: "Weak balance",
  counterpoint_warning: "Counterpoint warning",
  ai_recommendation: "AI recommendation",
  weak_tension: "Weak tension",
  validation: "Range violation",
};

export const TASK_CATEGORY_LABELS: Record<TaskCategory, string> = {
  harmony: "Harmony",
  counterpoint: "Counterpoint",
  orchestration: "Orchestration",
  balance: "Balance",
  ai: "AI",
};
