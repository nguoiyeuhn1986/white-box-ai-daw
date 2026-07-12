"use client";

import { useMemo } from "react";
import type { OrchestraInstrument } from "@/lib/orchestraInstruments";
import { resolveProjectPartInstruments } from "@/lib/instrumentRegistry/projectPartInstruments";
import { useTrackChannel } from "@/hooks/useTrackChannel";
import { useMusicStore } from "@/store/useMusicStore";
import type { TrackChannelState } from "@/types/trackChannel";

export type TrackHeaderState = TrackChannelState;

function ToggleBtn({
  label,
  active,
  title,
  onClick,
  warn,
}: {
  label: string;
  active: boolean;
  title: string;
  onClick: () => void;
  warn?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`h-6 min-w-[22px] rounded px-1 text-[9px] font-bold transition-colors ${
        active
          ? warn
            ? "bg-[#5c3a20] text-[#ffb86b]"
            : "bg-[#333] text-[#eee]"
          : "bg-[#222] text-[#777] hover:text-[#bbb]"
      }`}
    >
      {label}
    </button>
  );
}

export function TrackHeaderCard({
  instrument,
  active,
  noteCount,
  onSelect,
}: {
  instrument: OrchestraInstrument;
  active: boolean;
  noteCount: number;
  onSelect: () => void;
}) {
  const channel = useTrackChannel(instrument.id);
  const patchTrackChannel = useMusicStore((s) => s.patchTrackChannel);

  const patch = (p: Partial<TrackChannelState>) =>
    patchTrackChannel(instrument.id, p);

  return (
    <div
      className={`flex w-[184px] shrink-0 flex-col rounded-lg border transition-colors ${
        active
          ? "border-[#555] bg-[#1a1a1a] shadow-sm"
          : "border-[#2a2a2a] bg-[#141414] hover:border-[#444]"
      }`}
      style={{ borderLeftWidth: 3, borderLeftColor: channel.color }}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex w-full items-start gap-2 p-2.5 pb-1 text-left"
      >
        <span className="text-lg leading-none" aria-hidden>
          {instrument.icon ?? "🎵"}
        </span>
        <div className="min-w-0 flex-1">
          <span className="block truncate text-[11px] font-bold leading-tight text-[#eee]">
            {instrument.label}
          </span>
          <span className="mt-0.5 block text-[9px] text-[#666]">{noteCount} nốt</span>
        </div>
        <input
          type="color"
          value={channel.color}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => patch({ color: e.target.value })}
          className="h-5 w-5 shrink-0 cursor-pointer rounded border border-[#444] bg-transparent p-0"
          title="Track color"
        />
      </button>

      <div className="flex items-center gap-1 px-2.5 pb-1">
        <ToggleBtn
          label="S"
          active={channel.solo}
          title={channel.solo ? "Tắt solo" : "Solo"}
          onClick={() => patch({ solo: !channel.solo })}
        />
        <ToggleBtn
          label="M"
          active={channel.muted}
          title={channel.muted ? "Bật tiếng" : "Mute"}
          onClick={() => patch({ muted: !channel.muted })}
        />
        <ToggleBtn
          label="R"
          active={channel.record}
          title={channel.record ? "Tắt record arm" : "Record arm"}
          onClick={() => patch({ record: !channel.record })}
          warn
        />
      </div>

      <div className="space-y-1.5 px-2.5 pb-2.5">
        <label className="flex items-center gap-1.5">
          <span className="w-8 shrink-0 text-[8px] font-semibold uppercase text-[#666]">
            Vol
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={channel.volume}
            onChange={(e) => patch({ volume: Number(e.target.value) })}
            className="min-w-0 flex-1"
          />
          <span className="w-6 text-right font-mono text-[8px] text-[#888]">
            {channel.volume}
          </span>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="w-8 shrink-0 text-[8px] font-semibold uppercase text-[#666]">
            Pan
          </span>
          <input
            type="range"
            min={-100}
            max={100}
            value={channel.pan}
            onChange={(e) => patch({ pan: Number(e.target.value) })}
            className="min-w-0 flex-1"
          />
          <span className="w-6 text-right font-mono text-[8px] text-[#888]">
            {channel.pan === 0 ? "C" : channel.pan < 0 ? "L" : "R"}
          </span>
        </label>
      </div>
    </div>
  );
}

export function useFamilyInstruments(): OrchestraInstrument[] {
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const orchestralDocument = useMusicStore((s) => s.orchestralDocument);
  return useMemo(
    () =>
      resolveProjectPartInstruments({
        activeTrack,
        activeInstrument,
        orchestralDocument,
        partMode: false,
      }),
    [activeTrack, activeInstrument, orchestralDocument]
  );
}
