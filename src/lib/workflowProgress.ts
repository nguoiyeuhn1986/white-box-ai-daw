import type { Tracks, WorkflowStep } from "@/types/music";

export const WORKFLOW_STEPS: WorkflowStep[] = [
  "INSPIRATION",
  "MOTIF",
  "PHRASE",
  "THEME",
  "HARMONY",
  "COUNTERPOINT",
  "ORCHESTRATION",
  "MOVEMENT",
  "SYMPHONY",
  "EXPORT",
];

export const WORKFLOW_LABELS: Record<WorkflowStep, string> = {
  INSPIRATION: "Inspiration",
  MOTIF: "Motif",
  PHRASE: "Phrase",
  THEME: "Theme",
  HARMONY: "Harmony",
  COUNTERPOINT: "Counterpoint",
  ORCHESTRATION: "Orchestration",
  MOVEMENT: "Movement",
  SYMPHONY: "Symphony",
  EXPORT: "Export",
};

export const WORKFLOW_SHORT_LABELS: Record<WorkflowStep, string> = {
  INSPIRATION: "Insp",
  MOTIF: "Motif",
  PHRASE: "Phrase",
  THEME: "Theme",
  HARMONY: "Harm",
  COUNTERPOINT: "Cptr",
  ORCHESTRATION: "Orch",
  MOVEMENT: "Mvt",
  SYMPHONY: "Sym",
  EXPORT: "Export",
};

export const WORKFLOW_DESCRIPTIONS: Record<WorkflowStep, string> = {
  INSPIRATION: "Prompt, leitmotif, and creative direction",
  MOTIF: "Short melodic cell on the staff",
  PHRASE: "Motif expanded into a musical phrase",
  THEME: "Complete melodic theme ready for development",
  HARMONY: "Chord progression and harmonic support",
  COUNTERPOINT: "Independent voices and call-and-response",
  ORCHESTRATION: "Assign themes across instrument families",
  MOVEMENT: "Extended form across multiple measures",
  SYMPHONY: "Full ensemble — all orchestral sections",
  EXPORT: "Render, validate, and export the score",
};

export type WorkflowStageStatus =
  | "locked"
  | "ready"
  | "in_progress"
  | "complete";

export interface WorkflowStageView {
  step: WorkflowStep;
  index: number;
  label: string;
  shortLabel: string;
  description: string;
  isComplete: boolean;
  isAccessible: boolean;
  isActive: boolean;
  status: WorkflowStageStatus;
  progress: number;
  requirement: string;
}

export interface WorkflowSnapshot {
  stages: WorkflowStageView[];
  overallProgress: number;
  completedCount: number;
  currentStepIndex: number;
}

export interface WorkflowEvaluationInput {
  tracks: Tracks;
  aiPrompt: string;
  leitmotif: string | null;
  measureChords: Record<number, string>;
  activeStep: WorkflowStep;
  timeSignature?: string;
}

function countPitched(notes: Tracks[keyof Tracks]): number {
  return notes.filter((n) => n.velocity > 0).length;
}

function allNotes(tracks: Tracks) {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function measureSpan(notes: ReturnType<typeof allNotes>, measureBeats = 4): number {
  if (notes.length === 0) return 0;
  const maxEnd = Math.max(...notes.map((n) => n.time + n.duration));
  return Math.ceil(maxEnd / measureBeats);
}

function familiesWithNotes(tracks: Tracks): number {
  return (["strings", "woodwinds", "brass", "percussion"] as const).filter(
    (f) => countPitched(tracks[f]) > 0
  ).length;
}

export function stageCompletion(
  step: WorkflowStep,
  input: WorkflowEvaluationInput
): { complete: boolean; progress: number; requirement: string } {
  const { tracks, aiPrompt, leitmotif, measureChords } = input;
  const strings = countPitched(tracks.strings);
  const woodwinds = countPitched(tracks.woodwinds);
  const brass = countPitched(tracks.brass);
  const percussion = countPitched(tracks.percussion);
  const total = strings + woodwinds + brass + percussion;
  const stringNotes = tracks.strings.filter((n) => n.velocity > 0);
  const span = measureSpan(stringNotes);
  const chordCount = Object.values(measureChords).filter(Boolean).length;
  const families = familiesWithNotes(tracks);

  switch (step) {
    case "INSPIRATION": {
      const hasPrompt = aiPrompt.trim().length > 0;
      const hasTag = leitmotif !== null;
      const progress = hasPrompt && hasTag ? 100 : hasPrompt || hasTag ? 60 : 0;
      return {
        complete: hasPrompt || hasTag,
        progress,
        requirement: "Add an AI prompt or select a leitmotif tag",
      };
    }
    case "MOTIF":
      return {
        complete: strings >= 1,
        progress: strings >= 1 ? 100 : 0,
        requirement: "Place at least one melody note (Piano Input or staff)",
      };
    case "PHRASE":
      return {
        complete: strings >= 3 || span >= 2,
        progress: Math.min(100, Math.round(((Math.min(strings, 3) / 3) * 70 + (Math.min(span, 2) / 2) * 30))),
        requirement: "Expand the motif across 3+ notes or 2+ measures",
      };
    case "THEME":
      return {
        complete: strings >= 6 || span >= 4,
        progress: Math.min(100, Math.round(((Math.min(strings, 6) / 6) * 60 + (Math.min(span, 4) / 4) * 40))),
        requirement: "Develop a theme with 6+ notes or 4+ measures",
      };
    case "HARMONY":
      return {
        complete: chordCount >= 2 || woodwinds >= 2 || total >= 10,
        progress: Math.min(
          100,
          Math.round(
            (Math.min(chordCount, 4) / 4) * 50 +
              (Math.min(woodwinds, 4) / 4) * 30 +
              (total >= 10 ? 20 : 0)
          )
        ),
        requirement: "Set chord symbols or add harmonic voices",
      };
    case "COUNTERPOINT":
      return {
        complete: (strings >= 2 && woodwinds >= 2) || families >= 2,
        progress: Math.min(
          100,
          Math.round((Math.min(strings, 4) / 4) * 40 + (Math.min(woodwinds, 4) / 4) * 60)
        ),
        requirement: "Add a second independent voice (e.g. woodwinds)",
      };
    case "ORCHESTRATION":
      return {
        complete: families >= 3 || brass + percussion >= 2,
        progress: Math.min(100, Math.round((families / 4) * 100)),
        requirement: "Distribute material across 3+ instrument families",
      };
    case "MOVEMENT":
      return {
        complete: span >= 8 || total >= 24,
        progress: Math.min(
          100,
          Math.round((Math.min(span, 8) / 8) * 50 + (Math.min(total, 24) / 24) * 50)
        ),
        requirement: "Build an 8-measure movement or 24+ total notes",
      };
    case "SYMPHONY":
      return {
        complete: families === 4,
        progress: Math.round((families / 4) * 100),
        requirement: "Fill all four orchestral sections with notes",
      };
    case "EXPORT":
      return {
        complete: total >= 8 && families >= 2,
        progress: Math.min(100, Math.round((Math.min(total, 16) / 16) * 100)),
        requirement: "Complete orchestration before final export",
      };
    default:
      return { complete: false, progress: 0, requirement: "" };
  }
}

export function evaluateWorkflow(input: WorkflowEvaluationInput): WorkflowSnapshot {
  const completions = WORKFLOW_STEPS.map((step) => stageCompletion(step, input));

  let firstIncomplete = WORKFLOW_STEPS.length - 1;
  for (let i = 0; i < WORKFLOW_STEPS.length; i++) {
    if (!completions[i].complete) {
      firstIncomplete = i;
      break;
    }
    if (i === WORKFLOW_STEPS.length - 1) firstIncomplete = WORKFLOW_STEPS.length - 1;
  }

  const allComplete = completions.every((c) => c.complete);
  const currentStepIndex = WORKFLOW_STEPS.indexOf(input.activeStep);

  const stages: WorkflowStageView[] = WORKFLOW_STEPS.map((step, index) => {
    const { complete, progress, requirement } = completions[index];
    const isActive = step === input.activeStep;
    const isAccessible = complete || index === firstIncomplete || (allComplete && step === "EXPORT");

    let status: WorkflowStageStatus = "locked";
    if (complete) status = "complete";
    else if (isActive) status = "in_progress";
    else if (isAccessible) status = "ready";

    return {
      step,
      index,
      label: WORKFLOW_LABELS[step],
      shortLabel: WORKFLOW_SHORT_LABELS[step],
      description: WORKFLOW_DESCRIPTIONS[step],
      isComplete: complete,
      isAccessible,
      isActive,
      status,
      progress,
      requirement,
    };
  });

  const completedCount = completions.filter((c) => c.complete).length;
  const overallProgress = Math.round((completedCount / WORKFLOW_STEPS.length) * 100);

  return {
    stages,
    overallProgress,
    completedCount,
    currentStepIndex,
  };
}

export function canNavigateToStep(
  snapshot: WorkflowSnapshot,
  step: WorkflowStep
): boolean {
  const stage = snapshot.stages.find((s) => s.step === step);
  return stage?.isAccessible ?? false;
}

export function advanceWorkflowStep(current: WorkflowStep): WorkflowStep | null {
  const idx = WORKFLOW_STEPS.indexOf(current);
  if (idx < 0 || idx >= WORKFLOW_STEPS.length - 1) return null;
  return WORKFLOW_STEPS[idx + 1];
}

/** Map legacy step values from saved scores (migration). */
export function migrateWorkflowStep(step: string): WorkflowStep {
  const map: Record<string, WorkflowStep> = {
    INPUT: "INSPIRATION",
    STYLE: "MOTIF",
    HARMONY: "HARMONY",
    ORCHESTRATION: "ORCHESTRATION",
    EXPORT: "EXPORT",
  };
  if (WORKFLOW_STEPS.includes(step as WorkflowStep)) return step as WorkflowStep;
  return map[step] ?? "INSPIRATION";
}
