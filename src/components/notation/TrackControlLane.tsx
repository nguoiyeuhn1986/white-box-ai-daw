"use client";

import type { OrchestraInstrument } from "@/lib/orchestraInstruments";
import { useTrackChannel } from "@/hooks/useTrackChannel";
import { useMusicStore } from "@/store/useMusicStore";
import type { TrackChannelState } from "@/types/trackChannel";

function LaneToggle({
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
      className={`h-4 min-w-[16px] rounded px-0.5 text-[8px] font-bold leading-none transition-colors ${
        active
          ? warn
            ? "bg-[#5c3a20] text-[#ffb86b]"
            : "bg-[#444] text-[#eee]"
          : "bg-[#2a2a2a] text-[#666] hover:text-[#aaa]"
      }`}
    >
      {label}
    </button>
  );
}

function CompactLevelMeter({ level }: { level: number }) {
  const pct = Math.max(0, Math.min(100, level)) / 100;
  const filled = Math.round(pct * 4);
  return (
    <div
      className="flex h-3 w-1 flex-col-reverse gap-px rounded-sm bg-[#1a1a1a] p-px"
      title={`Level ${level}`}
      aria-hidden
    >
      {Array.from({ length: 4 }, (_, i) => (
        <div
          key={i}
          className={`flex-1 rounded-[1px] ${
            i < filled ? "bg-[#6b9e6b]" : "bg-[#333]"
          }`}
        />
      ))}
    </div>
  );
}

export function TrackControlLane({
  instrument,
  active,
  onSelect,
}: {
  instrument: OrchestraInstrument;
  active: boolean;
  onSelect: () => void;
}) {
  const channel = useTrackChannel(instrument.id);
  const patchTrackChannel = useMusicStore((s) => s.patchTrackChannel);

  const patch = (p: Partial<TrackChannelState>) =>
    patchTrackChannel(instrument.id, p);

  return (
    <div
      className={`flex w-[92px] shrink-0 flex-col gap-1 rounded border px-1.5 py-1 transition-colors ${
        active
          ? "border-[#555] bg-[#1a1a1a]"
          : "border-[#2a2a2a] bg-[#141414] hover:border-[#444]"
      }`}
      style={{ borderLeftWidth: 2, borderLeftColor: channel.color }}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 items-center gap-1 text-left"
        title={instrument.label}
      >
        <span className="shrink-0 text-sm leading-none" aria-hidden>
          {instrument.icon ?? "🎵"}
        </span>
        <span className="min-w-0 flex-1 truncate text-[9px] font-semibold leading-tight text-[#ddd]">
          {instrument.label}
        </span>
      </button>

      <div className="flex items-center gap-1">
        <div className="flex gap-0.5">
          <LaneToggle
            label="S"
            active={channel.solo}
            title={channel.solo ? "Unsolo" : "Solo"}
            onClick={() => patch({ solo: !channel.solo })}
          />
          <LaneToggle
            label="M"
            active={channel.muted}
            title={channel.muted ? "Unmute" : "Mute"}
            onClick={() => patch({ muted: !channel.muted })}
          />
          <LaneToggle
            label="R"
            active={channel.record}
            title={channel.record ? "Disarm record" : "Record arm"}
            onClick={() => patch({ record: !channel.record })}
            warn
          />
        </div>
        <CompactLevelMeter level={channel.volume} />
      </div>
    </div>
  );
}
