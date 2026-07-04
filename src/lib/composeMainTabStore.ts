import type { ComposeMainTabId } from "@/types/composeMainTab";
import { DEFAULT_COMPOSE_MAIN_TAB } from "@/types/composeMainTab";

let activeTab: ComposeMainTabId = DEFAULT_COMPOSE_MAIN_TAB;
const SERVER_TAB: ComposeMainTabId = DEFAULT_COMPOSE_MAIN_TAB;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((l) => l());
}

export function getComposeMainTabSnapshot(): ComposeMainTabId {
  return activeTab;
}

export function getComposeMainTabServerSnapshot(): ComposeMainTabId {
  return SERVER_TAB;
}

export function subscribeComposeMainTab(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setComposeMainTab(tab: ComposeMainTabId): void {
  if (activeTab === tab) return;
  activeTab = tab;
  emit();
}

/** Toggle AI Suggestions tab vs Score (compose) tab. */
export function toggleAiSuggestionsTab(): void {
  if (activeTab === "ai_suggestions") {
    setComposeMainTab("compose");
  } else {
    setComposeMainTab("ai_suggestions");
  }
}

export function resetComposeMainTabForTests(): void {
  activeTab = DEFAULT_COMPOSE_MAIN_TAB;
  emit();
}
