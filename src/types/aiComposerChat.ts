import type { AiComposerGoal } from "@/types/aiComposer";

export const AI_QUICK_ACTION_IDS = [
  "compose",
  "develop",
  "continue",
  "orchestrate",
  "reharmonize",
  "simplify",
  "expand",
  "modulate",
  "analyze",
  "explain",
] as const;

export type AiQuickActionId = (typeof AI_QUICK_ACTION_IDS)[number];

export const AI_QUICK_ACTION_LABELS: Record<AiQuickActionId, string> = {
  compose: "Compose",
  develop: "Develop",
  continue: "Continue",
  orchestrate: "Orchestrate",
  reharmonize: "Reharmonize",
  simplify: "Simplify",
  expand: "Expand",
  modulate: "Modulate",
  analyze: "Analyze",
  explain: "Explain",
};

export const AI_QUICK_ACTION_HINTS: Record<AiQuickActionId, string> = {
  compose: "New thematic material from your instruction",
  develop: "Develop the motif with variations",
  continue: "Extend the current phrase",
  orchestrate: "Assign parts across the orchestra",
  reharmonize: "Fresh harmonic underpinning",
  simplify: "Thin texture and reduce density",
  expand: "Widen register and lengthen the idea",
  modulate: "Move to a related key",
  analyze: "Open Harmony · Counterpoint · Timeline",
  explain: "Describe what the score is doing",
};

/** Maps quick actions to composer goals (when applicable). */
export const AI_QUICK_ACTION_GOALS: Partial<Record<AiQuickActionId, AiComposerGoal>> =
  {
    compose: "COMPOSE",
    develop: "DEVELOP",
    continue: "CONTINUE",
    orchestrate: "ORCHESTRATE",
    reharmonize: "REHARMONIZE",
    simplify: "SIMPLIFY",
    expand: "DEVELOP",
  };

export type AiChatRole = "user" | "assistant" | "system";

export interface AiChatMessage {
  id: string;
  role: AiChatRole;
  content: string;
  timestamp: number;
  actionId?: AiQuickActionId;
  /** LLM provider for assistant turns */
  source?: "openai" | "local";
}

export const AI_CHAT_PLACEHOLDER =
  "Viết đoạn phát triển theo phong cách Mahler…";
