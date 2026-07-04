import type { OrchestraSection, OrchestraSectionState } from "@/types/orchestraTrackManager";
import { defaultSectionStates } from "@/types/orchestraTrackManager";
import type { TrackManagerFilter } from "@/types/orchestraTrackManager";

let sectionStates = defaultSectionStates();
let pinnedTrackIds: string[] = ["violin1", "cello", "horn", "flute"];
let selectedTrackIds: string[] = [];
let lastSelectedTrackId: string | null = "violin1";
let trackSearch = "";
let trackFilter: TrackManagerFilter = "all";
let collapsedFolders: Record<string, boolean> = {};

const SERVER_SECTION = defaultSectionStates();

const listeners = new Set<() => void>();

export type TrackManagerSnapshot = {
  sectionStates: Record<OrchestraSection, OrchestraSectionState>;
  pinnedTrackIds: string[];
  selectedTrackIds: string[];
  lastSelectedTrackId: string | null;
  trackSearch: string;
  trackFilter: TrackManagerFilter;
  collapsedFolders: Record<string, boolean>;
};

function buildSnapshot(): TrackManagerSnapshot {
  return {
    sectionStates,
    pinnedTrackIds,
    selectedTrackIds,
    lastSelectedTrackId,
    trackSearch,
    trackFilter,
    collapsedFolders,
  };
}

let snapshot = buildSnapshot();

const SERVER_SNAPSHOT: TrackManagerSnapshot = {
  sectionStates: SERVER_SECTION,
  pinnedTrackIds: [],
  selectedTrackIds: [],
  lastSelectedTrackId: null,
  trackSearch: "",
  trackFilter: "all",
  collapsedFolders: {},
};

function emit() {
  snapshot = buildSnapshot();
  listeners.forEach((l) => l());
}

export function subscribeTrackManager(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getTrackManagerSnapshot(): TrackManagerSnapshot {
  return snapshot;
}

export function getTrackManagerServerSnapshot(): TrackManagerSnapshot {
  return SERVER_SNAPSHOT;
}

export function setTrackSearch(query: string): void {
  trackSearch = query;
  emit();
}

export function setTrackFilter(filter: TrackManagerFilter): void {
  trackFilter = filter;
  emit();
}

export function toggleTrackPin(trackId: string): void {
  pinnedTrackIds = pinnedTrackIds.includes(trackId)
    ? pinnedTrackIds.filter((id) => id !== trackId)
    : [trackId, ...pinnedTrackIds];
  emit();
}

export function patchSectionState(
  section: OrchestraSection,
  patch: Partial<OrchestraSectionState>
): void {
  sectionStates = {
    ...sectionStates,
    [section]: { ...sectionStates[section], ...patch },
  };
  emit();
}

export function toggleSectionCollapsed(section: OrchestraSection): void {
  patchSectionState(section, { collapsed: !sectionStates[section].collapsed });
}

export function toggleFolderCollapsed(folderId: string): void {
  collapsedFolders = {
    ...collapsedFolders,
    [folderId]: !collapsedFolders[folderId],
  };
  emit();
}

export function isFolderCollapsed(folderId: string): boolean {
  return collapsedFolders[folderId] ?? false;
}

export function selectTrack(
  trackId: string,
  options?: { additive?: boolean; range?: boolean; visibleTrackIds?: string[] }
): void {
  if (options?.range && lastSelectedTrackId && options.visibleTrackIds) {
    const ids = options.visibleTrackIds;
    const a = ids.indexOf(lastSelectedTrackId);
    const b = ids.indexOf(trackId);
    if (a >= 0 && b >= 0) {
      const [start, end] = a < b ? [a, b] : [b, a];
      selectedTrackIds = ids.slice(start, end + 1);
      lastSelectedTrackId = trackId;
      emit();
      return;
    }
  }

  if (options?.additive) {
    selectedTrackIds = selectedTrackIds.includes(trackId)
      ? selectedTrackIds.filter((id) => id !== trackId)
      : [...selectedTrackIds, trackId];
  } else {
    selectedTrackIds = [trackId];
  }
  lastSelectedTrackId = trackId;
  emit();
}

export function clearTrackSelection(): void {
  selectedTrackIds = [];
  emit();
}

export function resetTrackManagerForTests(): void {
  sectionStates = defaultSectionStates();
  pinnedTrackIds = ["violin1", "cello", "horn", "flute"];
  selectedTrackIds = [];
  lastSelectedTrackId = "violin1";
  trackSearch = "";
  trackFilter = "all";
  collapsedFolders = {};
  emit();
}
