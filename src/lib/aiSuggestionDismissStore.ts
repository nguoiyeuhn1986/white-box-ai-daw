const STORAGE_KEY = "white-box-ai-suggestion-dismissed";

export interface AiSuggestionDismissEntry {
  id: string;
  title: string;
  dismissedAt: number;
}

let dismissed: AiSuggestionDismissEntry[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((l) => l());
}

function readFromStorage(): AiSuggestionDismissEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AiSuggestionDismissEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persist(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dismissed.slice(0, 128)));
  } catch {
    /* ignore */
  }
}

// Do not read localStorage at module load — hydrate after mount.

export function getAiSuggestionDismissSnapshot(): AiSuggestionDismissEntry[] {
  return dismissed;
}

export function hydrateAiSuggestionDismissFromStorage(): void {
  const next = readFromStorage();
  if (
    next.length === dismissed.length &&
    next.every((entry, i) => entry.id === dismissed[i]?.id)
  ) {
    return;
  }
  dismissed = next;
  emit();
}

export function getAiSuggestionDismissServerSnapshot(): AiSuggestionDismissEntry[] {
  return [];
}

export function subscribeAiSuggestionDismiss(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function dismissAiSuggestion(id: string, title: string): void {
  if (dismissed.some((d) => d.id === id)) return;
  dismissed = [{ id, title, dismissedAt: Date.now() }, ...dismissed].slice(0, 128);
  persist();
  emit();
}

export function isAiSuggestionDismissed(id: string): boolean {
  return dismissed.some((d) => d.id === id);
}

export function clearAiSuggestionDismissHistory(): void {
  dismissed = [];
  persist();
  emit();
}

export function resetAiSuggestionDismissForTests(): void {
  dismissed = [];
  emit();
}
