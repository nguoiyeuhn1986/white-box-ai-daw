"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { tracksBySection } from "@/lib/orchestraTrackCatalog";
import { buildTrackManagerRows } from "@/lib/trackManagerView";
import { computeVirtualWindow } from "@/lib/trackManagerVirtual";
import {
  patchSectionState,
  selectTrack,
  setTrackFilter,
  setTrackSearch,
  toggleFolderCollapsed,
  toggleSectionCollapsed,
  toggleTrackPin,
} from "@/lib/trackManagerStore";
import { useTrackManager } from "@/hooks/useTrackManager";
import { ACCENT } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";
import {
  TRACK_MANAGER_FILTER_LABELS,
  TRACK_MANAGER_FILTERS,
  type OrchestraSection,
  type OrchestraTrackDef,
  type TrackManagerRow,
} from "@/types/orchestraTrackManager";
import type { TrackChannelState } from "@/types/trackChannel";
import {
  FolderRow,
  PinnedHeaderRow,
  SectionRow,
  TrackRow,
  folderLeafIds,
  patchTracks,
  sectionAiGenerate,
} from "@/components/workstation/trackManager/TrackManagerRowViews";

export function OrchestralTrackManager() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(400);

  const tracks = useMusicStore((s) => s.tracks);
  const trackChannels = useMusicStore((s) => s.trackChannels);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const patchTrackChannel = useMusicStore((s) => s.patchTrackChannel);
  const setActiveInstrument = useMusicStore((s) => s.setActiveInstrument);
  const setActiveTrack = useMusicStore((s) => s.setActiveTrack);

  const {
    sectionStates,
    pinnedTrackIds,
    selectedTrackIds,
    trackSearch,
    trackFilter,
    collapsedFolders,
  } = useTrackManager();

  const detailedTrackId =
    selectedTrackIds.length === 1 ? selectedTrackIds[0]! : null;

  const viewInput = useMemo(
    () => ({
      tracks,
      trackChannels,
      sectionStates,
      pinnedTrackIds,
      selectedTrackIds,
      search: trackSearch,
      filter: trackFilter,
      collapsedFolders,
    }),
    [
      tracks,
      trackChannels,
      sectionStates,
      pinnedTrackIds,
      selectedTrackIds,
      trackSearch,
      trackFilter,
      collapsedFolders,
    ]
  );

  const rows = useMemo(() => buildTrackManagerRows(viewInput), [viewInput]);

  const leafRowIds = useMemo(
    () => rows.filter((r) => r.kind === "track").map((r) => r.track!.id),
    [rows]
  );

  const virtual = useMemo(
    () =>
      computeVirtualWindow(rows, scrollTop, viewportHeight, detailedTrackId, 10),
    [rows, scrollTop, viewportHeight, detailedTrackId]
  );

  const visibleRows = rows.slice(virtual.startIndex, virtual.endIndex + 1);

  const measureViewport = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setScrollTop(el.scrollTop);
    setViewportHeight(el.clientHeight);
  }, []);

  useEffect(() => {
    measureViewport();
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measureViewport);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureViewport]);

  const patchSectionTracks = useCallback(
    (section: OrchestraSection, patch: Partial<TrackChannelState>) => {
      const ids = tracksBySection(section)
        .filter((t) => !t.isFolder)
        .map((t) => t.id);
      patchTracks(ids, patch, patchTrackChannel);
    },
    [patchTrackChannel]
  );

  const patchFolderTracks = useCallback(
    (folderId: string, patch: Partial<TrackChannelState>) => {
      patchTracks(folderLeafIds(folderId), patch, patchTrackChannel);
    },
    [patchTrackChannel]
  );

  const activateTrack = useCallback(
    (track: OrchestraTrackDef) => {
      setActiveTrack(track.storageFamily);
      setActiveInstrument(track.id);
    },
    [setActiveInstrument, setActiveTrack]
  );

  const onTrackClick = useCallback(
    (e: MouseEvent, track: OrchestraTrackDef) => {
      if (e.shiftKey) {
        selectTrack(track.id, { range: true, visibleTrackIds: leafRowIds });
      } else if (e.ctrlKey || e.metaKey) {
        selectTrack(track.id, { additive: true });
      } else {
        selectTrack(track.id);
      }
      activateTrack(track);
    },
    [activateTrack, leafRowIds]
  );

  const renderRow = useCallback(
    (row: TrackManagerRow) => {
      if (row.kind === "pinned-header") {
        return <PinnedHeaderRow key={row.id} row={row} />;
      }

      if (row.kind === "section" && row.section) {
        const section = row.section;
        const state = sectionStates[section];
        return (
          <SectionRow
            key={row.id}
            row={row}
            state={state}
            onToggleCollapse={() => toggleSectionCollapsed(section)}
            onMute={() => {
              const muted = !state.muted;
              patchSectionState(section, { muted });
              patchSectionTracks(section, { muted });
            }}
            onSolo={() => {
              const solo = !state.solo;
              patchSectionState(section, { solo });
              patchSectionTracks(section, { solo });
            }}
            onVolume={(volume) => {
              patchSectionState(section, { volume });
              patchSectionTracks(section, { volume });
            }}
            onAi={() => sectionAiGenerate(section)}
          />
        );
      }

      if (row.kind === "folder" && row.track) {
        const folder = row.track;
        const section = folder.section;
        const state = sectionStates[section];
        const collapsed = collapsedFolders[folder.id] ?? false;
        const childIds = folderLeafIds(folder.id);
        const childChannels = childIds.map((id) => trackChannels[id]).filter(Boolean);
        const allMuted = childChannels.length > 0 && childChannels.every((c) => c?.muted);
        const anySolo = childChannels.some((c) => c?.solo);
        const avgVolume =
          childChannels.length > 0
            ? Math.round(
                childChannels.reduce((s, c) => s + (c?.volume ?? 80), 0) /
                  childChannels.length
              )
            : state.volume;

        return (
          <FolderRow
            key={row.id}
            row={row}
            collapsed={collapsed}
            sectionState={{ ...state, volume: avgVolume }}
            onToggleCollapse={() => toggleFolderCollapsed(folder.id)}
            onMute={() => patchFolderTracks(folder.id, { muted: !allMuted })}
            onSolo={() => patchFolderTracks(folder.id, { solo: !anySolo })}
            onVolume={(volume) => patchFolderTracks(folder.id, { volume })}
            onAi={() => sectionAiGenerate(section)}
          />
        );
      }

      if (row.kind === "track" && row.track && !row.track.isFolder) {
        const track = row.track;
        return (
          <TrackRow
            key={row.id}
            row={row}
            detailedTrackId={detailedTrackId}
            tracks={tracks}
            channel={trackChannels[track.id]}
            selected={selectedTrackIds.includes(track.id)}
            active={activeInstrument === track.id}
            pinned={pinnedTrackIds.includes(track.id)}
            onTrackClick={onTrackClick}
            onTogglePin={() => toggleTrackPin(track.id)}
            onPatch={patchTrackChannel}
          />
        );
      }

      return null;
    },
    [
      activeInstrument,
      collapsedFolders,
      detailedTrackId,
      onTrackClick,
      patchFolderTracks,
      patchSectionTracks,
      patchTrackChannel,
      pinnedTrackIds,
      sectionStates,
      selectedTrackIds,
      trackChannels,
      tracks,
    ]
  );

  return (
    <div className="flex h-full flex-col bg-[#0a0a0a]">
      <div className="shrink-0 space-y-1.5 border-b border-[#222] p-2">
        <input
          type="search"
          value={trackSearch}
          onChange={(e) => setTrackSearch(e.target.value)}
          placeholder="Search tracks…"
          className="w-full rounded border border-[#333] bg-[#111] px-2 py-1 font-mono text-[10px] text-[#ddd] outline-none focus:border-[#5b9cf5]"
        />
        <div className="flex flex-wrap gap-1">
          {TRACK_MANAGER_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              onClick={() => setTrackFilter(filter)}
              className={`rounded px-1.5 py-0.5 text-[8px] font-semibold uppercase ${
                trackFilter === filter ? "text-white" : "text-[#666] hover:text-[#aaa]"
              }`}
              style={
                trackFilter === filter
                  ? { backgroundColor: `${ACCENT.control}33`, color: ACCENT.control }
                  : undefined
              }
            >
              {TRACK_MANAGER_FILTER_LABELS[filter]}
            </button>
          ))}
        </div>
        <p className="font-mono text-[9px] text-[#555]">
          {leafRowIds.length} visible · {selectedTrackIds.length} selected · compact
          {detailedTrackId ? ` · detailed: ${detailedTrackId}` : ""}
        </p>
      </div>

      <div
        ref={scrollRef}
        onScroll={measureViewport}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div style={{ height: virtual.totalHeight, position: "relative" }}>
          <div style={{ transform: `translateY(${virtual.offsetY}px)` }}>
            {visibleRows.map(renderRow)}
          </div>
        </div>
      </div>
    </div>
  );
}
