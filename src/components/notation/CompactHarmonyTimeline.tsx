"use client";

import { useMemo, useState } from "react";
import { deriveChordSymbol, notesInMeasure } from "@/lib/notationUtils";
import { resolveMeasureChord } from "@/lib/chordVoicing";
import {
  buildHarmonyTimelineModel,
  displayLabelForCell,
} from "@/lib/harmonyTimelineView";
import { ACCENT } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";
import type { Note } from "@/types/music";
import {
  HARMONY_DISPLAY_MODE_LABELS,
  HARMONY_DISPLAY_MODES,
  type HarmonyDisplayMode,
} from "@/types/harmonyTimeline";

const DEFAULT_CELL_W = 52;
const GAP = 2;

interface CompactHarmonyTimelineProps {
  measureCount: number;
  measureWidths?: number[];
  measureBeats: number;
  measureChords: Record<number, string>;
  notes: Note[];
  homeKey: string;
  activeMeasure: number | null;
  onMeasureClick: (measure: number) => void;
  onMeasureDoubleClick?: (measure: number) => void;
  compact?: boolean;
}

function buildTooltip(
  measure: number,
  chord: string,
  roman: string,
  functional: string,
  cadence: string | null,
  warnings: string[]
): string {
  const parts = [`m${measure + 1}`, chord || "—", roman !== "—" ? `Roman: ${roman}` : null];
  if (functional !== "—") parts.push(`Function: ${functional}`);
  if (cadence) parts.push(`Cadence: ${cadence}`);
  if (warnings.length > 0) parts.push(`Warnings: ${warnings.join("; ")}`);
  return parts.filter(Boolean).join(" · ");
}

export function CompactHarmonyTimeline({
  measureCount,
  measureWidths,
  measureBeats,
  measureChords,
  notes,
  homeKey,
  activeMeasure,
  onMeasureClick,
  onMeasureDoubleClick,
  compact = false,
}: CompactHarmonyTimelineProps) {
  const [displayMode, setDisplayMode] = useState<HarmonyDisplayMode>("roman");
  const [expanded, setExpanded] = useState(true);

  const tracks = useMusicStore((s) => s.tracks);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);

  const model = useMemo(
    () =>
      buildHarmonyTimelineModel({
        tracks,
        measureChords,
        timeSignature,
        homeKey,
        harmonySystemId,
        activeMeasure,
      }),
    [tracks, measureChords, timeSignature, homeKey, harmonySystemId, activeMeasure]
  );

  const cells = useMemo(() => {
    return Array.from({ length: measureCount }, (_, m) => {
      const derived = deriveChordSymbol(notesInMeasure(notes, m, measureBeats));
      const chord = resolveMeasureChord(m, measureChords, derived) || "";
      const harmonyCell = model.cells[m];
      return {
        measure: m,
        chord,
        roman: harmonyCell?.roman ?? "—",
        functional: harmonyCell?.functional ?? "—",
        jazz: harmonyCell?.jazz ?? chord,
        cadence: harmonyCell?.cadence ?? null,
        warnings: harmonyCell?.warnings ?? [],
        display: harmonyCell
          ? displayLabelForCell(harmonyCell, displayMode)
          : "—",
      };
    });
  }, [measureCount, notes, measureBeats, measureChords, model.cells, displayMode]);

  const cellWidth = (m: number) => measureWidths?.[m] ?? DEFAULT_CELL_W;

  return (
    <section
      className={`shrink-0 border-b border-[#d4cfc4] bg-[#f5f0e8] ${compact ? "px-2 py-1" : "px-3 py-2"}`}
      aria-label="Compact harmony timeline"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-bold uppercase tracking-wider text-[#555]">
            Harmony
          </span>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="text-[9px] text-[#888] hover:text-[#555]"
          >
            {expanded ? "Collapse" : "Expand"}
          </button>
        </div>
        <div className="flex flex-wrap gap-1">
          {HARMONY_DISPLAY_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setDisplayMode(mode)}
              className={`rounded px-2 py-0.5 text-[8px] font-medium transition-colors ${
                displayMode === mode
                  ? "bg-[#333] text-white"
                  : "border border-[#ccc] bg-white text-[#666] hover:border-[#aaa]"
              }`}
            >
              {HARMONY_DISPLAY_MODE_LABELS[mode].replace(" Numerals", "").replace(" Symbols", "")}
            </button>
          ))}
        </div>
      </div>

      {expanded && (
        <div className="overflow-x-auto pb-0.5">
          <div className="min-w-min font-mono text-[10px]">
            {/* Measure row */}
            <div className="flex">
              {cells.map((cell) => (
                <button
                  key={`m-${cell.measure}`}
                  type="button"
                  onClick={() => onMeasureClick(cell.measure)}
                  onDoubleClick={() => onMeasureDoubleClick?.(cell.measure)}
                  title={buildTooltip(
                    cell.measure,
                    cell.chord,
                    cell.roman,
                    cell.functional,
                    cell.cadence,
                    cell.warnings
                  )}
                  className={`shrink-0 border-b border-transparent py-0.5 text-center text-[8px] text-[#999] hover:text-[#555] ${
                    activeMeasure === cell.measure ? "font-bold text-[#333]" : ""
                  }`}
                  style={{ width: cellWidth(cell.measure), marginRight: GAP }}
                >
                  m{cell.measure + 1}
                </button>
              ))}
            </div>

            {/* Display mode row (roman / functional / jazz) */}
            <div className="flex">
              {cells.map((cell) => (
                <button
                  key={`sym-${cell.measure}`}
                  type="button"
                  onClick={() => onMeasureClick(cell.measure)}
                  onDoubleClick={() => onMeasureDoubleClick?.(cell.measure)}
                  title={buildTooltip(
                    cell.measure,
                    cell.chord,
                    cell.roman,
                    cell.functional,
                    cell.cadence,
                    cell.warnings
                  )}
                  className={`group relative shrink-0 py-0.5 text-center font-semibold hover:bg-[#ece8e0] ${
                    activeMeasure === cell.measure ? "text-[#222]" : "text-[#444]"
                  }`}
                  style={{
                    width: cellWidth(cell.measure),
                    marginRight: GAP,
                    color: activeMeasure === cell.measure ? ACCENT.harmony : undefined,
                  }}
                >
                  {cell.display}
                  {(cell.cadence || cell.warnings.length > 0) && (
                    <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-[#c084fc]" />
                  )}
                  <span className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 hidden w-max max-w-[180px] -translate-x-1/2 rounded border border-[#ccc] bg-[#1a1a1a] px-2 py-1.5 text-left shadow-lg group-hover:block">
                    <p className="text-[9px] font-semibold text-[#eee]">
                      {cell.chord || "—"} · {cell.roman}
                    </p>
                    <p className="mt-0.5 text-[8px] text-[#aaa]">
                      {cell.functional !== "—" ? `${cell.functional} · ` : ""}
                      {cell.cadence ? `Cadence: ${cell.cadence}` : "No cadence"}
                    </p>
                    {cell.warnings.length > 0 && (
                      <p className="mt-0.5 text-[8px] text-[#f87171]">
                        {cell.warnings.join(" · ")}
                      </p>
                    )}
                  </span>
                </button>
              ))}
            </div>

            {/* Chord symbols row */}
            <div className="flex">
              {cells.map((cell) => (
                <button
                  key={`ch-${cell.measure}`}
                  type="button"
                  onClick={() => onMeasureClick(cell.measure)}
                  onDoubleClick={() => onMeasureDoubleClick?.(cell.measure)}
                  className={`shrink-0 py-0.5 text-center text-[#666] hover:bg-[#ece8e0] ${
                    activeMeasure === cell.measure ? "font-bold text-[#333]" : ""
                  }`}
                  style={{ width: cellWidth(cell.measure), marginRight: GAP }}
                >
                  {cell.chord || "—"}
                </button>
              ))}
            </div>

            {/* Functional row */}
            <div className="flex">
              {cells.map((cell) => (
                <button
                  key={`fn-${cell.measure}`}
                  type="button"
                  onClick={() => onMeasureClick(cell.measure)}
                  onDoubleClick={() => onMeasureDoubleClick?.(cell.measure)}
                  className={`shrink-0 py-0.5 text-center text-[9px] text-[#888] hover:bg-[#ece8e0] ${
                    activeMeasure === cell.measure ? "font-semibold text-[#555]" : ""
                  }`}
                  style={{ width: cellWidth(cell.measure), marginRight: GAP }}
                >
                  {cell.functional}
                  {cell.cadence && (
                    <span
                      className="ml-0.5 rounded px-0.5 text-[7px] font-bold text-white"
                      style={{ backgroundColor: ACCENT.success }}
                    >
                      {cell.cadence}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
