import type { AiComposerGoal } from "@/types/aiComposer";
import type { AiPipelineStage } from "@/types/aiPipeline";
import type { GlobalSettings, Tracks } from "@/types/music";

export const AI_COMMAND_CATEGORIES = [
  "melody",
  "harmony",
  "orchestration",
  "form",
  "refinement",
] as const;

export type AiCommandCategory = (typeof AI_COMMAND_CATEGORIES)[number];

export const AI_COMMAND_CATEGORY_LABELS: Record<AiCommandCategory, string> = {
  melody: "Melody & Motif",
  harmony: "Harmony",
  orchestration: "Orchestration",
  form: "Form & Structure",
  refinement: "Refinement",
};

export const AI_COMMAND_IDS = [
  "generate-motif",
  "generate-phrase",
  "generate-theme",
  "develop-motif",
  "continue-melody",
  "generate-counterpoint",
  "generate-harmony",
  "generate-bass",
  "generate-orchestration",
  "generate-strings",
  "generate-brass",
  "generate-choir",
  "generate-woodwinds",
  "reharmonize",
  "transpose",
  "humanize",
  "voice-leading",
  "cadence-fix",
  "balance-orchestra",
  "style-transfer",
  "generate-variation",
  "generate-transition",
  "generate-development",
  "generate-coda",
  "generate-ending",
] as const;

export type AiCommandId = (typeof AI_COMMAND_IDS)[number];

export interface AiCommandDefinition {
  id: AiCommandId;
  label: string;
  hint: string;
  icon: string;
  category: AiCommandCategory;
  pipelineStage?: AiPipelineStage;
  goal?: AiComposerGoal;
  defaultInstruction?: string;
  handler?: "transpose" | "cadence-fix" | "balance-orchestra" | "family-strings" | "family-brass" | "family-choir" | "family-woodwinds" | "generate-bass";
}

export interface AiCommandCompareSnapshot {
  title: string;
  preview: string;
  explain: string;
  noteCountsBefore: Record<string, number>;
  noteCountsAfter: Record<string, number>;
  chordsBefore: Record<number, string>;
  chordsAfter: Record<number, string>;
}

export interface AiCommandVariation {
  id: string;
  label: string;
  preview: string;
  explain: string;
  summary: string;
  tracks: Tracks;
  measureChords?: Record<number, string>;
  globalSettings?: Partial<GlobalSettings>;
}

export const AI_COMMANDS: AiCommandDefinition[] = [
  { id: "generate-motif", label: "Generate Motif", hint: "Short melodic cell (2–4 notes)", icon: "♩", category: "melody", pipelineStage: "MOTIF", defaultInstruction: "Generate a memorable 2–4 note motif" },
  { id: "generate-phrase", label: "Generate Phrase", hint: "Complete musical phrase", icon: "♪", category: "melody", pipelineStage: "PHRASE", defaultInstruction: "Generate a balanced 4–8 measure phrase" },
  { id: "generate-theme", label: "Generate Theme", hint: "Full thematic idea", icon: "𝄞", category: "melody", pipelineStage: "THEME", defaultInstruction: "Generate a singable orchestral theme" },
  { id: "develop-motif", label: "Develop Motif", hint: "Expand motif into longer idea", icon: "↗", category: "melody", goal: "DEVELOP", defaultInstruction: "Develop the motif with sequence and extension" },
  { id: "continue-melody", label: "Continue Melody", hint: "Extend existing melodic line", icon: "→", category: "melody", goal: "CONTINUE", defaultInstruction: "Continue the melody with coherent contour" },
  { id: "generate-counterpoint", label: "Generate Counterpoint", hint: "Add contrapuntal voices", icon: "≋", category: "harmony", pipelineStage: "COUNTERPOINT", defaultInstruction: "Add counterpoint with smooth voice leading" },
  { id: "generate-harmony", label: "Generate Harmony", hint: "Harmonize current material", icon: "♯", category: "harmony", goal: "HARMONIZE", pipelineStage: "HARMONY", defaultInstruction: "Harmonize the theme in the current key" },
  { id: "generate-bass", label: "Generate Bass", hint: "Bass line and harmonic foundation", icon: "𝄢", category: "harmony", handler: "generate-bass", goal: "HARMONIZE", defaultInstruction: "Generate a supportive bass line" },
  { id: "reharmonize", label: "Reharmonize", hint: "Fresh harmony, same melody", icon: "↻", category: "harmony", goal: "REHARMONIZE", defaultInstruction: "Reharmonize while preserving the melody" },
  { id: "voice-leading", label: "Voice Leading", hint: "Smooth voice-leading corrections", icon: "⌇", category: "harmony", pipelineStage: "COUNTERPOINT", defaultInstruction: "Improve voice leading between all parts" },
  { id: "cadence-fix", label: "Cadence Fix", hint: "Strengthen phrase endings", icon: "⊣", category: "harmony", handler: "cadence-fix", defaultInstruction: "Fix cadence with clear dominant → tonic" },
  { id: "generate-orchestration", label: "Generate Orchestration", hint: "Full orchestral layout", icon: "🎻", category: "orchestration", pipelineStage: "ORCHESTRATION", defaultInstruction: "Orchestrate across all families" },
  { id: "generate-strings", label: "Generate Strings", hint: "String section writing", icon: "V", category: "orchestration", handler: "family-strings", goal: "ORCHESTRATE", defaultInstruction: "Write for string section" },
  { id: "generate-brass", label: "Generate Brass", hint: "Brass choir and fanfares", icon: "T", category: "orchestration", handler: "family-brass", goal: "ORCHESTRATE", defaultInstruction: "Add brass colors and weight" },
  { id: "generate-choir", label: "Generate Choir", hint: "Choral SATB texture", icon: "C", category: "orchestration", handler: "family-choir", goal: "ORCHESTRATE", defaultInstruction: "Add choir-like ensemble texture" },
  { id: "generate-woodwinds", label: "Generate Woodwinds", hint: "Woodwind lines and blends", icon: "F", category: "orchestration", handler: "family-woodwinds", goal: "ORCHESTRATE", defaultInstruction: "Add woodwind counter-melodies" },
  { id: "balance-orchestra", label: "Balance Orchestra", hint: "Rebalance register and density", icon: "⚖", category: "orchestration", handler: "balance-orchestra", defaultInstruction: "Balance orchestral families and dynamics" },
  { id: "generate-variation", label: "Generate Variation", hint: "Thematic variation", icon: "◇", category: "form", goal: "DEVELOP", defaultInstruction: "Create a thematic variation" },
  { id: "generate-transition", label: "Generate Transition", hint: "Bridge between sections", icon: "⇢", category: "form", goal: "CONTINUE", defaultInstruction: "Write a transitional bridge passage" },
  { id: "generate-development", label: "Generate Development", hint: "Development section material", icon: "◈", category: "form", goal: "DEVELOP", defaultInstruction: "Develop and fragment thematic material" },
  { id: "generate-coda", label: "Generate Coda", hint: "Closing coda section", icon: "◼", category: "form", goal: "CONTINUE", defaultInstruction: "Write a coda that summarizes the movement" },
  { id: "generate-ending", label: "Generate Ending", hint: "Final cadence and tail", icon: "■", category: "form", handler: "cadence-fix", goal: "CONTINUE", defaultInstruction: "Write a convincing final ending" },
  { id: "transpose", label: "Transpose", hint: "Transpose material to related key", icon: "↕", category: "refinement", handler: "transpose", defaultInstruction: "Transpose to dominant key area" },
  { id: "humanize", label: "Humanize", hint: "Natural phrasing and dynamics", icon: "♡", category: "refinement", goal: "MAKE_MORE_EMOTIONAL", defaultInstruction: "Humanize phrasing, dynamics, and expression" },
  { id: "style-transfer", label: "Style Transfer", hint: "Apply style preset to material", icon: "✦", category: "refinement", goal: "COMPOSE", defaultInstruction: "Transfer to cinematic symphonic style" },
];

export const AI_COMMAND_BY_ID: Record<AiCommandId, AiCommandDefinition> =
  Object.fromEntries(AI_COMMANDS.map((cmd) => [cmd.id, cmd])) as Record<
    AiCommandId,
    AiCommandDefinition
  >;

export function commandsByCategory(): Record<AiCommandCategory, AiCommandDefinition[]> {
  const grouped = Object.fromEntries(
    AI_COMMAND_CATEGORIES.map((c) => [c, [] as AiCommandDefinition[]])
  ) as Record<AiCommandCategory, AiCommandDefinition[]>;
  for (const cmd of AI_COMMANDS) {
    grouped[cmd.category].push(cmd);
  }
  return grouped;
}

export const LEGACY_AI_COMMAND_ALIASES: Record<string, AiCommandId> = {
  "ai-composer": "style-transfer",
  variation: "generate-variation",
};

export function resolveAiCommandId(id: string): AiCommandId | null {
  if ((AI_COMMAND_IDS as readonly string[]).includes(id)) return id as AiCommandId;
  return LEGACY_AI_COMMAND_ALIASES[id] ?? null;
}
