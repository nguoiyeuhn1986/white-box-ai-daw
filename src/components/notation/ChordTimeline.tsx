"use client";

import { useMemo, useState } from "react";
import { deriveChordSymbol, notesInMeasure } from "@/lib/notationUtils";
import { resolveMeasureChord } from "@/lib/chordVoicing";
import {
  buildChordTimelineCardMeta,
  CHORD_DISPLAY_MODE_LABELS,
  type ChordDisplayMode,
} from "@/lib/chordTimelineDisplay";
import { ACCENT } from "@/lib/designTokens";
import type { Note } from "@/types/music";
import { ChordTrack, CHORD_SECTION_MIN_HEIGHT } from "./ChordTrack";

interface ChordTimelineProps {
  measureCount: number;
  measureWidths?: number[];
  measureBeats: number;
  timeSignature: string;
  totalWidth: number;
  measureChords: Record<number, string>;
  notes: Note[];
  homeKey: string;
  activeMeasure: number | null;
  showMeasureNumbers: boolean;
  onMeasureClick: (measure: number) => void;
  onMeasureDoubleClick: (measure: number) => void;
  onAddChord: (measure: number) => void;
}

export function ChordTimeline({
  measureCount,
  measureWidths,
  measureBeats,
  timeSignature,
  totalWidth,
  measureChords,
  notes,
  homeKey,
  activeMeasure,
  showMeasureNumbers,
  onMeasureClick,
  onMeasureDoubleClick,
  onAddChord,
}: ChordTimelineProps) {
  const [mode, setMode] = useState<ChordDisplayMode>("roman");
  const [showStaff, setShowStaff] = useState(false);
  const [showDetail, setShowDetail] = useState(true);

  const cards = useMemo(() => {
    return Array.from({ length: measureCount }, (_, m) => {
      const derived = deriveChordSymbol(notesInMeasure(notes, m, measureBeats));
      const chord = resolveMeasureChord(m, measureChords, derived) || "";
      const prevDerived =
        m > 0
          ? deriveChordSymbol(notesInMeasure(notes, m - 1, measureBeats))
          : null;
      const prevChord =
        m > 0
          ? resolveMeasureChord(m - 1, measureChords, prevDerived ?? "") || null
          : null;

      return buildChordTimelineCardMeta(m, chord, prevChord, homeKey, mode);
    });
  }, [measureCount, measureChords, notes, measureBeats, homeKey, mode]);

  const nextEmptyMeasure = useMemo(() => {
    for (let m = 0; m < measureCount; m++) {
      const derived = deriveChordSymbol(notesInMeasure(notes, m, measureBeats));
      const chord = resolveMeasureChord(m, measureChords, derived);
      if (!chord) return m;
    }
    return measureCount;
  }, [measureCount, measureChords, notes, measureBeats]);

  return (
    <section className="shrink-0 border-b border-[#d4cfc4] bg-[#f5f0e8] px-4 py-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#555]">
            ♫ Chord Timeline
          </span>
          <button
            type="button"
            onClick={() => setShowStaff((s) => !s)}
            className="text-[9px] text-[#888] hover:text-[#555]"
          >
            {showStaff ? "Ẩn khuông" : "Khuông hợp âm"}
          </button>
          <button
            type="button"
            onClick={() => setShowDetail((s) => !s)}
            className="text-[9px] text-[#888] hover:text-[#555]"
          >
            {showDetail ? "Ẩn chi tiết" : "Hiện chi tiết"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(CHORD_DISPLAY_MODE_LABELS) as ChordDisplayMode[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`rounded-full border px-3 py-1 text-[10px] font-medium transition-colors ${
                mode === id
                  ? "border-[#333] bg-[#333] text-white"
                  : "border-[#ccc] bg-white text-[#666] hover:border-[#aaa]"
              }`}
            >
              {CHORD_DISPLAY_MODE_LABELS[id]}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="flex min-w-min items-stretch gap-3">
          {cards.map((card) => (
            <button
              key={card.measure}
              type="button"
              title={card.tooltip}
              onClick={() => onMeasureClick(card.measure)}
              onDoubleClick={() => onMeasureDoubleClick(card.measure)}
              className={`group relative flex min-h-[104px] min-w-[92px] shrink-0 flex-col items-center justify-center rounded-xl border-2 px-2 py-2.5 transition-colors ${
                activeMeasure === card.measure
                  ? "border-[#555] bg-white shadow-md"
                  : "border-[#d4cfc4] bg-[#faf6ef] hover:border-[#bbb] hover:bg-white"
              }`}
              style={
                activeMeasure === card.measure
                  ? {
                      borderColor: ACCENT.control,
                      boxShadow: `0 0 0 1px ${ACCENT.control}33`,
                    }
                  : undefined
              }
            >
              <span className="text-xl font-bold leading-none text-[#222]">
                {card.chord || "—"}
              </span>
              <span className="mt-1.5 text-[13px] font-semibold text-[#666]">
                {card.subLabel}
              </span>

              {(showDetail || showMeasureNumbers) && (
                <div className="mt-2 flex w-full flex-col items-center gap-1">
                  <span className="text-[9px] font-bold uppercase tracking-wide text-[#999]">
                    {card.measureLabel}
                  </span>
                  {showDetail && (
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      <span className="rounded bg-[#ece8e0] px-1.5 py-0.5 text-[9px] font-semibold text-[#555]">
                        {card.functionCode}
                      </span>
                      {card.cadence && (
                        <span
                          className="rounded px-1.5 py-0.5 text-[9px] font-bold text-white"
                          style={{ backgroundColor: ACCENT.success }}
                        >
                          {card.cadence}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="pointer-events-none absolute -bottom-1 left-1/2 z-20 hidden w-max max-w-[140px] -translate-x-1/2 translate-y-full rounded border border-[#ccc] bg-[#1a1a1a] px-2 py-1.5 text-left shadow-lg group-hover:block">
                <p className="text-[9px] font-semibold text-[#eee]">{card.tooltip}</p>
                {card.cadence && (
                  <p className="mt-0.5 text-[8px] text-[#aaa]">
                    Cadence: {card.cadence}
                  </p>
                )}
              </div>
            </button>
          ))}

          <button
            type="button"
            onClick={() => onAddChord(nextEmptyMeasure)}
            className="flex min-h-[104px] min-w-[92px] shrink-0 flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#ccc] bg-[#ece8e0] text-[#888] transition-colors hover:border-[#aaa] hover:bg-[#e5e0d8] hover:text-[#555]"
            title="Thêm hợp âm"
          >
            <span className="text-2xl leading-none">+</span>
            <span className="mt-1 text-[10px] font-medium">Thêm</span>
          </button>
        </div>
      </div>

      {showStaff && (
        <div className="mt-4 border-t border-[#e0dbd2] pt-3">
          <ChordTrack
            measureCount={measureCount}
            measureWidths={measureWidths}
            measureBeats={measureBeats}
            timeSignature={timeSignature}
            totalWidth={totalWidth}
            measureChords={measureChords}
            notes={notes}
            activeMeasure={activeMeasure}
            showMeasureNumbers={showMeasureNumbers}
            onMeasureClick={onMeasureClick}
            onMeasureDoubleClick={onMeasureDoubleClick}
            compact
          />
        </div>
      )}
    </section>
  );
}

export { CHORD_SECTION_MIN_HEIGHT };
