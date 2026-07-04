"use client";

import { useState } from "react";
import { ALL_ORCHESTRA_INSTRUMENTS, ORCHESTRA_BY_FAMILY } from "@/lib/orchestraInstruments";
import { useTrackChannel } from "@/hooks/useTrackChannel";
import { useMusicStore } from "@/store/useMusicStore";
import { TRACK_BUS_OPTIONS } from "@/types/trackChannel";
import type { TrackFamily } from "@/types/music";

const FAMILIES: { id: TrackFamily; label: string }[] = [
  { id: "strings", label: "Dây" },
  { id: "woodwinds", label: "Gỗ" },
  { id: "brass", label: "Đồng" },
  { id: "percussion", label: "Gõ" },
];

function MixerStrip({
  instrumentId,
  label,
  icon,
}: {
  instrumentId: string;
  label: string;
  icon?: string;
}) {
  const channel = useTrackChannel(instrumentId);
  const patchTrackChannel = useMusicStore((s) => s.patchTrackChannel);
  const patch = (p: Partial<typeof channel>) => patchTrackChannel(instrumentId, p);

  return (
    <div
      className="flex w-[108px] shrink-0 flex-col rounded-lg border border-[#2a2a2a] bg-[#161616] p-2"
      style={{ borderTopWidth: 3, borderTopColor: channel.color }}
    >
      <div className="mb-2 flex items-center gap-1">
        <span className="text-base leading-none" aria-hidden>
          {icon ?? "🎵"}
        </span>
        <span className="truncate text-[10px] font-semibold text-[#ddd]">{label}</span>
      </div>

      <div className="mb-2 flex gap-0.5">
        {(
          [
            ["S", "solo", channel.solo, false],
            ["M", "muted", channel.muted, false],
            ["R", "record", channel.record, true],
          ] as const
        ).map(([key, field, on, warn]) => (
          <button
            key={key}
            type="button"
            onClick={() => patch({ [field]: !on })}
            className={`flex-1 rounded py-0.5 text-[8px] font-bold ${
              on
                ? warn
                  ? "bg-[#5c3a20] text-[#ffb86b]"
                  : "bg-[#333] text-white"
                : "bg-[#222] text-[#666] hover:text-[#aaa]"
            }`}
          >
            {key}
          </button>
        ))}
      </div>

      {(
        [
          ["Volume", "volume", 0, 100],
          ["Pan", "pan", -100, 100],
          ["Reverb", "reverb", 0, 100],
          ["EQ", "eq", 0, 100],
          ["Comp", "compressor", 0, 100],
          ["Send", "send", 0, 100],
        ] as const
      ).map(([name, field, min, max]) => (
        <label key={field} className="mb-1.5 block">
          <span className="mb-0.5 block text-[8px] font-semibold uppercase text-[#666]">
            {name}
          </span>
          <input
            type="range"
            min={min}
            max={max}
            value={channel[field]}
            onChange={(e) => patch({ [field]: Number(e.target.value) })}
            className="w-full"
          />
        </label>
      ))}

      <label className="mt-1 block">
        <span className="mb-0.5 block text-[8px] font-semibold uppercase text-[#666]">
          Bus
        </span>
        <select
          value={channel.bus}
          onChange={(e) => patch({ bus: e.target.value })}
          className="w-full rounded border border-[#333] bg-[#0f0f0f] px-1 py-0.5 text-[9px] text-[#ccc]"
        >
          {TRACK_BUS_OPTIONS.map((bus) => (
            <option key={bus} value={bus}>
              {bus}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function CompactFamilyMixer() {
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const setMixerLevel = useMusicStore((s) => s.setMixerLevel);

  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 px-3 py-2 sm:grid-cols-4">
      {FAMILIES.map((f) => (
        <label key={f.id} className="flex items-center gap-2">
          <span className="w-8 shrink-0 text-[9px] text-[#888]">{f.label}</span>
          <input
            type="range"
            min={0}
            max={100}
            value={mixerLevels[f.id]}
            onChange={(e) => setMixerLevel(f.id, Number(e.target.value))}
            className="min-w-0 flex-1"
          />
          <span className="w-6 text-right font-mono text-[9px] text-[#666]">
            {mixerLevels[f.id]}
          </span>
        </label>
      ))}
    </div>
  );
}

export function ComposeMixerPanel() {
  const mixerModeOpen = useMusicStore((s) => s.mixerModeOpen);
  const toggleMixerMode = useMusicStore((s) => s.toggleMixerMode);
  const [familyFilter, setFamilyFilter] = useState<TrackFamily | "all">("all");

  const visibleInstruments =
    familyFilter === "all"
      ? ALL_ORCHESTRA_INSTRUMENTS
      : ORCHESTRA_BY_FAMILY[familyFilter];

  return (
    <div className="shrink-0 border-t border-[#333] bg-[#0f0f0f]">
      <div className="flex items-center justify-between border-b border-[#2a2a2a] px-3 py-1.5">
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-bold uppercase tracking-wider text-[#666]">
            Mixer
          </span>
          <button
            type="button"
            onClick={toggleMixerMode}
            className={`rounded px-2 py-0.5 text-[9px] font-semibold transition-colors ${
              mixerModeOpen
                ? "bg-[#333] text-[#eee]"
                : "bg-[#1a1a1a] text-[#888] hover:text-[#ccc]"
            }`}
          >
            {mixerModeOpen ? "◉ Mixer Mode" : "◎ Mixer Mode"}
          </button>
        </div>
        <kbd className="hidden rounded border border-[#333] bg-[#1a1a1a] px-1.5 font-mono text-[9px] text-[#666] sm:inline">
          M
        </kbd>
      </div>

      {mixerModeOpen ? (
        <div className="max-h-[min(42vh,320px)] overflow-auto px-3 py-3">
          <div className="mb-2 flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setFamilyFilter("all")}
              className={`rounded px-2 py-0.5 text-[9px] font-medium ${
                familyFilter === "all"
                  ? "bg-[#333] text-white"
                  : "text-[#666] hover:text-[#aaa]"
              }`}
            >
              Tất cả ({ALL_ORCHESTRA_INSTRUMENTS.length})
            </button>
            {FAMILIES.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFamilyFilter(f.id)}
                className={`rounded px-2 py-0.5 text-[9px] font-medium ${
                  familyFilter === f.id
                    ? "bg-[#333] text-white"
                    : "text-[#666] hover:text-[#aaa]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex min-w-min gap-2">
            {visibleInstruments.map((inst) => (
              <MixerStrip
                key={inst.id}
                instrumentId={inst.id}
                label={inst.label}
                icon={inst.icon}
              />
            ))}
          </div>
        </div>
      ) : (
        <CompactFamilyMixer />
      )}
    </div>
  );
}
