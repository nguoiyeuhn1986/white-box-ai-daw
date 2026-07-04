"use client";

import { PIANO_ROLL_PITCHES } from "@/types/music";
import { useMusicStore } from "@/store/useMusicStore";

const BEAT_WIDTH = 40;
const ROW_HEIGHT = 20;
const TOTAL_BEATS = 16;

/** Phase 2 — Piano Roll shell (grid only, interaction in Phase 3). */
export function PianoRollShell() {
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const zoom = useMusicStore((s) => s.pianoRollZoom);
  const setPianoRollZoom = useMusicStore((s) => s.setPianoRollZoom);
  const noteCount = useMusicStore(
    (s) => s.tracks[s.activeTrack].length
  );

  const beatW = BEAT_WIDTH * zoom;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-[#333] px-3 py-1.5">
        <span className="text-[10px] uppercase tracking-widest text-[#666]">
          Piano Roll — {activeTrack}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPianoRollZoom(zoom - 0.25)}
            className="rounded bg-[#2a2a2a] px-2 py-0.5 text-xs text-[#888] hover:bg-[#333]"
          >
            −
          </button>
          <span className="font-mono text-[10px] text-[#666]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setPianoRollZoom(zoom + 0.25)}
            className="rounded bg-[#2a2a2a] px-2 py-0.5 text-xs text-[#888] hover:bg-[#333]"
          >
            +
          </button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <div className="w-10 shrink-0 overflow-hidden border-r border-[#333] bg-[#141414]">
          {PIANO_ROLL_PITCHES.map((p) => (
            <div
              key={p}
              style={{ height: ROW_HEIGHT }}
              className="flex items-center justify-end pr-1 font-mono text-[9px] text-[#555]"
            >
              {p}
            </div>
          ))}
        </div>

        <div
          className="relative flex-1 overflow-auto"
          style={{
            backgroundImage: `
              linear-gradient(to right, #2a2a2a 1px, transparent 1px),
              linear-gradient(to bottom, #2a2a2a 1px, transparent 1px)
            `,
            backgroundSize: `${beatW}px ${ROW_HEIGHT}px`,
          }}
        >
          <div
            style={{
              width: TOTAL_BEATS * beatW,
              height: PIANO_ROLL_PITCHES.length * ROW_HEIGHT,
            }}
          />
          {noteCount === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <p className="text-xs text-[#555]">
                Phase 3 — Click để thêm nốt, kéo thả để chỉnh sửa
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
