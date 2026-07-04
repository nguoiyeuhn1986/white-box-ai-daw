"use client";

import { useMusicStore } from "@/store/useMusicStore";
import type { TrackFamily } from "@/types/music";

const GRID_OPTIONS: { value: number; label: string }[] = [
  { value: 0.25, label: "1/4" },
  { value: 0.125, label: "1/8" },
  { value: 0.0625, label: "1/16" },
];

export function NotationZoomControls() {
  const notationZoom = useMusicStore((s) => s.notationZoom);
  const notationSnapGrid = useMusicStore((s) => s.notationSnapGrid);
  const setNotationZoom = useMusicStore((s) => s.setNotationZoom);
  const setNotationSnapGrid = useMusicStore((s) => s.setNotationSnapGrid);

  return (
    <div className="rounded-lg border border-[#d4cfc4] bg-white px-3 py-2">
      <div className="mb-2 flex items-center gap-2">
        <span className="w-10 shrink-0 text-[9px] font-bold uppercase text-[#888]">
          Zoom
        </span>
        <button
          type="button"
          title="Thu nhỏ"
          onClick={() => setNotationZoom(notationZoom - 0.1)}
          className="flex h-6 w-6 items-center justify-center rounded border border-[#ccc] text-[11px] hover:bg-[#f0ebe3]"
        >
          −
        </button>
        <input
          type="range"
          min={50}
          max={200}
          value={Math.round(notationZoom * 100)}
          onChange={(e) => setNotationZoom(Number(e.target.value) / 100)}
          className="min-w-0 flex-1"
        />
        <button
          type="button"
          title="Phóng to"
          onClick={() => setNotationZoom(notationZoom + 0.1)}
          className="flex h-6 w-6 items-center justify-center rounded border border-[#ccc] text-[11px] hover:bg-[#f0ebe3]"
        >
          +
        </button>
        <span className="w-10 shrink-0 text-right font-mono text-[10px] text-[#666]">
          {Math.round(notationZoom * 100)}%
        </span>
      </div>

      <div className="flex items-center gap-2">
        <span className="w-10 shrink-0 text-[9px] font-bold uppercase text-[#888]">
          Grid
        </span>
        <div className="flex gap-1">
          {GRID_OPTIONS.map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => setNotationSnapGrid(opt.value)}
              className={`rounded px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                notationSnapGrid === opt.value
                  ? "bg-[#333] text-white"
                  : "border border-[#ccc] bg-[#faf6ef] text-[#555] hover:bg-[#f0ebe3]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const FAMILIES: { id: TrackFamily; label: string }[] = [
  { id: "strings", label: "Dây" },
  { id: "woodwinds", label: "Gỗ" },
  { id: "brass", label: "Đồng" },
  { id: "percussion", label: "Gõ" },
];

export function ComposeBottomDock() {
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const setMixerLevel = useMusicStore((s) => s.setMixerLevel);

  return (
    <div className="shrink-0 border-t border-[#333] bg-[#141414]">
      <div className="flex items-center justify-between border-b border-[#2a2a2a] px-3 py-1">
        <span className="text-[9px] font-bold uppercase tracking-wider text-[#666]">
          Mixer
        </span>
      </div>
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
    </div>
  );
}
