import type {
  InspectorContextKind,
  InspectorFieldDef,
} from "@/types/compositionInspector";

export interface InspectorHistoryEntry {
  id: string;
  contextKind: InspectorContextKind;
  title: string;
  timestamp: number;
  fields: InspectorFieldDef[];
}

const MAX_HISTORY = 32;

let history: InspectorHistoryEntry[] = [];
const SERVER_HISTORY: InspectorHistoryEntry[] = [];

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function subscribeInspectorHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getInspectorHistorySnapshot(): InspectorHistoryEntry[] {
  return history;
}

export function getInspectorHistoryServerSnapshot(): InspectorHistoryEntry[] {
  return SERVER_HISTORY;
}

export function pushInspectorHistory(entry: Omit<InspectorHistoryEntry, "id" | "timestamp">): void {
  history = [
    {
      ...entry,
      id: `ih-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
    },
    ...history,
  ].slice(0, MAX_HISTORY);
  emit();
}

export function clearInspectorHistory(): void {
  history = [];
  emit();
}

export function resetInspectorHistoryForTests(): void {
  history = [];
  emit();
}
