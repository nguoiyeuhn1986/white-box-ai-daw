export const COMPOSE_MAIN_TABS = [
  "compose",
  "analyze",
  "orchestrate",
  "ai_suggestions",
  "composition_map",
] as const;

export type ComposeMainTabId = (typeof COMPOSE_MAIN_TABS)[number];

export const COMPOSE_MAIN_TAB_LABELS: Record<ComposeMainTabId, string> = {
  compose: "Score",
  analyze: "Analyze",
  orchestrate: "Orchestrate",
  ai_suggestions: "AI Suggestions",
  composition_map: "Composition Map",
};

export const DEFAULT_COMPOSE_MAIN_TAB: ComposeMainTabId = "compose";
