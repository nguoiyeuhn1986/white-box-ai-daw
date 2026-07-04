import type { VersionManagerView } from "@/lib/versionManager";

export interface VersionManagerUiState {
  selectedGroupId: string | null;
  selectedEntryId: string | null;
  compareEntryIdA: string | null;
  compareEntryIdB: string | null;
  view: VersionManagerView;
}

const DEFAULT_STATE: VersionManagerUiState = {
  selectedGroupId: null,
  selectedEntryId: null,
  compareEntryIdA: null,
  compareEntryIdB: null,
  view: "list",
};

let state: VersionManagerUiState = { ...DEFAULT_STATE };
let cachedSnapshot: VersionManagerUiState = { ...DEFAULT_STATE };
const listeners = new Set<() => void>();

const SERVER_SNAPSHOT: VersionManagerUiState = { ...DEFAULT_STATE };

function emit(): void {
  cachedSnapshot = { ...state };
  for (const listener of listeners) listener();
}

export function getVersionManagerSnapshot(): VersionManagerUiState {
  return cachedSnapshot;
}

export function getVersionManagerServerSnapshot(): VersionManagerUiState {
  return SERVER_SNAPSHOT;
}

export function subscribeVersionManager(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setVersionManagerGroup(groupId: string | null): void {
  state = {
    ...state,
    selectedGroupId: groupId,
    selectedEntryId: null,
    compareEntryIdA: null,
    compareEntryIdB: null,
    view: "list",
  };
  emit();
}

export function setVersionManagerEntry(entryId: string | null): void {
  state = { ...state, selectedEntryId: entryId };
  emit();
}

export function setVersionManagerView(view: VersionManagerView): void {
  state = { ...state, view };
  emit();
}

export function setVersionComparePair(a: string | null, b: string | null): void {
  state = {
    ...state,
    compareEntryIdA: a,
    compareEntryIdB: b,
    view: a && b ? "diff" : state.view,
  };
  emit();
}

export function resetVersionManagerUi(): void {
  state = { ...DEFAULT_STATE };
  emit();
}
