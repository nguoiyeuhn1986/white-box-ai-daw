"use client";

import { memo, type MouseEvent } from "react";
import { leafTracksInFolder } from "@/lib/orchestraTrackCatalog";
import { runAiCommand } from "@/lib/aiCommandCenter";
import { noteCountForTrack } from "@/lib/trackManagerView";
import { isDetailedTrackRow, rowHeight } from "@/lib/trackManagerVirtual";
import {
  ORCHESTRA_SECTION_LABELS,
  type OrchestraSection,
  type OrchestraTrackDef,
  type TrackManagerRow,
} from "@/types/orchestraTrackManager";
import type { OrchestraSectionState } from "@/types/orchestraTrackManager";
import type { TrackChannelState } from "@/types/trackChannel";
import { TRACK_BUS_OPTIONS } from "@/types/trackChannel";
import type { Tracks } from "@/types/music";

export function MixerBtn({
  active,
  label,
  title,
  onClick,
  tone = "neutral",
}: {
  active?: boolean;
  label: string;
  title: string;
  onClick: () => void;
  tone?: "neutral" | "solo" | "mute" | "rec" | "ai";
}) {
  const tones = {
    neutral: active ? "bg-[#444] text-white" : "text-[#666] hover:text-[#aaa]",
    solo: active ? "bg-[#c9a227] text-black" : "text-[#666] hover:text-[#aaa]",
    mute: active ? "bg-[#ff6b6b] text-white" : "text-[#666] hover:text-[#aaa]",
    rec: active ? "bg-[#ff4444] text-white" : "text-[#666] hover:text-[#aaa]",
    ai: "text-[#b794f6] hover:bg-[#2a2438]",
  };
  return (
    <button
      type="button"
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`h-5 min-w-[18px] shrink-0 rounded px-0.5 text-[8px] font-bold ${tones[tone]}`}
    >
      {label}
    </button>
  );
}

function MiniSlider({
  value,
  min,
  max,
  title,
  onChange,
  className = "w-10",
}: {
  value: number;
  min: number;
  max: number;
  title: string;
  onChange: (value: number) => void;
  className?: string;
}) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      title={title}
      onChange={(e) => onChange(Number(e.target.value))}
      onClick={(e) => e.stopPropagation()}
      className={`${className} shrink-0 accent-[#5b9cf5]`}
    />
  );
}

type PatchChannel = (id: string, patch: Partial<TrackChannelState>) => void;

interface GroupControlsProps {
  onMute: () => void;
  onSolo: () => void;
  onVolume: (volume: number) => void;
  onAi: () => void;
  muted: boolean;
  solo: boolean;
  volume: number;
}

function GroupControls({
  onMute,
  onSolo,
  onVolume,
  onAi,
  muted,
  solo,
  volume,
}: GroupControlsProps) {
  return (
    <>
      <MixerBtn label="S" title="Solo" tone="solo" active={solo} onClick={onSolo} />
      <MixerBtn label="M" title="Mute" tone="mute" active={muted} onClick={onMute} />
      <MiniSlider
        value={volume}
        min={0}
        max={100}
        title="Volume"
        onChange={onVolume}
        className="w-12"
      />
      <MixerBtn label="AI" title="AI Generate Section" tone="ai" onClick={onAi} />
    </>
  );
}

export const PinnedHeaderRow = memo(function PinnedHeaderRow({
  row,
}: {
  row: TrackManagerRow;
}) {
  return (
    <div
      className="flex items-center px-2 text-[8px] font-bold uppercase tracking-widest text-[#666]"
      style={{ height: rowHeight(row) }}
    >
      Pinned
    </div>
  );
});

export const SectionRow = memo(function SectionRow({
  row,
  state,
  onToggleCollapse,
  onMute,
  onSolo,
  onVolume,
  onAi,
}: {
  row: TrackManagerRow;
  state: OrchestraSectionState;
  onToggleCollapse: () => void;
  onMute: () => void;
  onSolo: () => void;
  onVolume: (volume: number) => void;
  onAi: () => void;
}) {
  const section = row.section!;
  return (
    <div
      className="flex items-center gap-0.5 border-b border-[#2a2a2a] bg-[#121212] px-1"
      style={{
        height: rowHeight(row),
        borderLeft: `3px solid ${state.color}`,
      }}
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        className="px-0.5 text-[9px] text-[#888]"
        title="Collapse section"
      >
        {state.collapsed ? "▸" : "▾"}
      </button>
      <span className="min-w-0 flex-1 truncate text-[10px] font-bold uppercase tracking-wide text-[#ccc]">
        {ORCHESTRA_SECTION_LABELS[section]}
      </span>
      <GroupControls
        muted={state.muted}
        solo={state.solo}
        volume={state.volume}
        onMute={onMute}
        onSolo={onSolo}
        onVolume={onVolume}
        onAi={onAi}
      />
    </div>
  );
});

export const FolderRow = memo(function FolderRow({
  row,
  collapsed,
  sectionState,
  onToggleCollapse,
  onMute,
  onSolo,
  onVolume,
  onAi,
}: {
  row: TrackManagerRow;
  collapsed: boolean;
  sectionState: OrchestraSectionState;
  onToggleCollapse: () => void;
  onMute: () => void;
  onSolo: () => void;
  onVolume: (volume: number) => void;
  onAi: () => void;
}) {
  const folder = row.track!;
  return (
    <div
      className="flex items-center gap-0.5 border-b border-[#1a1a1a] bg-[#0f0f0f] px-1"
      style={{
        height: rowHeight(row),
        paddingLeft: row.depth * 10 + 4,
        borderLeft: `2px solid ${sectionState.color}55`,
      }}
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        className="text-[9px] text-[#666]"
        title="Collapse folder"
      >
        {collapsed ? "▸" : "▾"}
      </button>
      <span className="min-w-0 flex-1 truncate text-[10px] font-semibold text-[#999]">
        {folder.label}
      </span>
      <GroupControls
        muted={false}
        solo={false}
        volume={sectionState.volume}
        onMute={onMute}
        onSolo={onSolo}
        onVolume={onVolume}
        onAi={onAi}
      />
    </div>
  );
});

interface TrackRowProps {
  row: TrackManagerRow;
  detailedTrackId: string | null;
  tracks: Tracks;
  channel: TrackChannelState | undefined;
  selected: boolean;
  active: boolean;
  pinned: boolean;
  onTrackClick: (e: MouseEvent, track: OrchestraTrackDef) => void;
  onTogglePin: () => void;
  onPatch: PatchChannel;
}

export const TrackRow = memo(function TrackRow({
  row,
  detailedTrackId,
  tracks,
  channel,
  selected,
  active,
  pinned,
  onTrackClick,
  onTogglePin,
  onPatch,
}: TrackRowProps) {
  const track = row.track!;
  const detailed = isDetailedTrackRow(row, detailedTrackId);
  const notes = noteCountForTrack(tracks, track);
  const height = rowHeight(row, detailedTrackId);

  const smrControls = (
    <>
      <MixerBtn
        label="S"
        title="Solo"
        tone="solo"
        active={channel?.solo}
        onClick={() => onPatch(track.id, { solo: !channel?.solo })}
      />
      <MixerBtn
        label="M"
        title="Mute"
        tone="mute"
        active={channel?.muted}
        onClick={() => onPatch(track.id, { muted: !channel?.muted })}
      />
      <MixerBtn
        label="R"
        title="Record"
        tone="rec"
        active={channel?.record}
        onClick={() => onPatch(track.id, { record: !channel?.record })}
      />
    </>
  );

  const volumePan = (
    <>
      <MiniSlider
        value={channel?.volume ?? 80}
        min={0}
        max={100}
        title="Volume"
        onChange={(volume) => onPatch(track.id, { volume })}
      />
      <MiniSlider
        value={channel?.pan ?? 0}
        min={-100}
        max={100}
        title="Pan"
        onChange={(pan) => onPatch(track.id, { pan })}
        className="w-8"
      />
    </>
  );

  if (detailed) {
    return (
      <div
        className={`flex flex-col justify-center gap-0.5 border-b border-[#161616] px-1 ${
          selected || active
            ? "bg-[#264f78] ring-1 ring-[#5b9cf5]/50"
            : "hover:bg-[#1c1c1c]"
        } ${channel?.frozen ? "opacity-50" : ""}`}
        style={{
          height,
          paddingLeft: row.depth * 10 + 4,
          borderLeft: channel?.color ? `2px solid ${channel.color}` : undefined,
        }}
      >
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={(e) => onTrackClick(e, track)}
            className="flex min-w-0 flex-1 items-center gap-1 text-left"
          >
            <span className="w-3 shrink-0 text-center text-[9px]">{track.icon}</span>
            <span className="truncate font-mono text-[10px] font-semibold text-[#eee]">
              {track.label}
            </span>
            {notes > 0 && (
              <span className="ml-1 font-mono text-[8px] text-[#666]">{notes}</span>
            )}
          </button>
          <MixerBtn
            label="P"
            title={pinned ? "Unpin" : "Pin track"}
            active={pinned}
            onClick={onTogglePin}
          />
          {smrControls}
          {volumePan}
        </div>
        <div
          className="flex flex-wrap items-center gap-1 pl-4"
          style={{ paddingLeft: row.depth * 10 + 16 }}
        >
          <span className="text-[8px] uppercase text-[#666]">Expr</span>
          <MiniSlider
            value={channel?.expression ?? 100}
            min={0}
            max={127}
            title="Expression"
            onChange={(expression) => onPatch(track.id, { expression })}
            className="w-14"
          />
          <span className="text-[8px] uppercase text-[#666]">Div</span>
          <select
            value={channel?.divisi ?? 1}
            title="Divisi"
            onChange={(e) => onPatch(track.id, { divisi: Number(e.target.value) })}
            onClick={(e) => e.stopPropagation()}
            className="h-5 rounded border border-[#333] bg-[#111] px-0.5 font-mono text-[8px] text-[#ccc]"
          >
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <span className="text-[8px] uppercase text-[#666]">Route</span>
          <select
            value={channel?.bus ?? "Master"}
            title="Routing"
            onChange={(e) => onPatch(track.id, { bus: e.target.value })}
            onClick={(e) => e.stopPropagation()}
            className="max-w-[88px] truncate rounded border border-[#333] bg-[#111] px-0.5 font-mono text-[8px] text-[#ccc]"
          >
            {TRACK_BUS_OPTIONS.map((bus) => (
              <option key={bus} value={bus}>
                {bus}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`group flex items-center gap-0.5 border-b border-[#161616] px-1 ${
        selected || active ? "bg-[#37373d]" : "hover:bg-[#1c1c1c]"
      } ${channel?.frozen ? "opacity-50" : ""}`}
      style={{
        height,
        paddingLeft: row.depth * 10 + 4,
        borderLeft: channel?.color ? `2px solid ${channel.color}` : undefined,
      }}
    >
      <button
        type="button"
        onClick={(e) => onTrackClick(e, track)}
        className="flex min-w-0 flex-1 items-center gap-1 text-left"
      >
        <span className="w-3 shrink-0 text-center text-[9px] text-[#888]">
          {track.icon}
        </span>
        <span className="truncate font-mono text-[10px] text-[#ddd]">{track.label}</span>
        {notes > 0 && (
          <span className="font-mono text-[8px] text-[#555]">{notes}</span>
        )}
      </button>
      <MixerBtn
        label="P"
        title={pinned ? "Unpin" : "Pin track"}
        active={pinned}
        onClick={onTogglePin}
      />
      {smrControls}
      {volumePan}
    </div>
  );
});

export function patchTracks(
  trackIds: string[],
  patch: Partial<TrackChannelState>,
  onPatch: PatchChannel
): void {
  for (const id of trackIds) {
    onPatch(id, patch);
  }
}

export function folderLeafIds(folderId: string): string[] {
  return leafTracksInFolder(folderId).map((t) => t.id);
}

export function sectionAiGenerate(_section: OrchestraSection): void {
  runAiCommand("generate-orchestration");
}
