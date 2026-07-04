"use client";

import {
  DEFAULT_VISIBLE_INSTRUMENTS,
  useMusicStore,
} from "@/store/useMusicStore";

const SCORE_FILTER_INSTRUMENTS: {
  name: string;
  label?: string;
  icon: string;
}[] = [
  { name: "Violin", icon: "🎻" },
  { name: "Viola", icon: "🎻" },
  { name: "Cello", icon: "🎻" },
  { name: "Flute", icon: "🎵" },
  { name: "Oboe", icon: "🎵" },
  { name: "Trumpet", icon: "🎺" },
  { name: "Timpani", label: "Trống", icon: "🥁" },
];

const STRINGS_ONLY = ["Violin", "Viola", "Cello"];
const WOODWINDS_ONLY = ["Flute", "Oboe"];

function InstrumentChip({
  label,
  icon,
  active,
  onToggle,
}: {
  label: string;
  icon: string;
  active: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={active ? `Ẩn ${label} trên bản phổ` : `Hiện ${label} trên bản phổ`}
      onClick={onToggle}
      className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition-all ${
        active
          ? "border-[#7c3aed] bg-[#7c3aed] text-white shadow-sm"
          : "border-[#d4cfc4] bg-white text-[#777] hover:border-[#b8b0a4] hover:text-[#444]"
      }`}
    >
      <span className="mr-0.5">{icon}</span>
      {label}
    </button>
  );
}

function PresetButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded border border-[#c9c2b6] bg-[#ede8df] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#5a5348] transition-colors hover:bg-[#e2dbd0]"
    >
      {label}
    </button>
  );
}

export function ScoreViewFilter() {
  const visibleInstruments = useMusicStore((s) => s.visibleInstruments);
  const toggleInstrumentVisibility = useMusicStore(
    (s) => s.toggleInstrumentVisibility
  );
  const selectOnlyInstruments = useMusicStore((s) => s.selectOnlyInstruments);

  return (
    <div className="border-b border-[#e0dbd2] bg-[#f5f0e8] px-2 py-1.5">
      <div className="mb-1 flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-[#888]">
          Nhạc cụ
        </span>
        {SCORE_FILTER_INSTRUMENTS.map((inst) => {
          const label = inst.label ?? inst.name;
          return (
            <InstrumentChip
              key={inst.name}
              label={label}
              icon={inst.icon}
              active={visibleInstruments.includes(inst.name)}
              onToggle={() => toggleInstrumentVisibility(inst.name)}
            />
          );
        })}
      </div>
      <div className="flex items-center gap-1.5 overflow-x-auto">
        <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-[#888]">
          Preset
        </span>
        <PresetButton
          label="Full Symphony"
          onClick={() =>
            selectOnlyInstruments([...DEFAULT_VISIBLE_INSTRUMENTS])
          }
        />
        <PresetButton
          label="Strings Only"
          onClick={() => selectOnlyInstruments(STRINGS_ONLY)}
        />
        <PresetButton
          label="Woodwinds Only"
          onClick={() => selectOnlyInstruments(WOODWINDS_ONLY)}
        />
      </div>
    </div>
  );
}
