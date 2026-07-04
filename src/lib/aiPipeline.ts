import { analyzeTheme } from "@/lib/analyzeTheme";
import { executeAiComposer, effectiveDensity } from "@/lib/aiComposerEngine";
import { mockAIGenerate, mockCallAndResponse } from "@/lib/mockAI";
import type { AiComposerSettings } from "@/types/aiComposer";
import type {
  AiPipelineStage,
  AiPipelineStageStatus,
  AiPipelineStageView,
} from "@/types/aiPipeline";
import {
  emptyTracks,
  type GlobalSettings,
  type Note,
  type Tracks,
  type WorkflowStep,
} from "@/types/music";
import {
  WORKFLOW_DESCRIPTIONS,
  WORKFLOW_SHORT_LABELS,
  WORKFLOW_LABELS,
} from "@/lib/workflowProgress";

export const AI_PIPELINE_STAGES: AiPipelineStage[] = [
  "MOTIF",
  "PHRASE",
  "THEME",
  "HARMONY",
  "COUNTERPOINT",
  "ORCHESTRATION",
  "MOVEMENT",
  "SYMPHONY",
];

/** Rough per-stage async cost for UI estimates (ms). */
export const PIPELINE_STAGE_ESTIMATES_MS: Record<AiPipelineStage, number> = {
  MOTIF: 900,
  PHRASE: 650,
  THEME: 750,
  HARMONY: 1400,
  COUNTERPOINT: 550,
  ORCHESTRATION: 1600,
  MOVEMENT: 700,
  SYMPHONY: 1900,
};

export interface AiPipelineInput {
  instruction: string;
  settings: AiComposerSettings;
  tracks: Tracks;
  globalSettings: GlobalSettings;
  leitmotif: string | null;
  measureChords?: Record<number, string>;
}

export interface AiPipelineStageResult {
  tracks: Tracks;
  step: WorkflowStep;
  key?: string;
  tempo?: number;
  measureChords?: Record<number, string>;
  summary: string;
}

function themeNotes(tracks: Tracks): Note[] {
  return tracks.strings.filter((n) => n.velocity > 0);
}

function mockInputFromPipeline(input: AiPipelineInput) {
  const density = effectiveDensity(input.settings);
  const style =
    input.leitmotif === "U buồn"
      ? "sad cinematic"
      : input.leitmotif === "Kịch tính"
        ? "dramatic symphonic"
        : input.leitmotif === "Vui"
          ? "happy"
          : input.settings.style;
  return {
    text: input.instruction || "symphonic theme",
    density,
    year: input.globalSettings.year,
    style,
    leitmotif: input.leitmotif ?? undefined,
  };
}

function composerInput(input: AiPipelineInput, tracks: Tracks) {
  return {
    instruction: input.instruction,
    settings: input.settings,
    tracks,
    globalSettings: input.globalSettings,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
  };
}

/**
 * Run a single pipeline stage using existing generation engines.
 */
export async function executePipelineStage(
  stage: AiPipelineStage,
  input: AiPipelineInput
): Promise<AiPipelineStageResult> {
  let tracks = input.tracks;
  let measureChords = input.measureChords;
  let key = input.globalSettings.key;
  let tempo = input.globalSettings.tempo;
  let summary = "";

  switch (stage) {
    case "MOTIF": {
      const generated = await mockAIGenerate(mockInputFromPipeline(input));
      const motif = generated.strings.filter((n) => n.velocity > 0).slice(0, 4);
      tracks = { ...emptyTracks(), strings: motif };
      const analysis = analyzeTheme(motif);
      key = analysis.suggestedKey;
      tempo = analysis.suggestedTempo;
      summary = `Motif — ${motif.length} melody notes`;
      break;
    }
    case "PHRASE": {
      const result = await executeAiComposer({
        goal: "CONTINUE",
        ...composerInput(input, tracks),
      });
      tracks = result.tracks;
      measureChords = result.measureChords ?? measureChords;
      key = input.globalSettings.key;
      tempo = input.globalSettings.tempo;
      summary = result.summary;
      break;
    }
    case "THEME": {
      const result = await executeAiComposer({
        goal: "DEVELOP",
        ...composerInput(input, tracks),
      });
      tracks = result.tracks;
      summary = result.summary;
      break;
    }
    case "HARMONY": {
      const result = await executeAiComposer({
        goal: "HARMONIZE",
        ...composerInput(input, tracks),
      });
      tracks = result.tracks;
      measureChords = result.measureChords ?? measureChords;
      summary = result.summary;
      break;
    }
    case "COUNTERPOINT": {
      let theme = themeNotes(tracks);
      if (theme.length === 0) {
        const extended = await executeAiComposer({
          goal: "CONTINUE",
          ...composerInput(input, tracks),
        });
        tracks = extended.tracks;
        theme = themeNotes(tracks);
      }
      const response = await mockCallAndResponse(theme);
      tracks = {
        ...tracks,
        woodwinds: [
          ...tracks.woodwinds,
          ...response.map((n) => ({
            ...n,
            track: "woodwinds" as const,
            instrument: n.instrument || "flute",
          })),
        ],
      };
      summary = `Counterpoint — ${response.length} response voices added`;
      break;
    }
    case "ORCHESTRATION": {
      const result = await executeAiComposer({
        goal: "ORCHESTRATE",
        ...composerInput(input, tracks),
      });
      tracks = result.tracks;
      summary = result.summary;
      break;
    }
    case "MOVEMENT": {
      const extended = await executeAiComposer({
        goal: "CONTINUE",
        ...composerInput(input, tracks),
      });
      const dramatic = await executeAiComposer({
        goal: "MAKE_MORE_DRAMATIC",
        ...composerInput(input, extended.tracks),
      });
      tracks = dramatic.tracks;
      summary = `${extended.summary} · ${dramatic.summary}`;
      break;
    }
    case "SYMPHONY": {
      const result = await executeAiComposer({
        goal: "MAKE_MORE_EPIC",
        ...composerInput(input, tracks),
      });
      tracks = result.tracks;
      summary = result.summary;
      break;
    }
    default:
      summary = "Unknown stage";
  }

  const analysis = analyzeTheme([...tracks.strings, ...tracks.woodwinds]);
  return {
    tracks,
    step: stage,
    key: analysis.suggestedKey ?? key,
    tempo: analysis.suggestedTempo ?? tempo,
    measureChords,
    summary,
  };
}

export async function executeFullPipeline(
  input: AiPipelineInput
): Promise<{ tracks: Tracks; measureChords?: Record<number, string>; key: string; tempo: number }> {
  let tracks = input.tracks;
  let measureChords = input.measureChords;
  let key = input.globalSettings.key;
  let tempo = input.globalSettings.tempo;

  for (const stage of AI_PIPELINE_STAGES) {
    const result = await executePipelineStage(stage, {
      ...input,
      tracks,
      measureChords,
      globalSettings: { ...input.globalSettings, key, tempo },
    });
    tracks = result.tracks;
    measureChords = result.measureChords ?? measureChords;
    key = result.key ?? key;
    tempo = result.tempo ?? tempo;
  }

  return { tracks, measureChords, key, tempo };
}

export function estimatePipelineDuration(
  stages: AiPipelineStage[] = AI_PIPELINE_STAGES
): number {
  return stages.reduce((sum, s) => sum + PIPELINE_STAGE_ESTIMATES_MS[s], 0);
}

export function formatEstimatedDuration(ms: number): string {
  if (ms < 1000) return `~${ms}ms`;
  const sec = Math.round(ms / 100) / 10;
  return sec < 10 ? `~${sec}s` : `~${Math.round(sec)}s`;
}

export function getPipelineStageViews(
  completedStages: AiPipelineStage[],
  runningStage: AiPipelineStage | null,
  isGenerating: boolean
): AiPipelineStageView[] {
  const completedSet = new Set(completedStages);
  const firstPending = AI_PIPELINE_STAGES.find((s) => !completedSet.has(s));

  return AI_PIPELINE_STAGES.map((stage, index) => {
    let status: AiPipelineStageStatus;
    if (completedSet.has(stage)) {
      status = "completed";
    } else if (runningStage === stage) {
      status = "current";
    } else if (!isGenerating && stage === firstPending) {
      status = "current";
    } else {
      status = "pending";
    }

    return {
      stage,
      index,
      label: WORKFLOW_LABELS[stage],
      shortLabel: WORKFLOW_SHORT_LABELS[stage],
      description: WORKFLOW_DESCRIPTIONS[stage],
      status,
      estimatedMs: PIPELINE_STAGE_ESTIMATES_MS[stage],
    };
  });
}

export function nextRunnableStage(
  completedStages: AiPipelineStage[]
): AiPipelineStage {
  const completedSet = new Set(completedStages);
  return (
    AI_PIPELINE_STAGES.find((s) => !completedSet.has(s)) ?? "MOTIF"
  );
}
