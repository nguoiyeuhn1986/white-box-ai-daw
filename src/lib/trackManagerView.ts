import {
  ORCHESTRA_TRACK_CATALOG,
  getOrchestraTrackDef,
  leafTracks,
  tracksBySection,
} from "@/lib/orchestraTrackCatalog";
import type { TrackChannels } from "@/types/trackChannel";
import type { Tracks } from "@/types/music";
import type {
  OrchestraSection,
  OrchestraSectionState,
  OrchestraTrackDef,
  TrackManagerFilter,
  TrackManagerRow,
} from "@/types/orchestraTrackManager";

import { ORCHESTRA_SECTIONS } from "@/types/orchestraTrackManager";

export interface TrackManagerViewInput {
  tracks: Tracks;
  trackChannels: TrackChannels;
  sectionStates: Record<OrchestraSection, OrchestraSectionState>;
  pinnedTrackIds: string[];
  selectedTrackIds: string[];
  search: string;
  filter: TrackManagerFilter;
  collapsedFolders: Record<string, boolean>;
}

export function noteCountForTrack(tracks: Tracks, track: OrchestraTrackDef): number {
  return tracks[track.storageFamily].filter(
    (n) => n.instrument === track.id && n.velocity > 0
  ).length;
}

function matchesSearch(track: OrchestraTrackDef, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return (
    track.label.toLowerCase().includes(q) ||
    track.id.toLowerCase().includes(q) ||
    track.section.toLowerCase().includes(q)
  );
}

function matchesFilter(
  track: OrchestraTrackDef,
  filter: TrackManagerFilter,
  input: TrackManagerViewInput
): boolean {
  const channel = input.trackChannels[track.id];
  const notes = noteCountForTrack(input.tracks, track);
  switch (filter) {
    case "all":
      return true;
    case "active":
      return notes > 0;
    case "pinned":
      return input.pinnedTrackIds.includes(track.id);
    case "muted":
      return channel?.muted === true;
    case "record":
      return channel?.record === true;
    case "hidden":
      return channel?.hidden === true || channel?.visible === false;
    default:
      return true;
  }
}

function visibleTracksInSection(
  section: OrchestraSection,
  input: TrackManagerViewInput
): OrchestraTrackDef[] {
  const q = input.search.trim().toLowerCase();
  return tracksBySection(section).filter((track) => {
    if (track.isFolder) return true;
    if (!matchesSearch(track, q)) return false;
    return matchesFilter(track, input.filter, input);
  });
}

export function buildTrackManagerRows(input: TrackManagerViewInput): TrackManagerRow[] {
  const rows: TrackManagerRow[] = [];
  const pinnedSet = new Set(input.pinnedTrackIds);

  const pinnedTracks = input.pinnedTrackIds
    .map((id) => getOrchestraTrackDef(id))
    .filter((t): t is OrchestraTrackDef => !!t && !t.isFolder)
    .filter((t) => matchesSearch(t, input.search.trim().toLowerCase()));

    if (pinnedTracks.length > 0) {
    rows.push({ kind: "pinned-header", id: "pinned-header", depth: 0 });
    for (const track of pinnedTracks) {
      rows.push({ kind: "track", id: `pinned:${track.id}`, depth: 0, track });
    }
  }

  for (const section of ORCHESTRA_SECTIONS) {
    const state = input.sectionStates[section];
    const sectionTracks = visibleTracksInSection(section, input);
    const hasVisibleLeaf = sectionTracks.some((t) => !t.isFolder);

    if (input.filter !== "all" && !hasVisibleLeaf && input.search.trim()) {
      continue;
    }

    rows.push({ kind: "section", id: `section-${section}`, depth: 0, section });

    if (state.collapsed) continue;

    const folders = sectionTracks.filter((t) => t.isFolder);
    const leaves = sectionTracks.filter((t) => !t.isFolder);

    for (const folder of folders) {
      rows.push({ kind: "folder", id: folder.id, depth: 1, track: folder });
      if (input.collapsedFolders[folder.id]) continue;
      const children = leaves.filter((t) => t.parentId === folder.id);
      for (const child of children) {
        if (pinnedSet.has(child.id)) continue;
        rows.push({ kind: "track", id: child.id, depth: 2, track: child, section });
      }
    }

    const rootLeaves = leaves.filter((t) => !t.parentId);
    for (const track of rootLeaves) {
      if (pinnedSet.has(track.id)) continue;
      rows.push({ kind: "track", id: track.id, depth: 1, track, section });
    }
  }

  return rows;
}

export { rowHeight, computeVirtualWindow, computeRowOffsets, totalRowsHeight } from "@/lib/trackManagerVirtual";
export type { VirtualWindow } from "@/lib/trackManagerVirtual";

export function catalogLeafCount(): number {
  return leafTracks().length;
}
