export const AI_COMPOSER_GOALS = [
  "COMPOSE",
  "CONTINUE",
  "DEVELOP",
  "HARMONIZE",
  "REHARMONIZE",
  "ORCHESTRATE",
  "SIMPLIFY",
  "MAKE_MORE_DRAMATIC",
  "MAKE_MORE_EPIC",
  "MAKE_MORE_EMOTIONAL",
] as const;

export type AiComposerGoal = (typeof AI_COMPOSER_GOALS)[number];

export const AI_GOAL_LABELS: Record<AiComposerGoal, string> = {
  COMPOSE: "Compose",
  CONTINUE: "Continue",
  DEVELOP: "Develop",
  HARMONIZE: "Harmonize",
  REHARMONIZE: "Reharmonize",
  ORCHESTRATE: "Orchestrate",
  SIMPLIFY: "Simplify",
  MAKE_MORE_DRAMATIC: "Make More Dramatic",
  MAKE_MORE_EPIC: "Make More Epic",
  MAKE_MORE_EMOTIONAL: "Make More Emotional",
};

export const AI_STYLE_PRESETS = [
  "symphonic",
  "cinematic",
  "romantic",
  "minimalist",
  "dramatic",
  "epic",
] as const;

export type AiStylePreset = (typeof AI_STYLE_PRESETS)[number];

export interface AiComposerSettings {
  creativity: number;
  similarityToMotif: number;
  complexity: number;
  style: AiStylePreset;
  instrumentDensity: number;
}

export interface AiComposerResult {
  tracks: import("@/types/music").Tracks;
  explanation: string;
  summary: string;
  suggestedStep?: import("@/types/music").WorkflowStep;
  measureChords?: Record<number, string>;
  tensionGuidance?: string;
}

export const DEFAULT_AI_COMPOSER_SETTINGS: AiComposerSettings = {
  creativity: 55,
  similarityToMotif: 70,
  complexity: 50,
  style: "symphonic",
  instrumentDensity: 80,
};
