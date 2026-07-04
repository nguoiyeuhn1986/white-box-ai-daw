import type { AiComposerGoal } from "@/types/aiComposer";
import type { AiChatMessage } from "@/types/aiComposerChat";

export interface ComposerChatScoreContext {
  key: string;
  tempo: number;
  timeSignature: string;
  step: string;
  leitmotif: string | null;
  noteCount: number;
  stringNotes: number;
  chordMeasures: number;
  lastSummary: string | null;
}

export interface ComposerChatRequest {
  messages: Pick<AiChatMessage, "role" | "content">[];
  scoreContext: ComposerChatScoreContext;
}

export interface ComposerChatResponse {
  reply: string;
  shouldCompose: boolean;
  goal: AiComposerGoal | null;
  instruction: string | null;
  source: "openai" | "local";
}

export const COMPOSER_CHAT_GOALS: AiComposerGoal[] = [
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
];
