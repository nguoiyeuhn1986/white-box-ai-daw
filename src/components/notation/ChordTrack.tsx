"use client";

import { useCallback, useEffect, useRef } from "react";
import { Formatter, Renderer, Stave, StaveNote, Voice } from "vexflow";
import {
  chordSymbolToPitches,
  resolveMeasureChord,
} from "@/lib/chordVoicing";
import {
  beatsToNotationDuration,
  deriveChordSymbol,
  durationToVex,
  measureXContent,
  noteToVexKey,
  notesInMeasure,
  SCORE_PADDING_LEFT,
  STAVE_MARGIN_PX,
  STAVE_WIDTH,
} from "@/lib/notationUtils";
import type { Note } from "@/types/music";

export const CHORD_CANVAS_HEIGHT = 118;
export const CHORD_SECTION_MIN_HEIGHT = 188;
export const CHORD_STAVE_Y = 44;
const PADDING_LEFT = SCORE_PADDING_LEFT;

interface ChordTrackProps {
  measureCount: number;
  measureWidths?: number[];
  measureBeats: number;
  timeSignature: string;
  totalWidth: number;
  measureChords: Record<number, string>;
  notes: Note[];
  activeMeasure: number | null;
  showMeasureNumbers: boolean;
  onMeasureClick: (measure: number) => void;
  onMeasureDoubleClick: (measure: number) => void;
  compact?: boolean;
}

export function ChordTrack({
  measureCount,
  measureWidths,
  measureBeats,
  timeSignature,
  totalWidth,
  measureChords,
  notes,
  activeMeasure,
  showMeasureNumbers,
  onMeasureClick,
  onMeasureDoubleClick,
  compact = false,
}: ChordTrackProps) {
  const canvasRef = useRef<HTMLDivElement>(null);

  const renderChordStaff = useCallback(() => {
    if (!canvasRef.current) return;
    canvasRef.current.innerHTML = "";

    const renderer = new Renderer(canvasRef.current, Renderer.Backends.SVG);
    renderer.resize(Math.max(totalWidth, 320), CHORD_CANVAS_HEIGHT);
    const ctx = renderer.getContext();
    ctx.setFillStyle("#1a1a1a");
    ctx.setStrokeStyle("#1a1a1a");

    const chordDuration = beatsToNotationDuration(measureBeats, measureBeats);
    const vexDuration = durationToVex(chordDuration, false);

    for (let m = 0; m < measureCount; m++) {
      const x = measureWidths
        ? measureXContent(m, measureWidths, PADDING_LEFT)
        : PADDING_LEFT + m * STAVE_WIDTH;
      const staveWidth = measureWidths?.[m] ?? STAVE_WIDTH;
      const derived = deriveChordSymbol(notesInMeasure(notes, m, measureBeats));
      const chordLabel = resolveMeasureChord(m, measureChords, derived);
      const pitches = chordSymbolToPitches(chordLabel);

      const stave = new Stave(x, CHORD_STAVE_Y, staveWidth);
      if (m === 0) {
        stave.addClef("treble").addTimeSignature(timeSignature);
      }
      stave.setContext(ctx).draw();

      if (pitches.length === 0) continue;

      try {
        const chordNote = new StaveNote({
          keys: pitches.map((p) => noteToVexKey(p)),
          duration: vexDuration,
          clef: "treble",
        });

        const voice = new Voice(timeSignature);
        voice.setStrict(true);
        voice.addTickables([chordNote]);
        new Formatter()
          .joinVoices([voice])
          .format([voice], staveWidth - STAVE_MARGIN_PX);
        voice.draw(ctx, stave);
      } catch {
        /* bỏ qua ô lỗi */
      }
    }
  }, [
    measureCount,
    measureWidths,
    measureBeats,
    timeSignature,
    totalWidth,
    measureChords,
    notes,
  ]);

  useEffect(() => {
    renderChordStaff();
  }, [renderChordStaff]);

  return (
    <div className={compact ? "" : "border-b border-[#e8e4dc] bg-[#faf6ef] px-2 py-2"}>
      {!compact && (
        <div className="mb-1 text-[9px] font-bold uppercase tracking-wider text-[#999]">
          Chord Track
        </div>
      )}

      <div className="overflow-x-auto">
        <div
          className="relative"
          style={{
            width: totalWidth,
            minHeight: compact ? CHORD_CANVAS_HEIGHT : CHORD_SECTION_MIN_HEIGHT,
          }}
        >
          {!compact && (
          <div className="relative mb-2" style={{ width: totalWidth, minHeight: 56 }}>
            {Array.from({ length: measureCount }).map((_, m) => {
              const chord =
                measureChords[m] ??
                (deriveChordSymbol(notesInMeasure(notes, m, measureBeats)) || "");
              const x = measureWidths
                ? measureXContent(m, measureWidths, PADDING_LEFT)
                : PADDING_LEFT + m * STAVE_WIDTH;
              const chipWidth = measureWidths?.[m] ?? STAVE_WIDTH;

              return (
                <div
                  key={m}
                  className="absolute top-0"
                  style={{ left: x, width: chipWidth }}
                >
                  <button
                    type="button"
                    onClick={() => onMeasureClick(m)}
                    onDoubleClick={() => onMeasureDoubleClick(m)}
                    className={`mx-auto block rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      activeMeasure === m
                        ? "border-[#555] bg-[#eee] text-[#222]"
                        : "border-[#d4cfc4] bg-white text-[#444] hover:bg-[#f0ebe3]"
                    }`}
                  >
                    {chord ? `[${chord}]` : "·"}
                  </button>
                  {showMeasureNumbers && (
                    <div className="mt-1 text-center text-[11px] font-semibold text-[#555]">
                      {m + 1}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}

          <div
            ref={canvasRef}
            style={{ minWidth: totalWidth, minHeight: CHORD_CANVAS_HEIGHT }}
          />
        </div>
      </div>
    </div>
  );
}
