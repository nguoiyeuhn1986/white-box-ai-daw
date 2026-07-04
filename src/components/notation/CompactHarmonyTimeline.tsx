"use client";

import { useMemo } from "react";
import { deriveChordSymbol, notesInMeasure } from "@/lib/notationUtils";
import { resolveMeasureChord } from "@/lib/chordVoicing";
import {
  buildHarmonyTimelineModel,
  displayLabelForCell,
} from "@/lib/harmonyTimelineView";
import { useHarmonyPreviewOverlay } from "@/hooks/useHarmonyPreviewOverlay";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { ACCENT } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";
import type { Note } from "@/types/music";
import {
  HARMONY_DISPLAY_MODE_LABELS,
  HARMONY_DISPLAY_MODES,
} from "@/types/harmonyTimeline";
import type { AiSuggestion } from "@/types/aiSuggestions";

const DEFAULT_CELL_W = 52;
const GAP = 2;
const COMPACT_LANE_MAX_H = 68;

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
  linkedSuggestions?: AiSuggestion[];
}

function chordInversionLabel(chord: string): string {
  if (chord.includes("/")) {
    return `Figured · ${chord.split("/")[1]?.trim() ?? "inv."}`;
  }
  return "Root position";
}

function buildDetailedTooltip(input: {
  measure: number;
  chord: string;
  roman: string;
  functional: string;
  cadence: string | null;
  warnings: string[];
  ghostChord?: string;
  linkedSuggestion?: AiSuggestion;
}): string {
  const lines = [
    `Measure ${input.measure + 1}`,
    `Chord: ${input.chord || "—"}`,
    `Roman: ${input.roman}`,
    `Function: ${input.functional}`,
    `Inversion: ${chordInversionLabel(input.chord)}`,
    input.cadence ? `Cadence: ${input.cadence}` : "Cadence: —",
  ];
  if (input.warnings.length > 0) {
    lines.push(`Voice-leading: ${input.warnings.join("; ")}`);
  }
  if (input.ghostChord) {
    lines.push(`Preview: ${input.ghostChord}`);
  }
  if (input.linkedSuggestion) {
    lines.push(`AI: ${input.linkedSuggestion.actionSummary}`);
  }
  return lines.join("\n");
}

function suggestionForMeasure(
  suggestions: AiSuggestion[],
  measure: number
): AiSuggestion | undefined {
  return suggestions.find(
    (s) => measure >= s.measureRange[0] && measure <= s.measureRange[1]
  );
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
  linkedSuggestions = [],
}: CompactHarmonyTimelineProps) {
  const previewOverlay = useHarmonyPreviewOverlay();
  const {
    harmonyLaneExpanded,
    harmonyDisplayMode,
    harmonyAnalysisMode,
    setHarmonyLaneExpanded,
    setHarmonyDisplayMode,
  } = useScoreEditorView();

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
      const ghostChord = previewOverlay?.ghostChords[m];
      const inPreviewRange = Boolean(
        previewOverlay &&
          m >= previewOverlay.measureRange[0] &&
          m <= previewOverlay.measureRange[1]
      );
      return {
        measure: m,
        chord,
        previewChord: ghostChord,
        inPreviewRange,
        roman: harmonyCell?.roman ?? "—",
        functional: harmonyCell?.functional ?? "—",
        jazz: harmonyCell?.jazz ?? chord,
        cadence: harmonyCell?.cadence ?? null,
        warnings: harmonyCell?.warnings ?? [],
        display: harmonyCell
          ? displayLabelForCell(harmonyCell, harmonyDisplayMode)
          : "—",
        linkedSuggestion: suggestionForMeasure(linkedSuggestions, m),
      };
    });
  }, [
    measureCount,
    notes,
    measureBeats,
    measureChords,
    model.cells,
    harmonyDisplayMode,
    previewOverlay,
    linkedSuggestions,
  ]);

  const cellWidth = (m: number) => measureWidths?.[m] ?? DEFAULT_CELL_W;
  const compactMode = !harmonyAnalysisMode;

  return (
    <section
      className="shrink-0 border-b border-[#d4cfc4] bg-[#f5f0e8] px-2 py-1"
      aria-label="Compact harmony timeline"
      style={compactMode ? { maxHeight: harmonyLaneExpanded ? COMPACT_LANE_MAX_H + 28 : 28 } : undefined}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-[8px] font-bold uppercase tracking-wider text-[#555]">
            Harmony
          </span>
          <button
            type="button"
            onClick={() => setHarmonyLaneExpanded(!harmonyLaneExpanded)}
            className="text-[8px] text-[#888] hover:text-[#555]"
            aria-expanded={harmonyLaneExpanded}
          >
            {harmonyLaneExpanded ? "Collapse" : "Expand"}
          </button>
        </div>
        <div className="flex shrink-0 gap-0.5">
          {HARMONY_DISPLAY_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setHarmonyDisplayMode(mode)}
              className={`rounded px-1.5 py-0.5 text-[7px] font-medium transition-colors ${
                harmonyDisplayMode === mode
                  ? "bg-[#333] text-white"
                  : "border border-[#ccc] bg-white text-[#666] hover:border-[#aaa]"
              }`}
              title={HARMONY_DISPLAY_MODE_LABELS[mode]}
            >
              {mode === "roman" ? "Roman" : mode === "functional" ? "Func" : "Jazz"}
            </button>
          ))}
        </div>
      </div>

      {harmonyLaneExpanded && (
        <div
          className="overflow-x-auto overflow-y-hidden"
          style={compactMode ? { maxHeight: COMPACT_LANE_MAX_H } : undefined}
        >
          <div className="min-w-min font-mono leading-none">
            <div className="flex h-[14px]">
              {cells.map((cell) => (
                <MeasureCellButton
                  key={`m-${cell.measure}`}
                  cell={cell}
                  activeMeasure={activeMeasure}
                  width={cellWidth(cell.measure)}
                  onMeasureClick={onMeasureClick}
                  onMeasureDoubleClick={onMeasureDoubleClick}
                  rowClass="text-[7px] text-[#999]"
                  content={`m${cell.measure + 1}`}
                />
              ))}
            </div>

            <div className="flex h-[16px]">
              {cells.map((cell) => (
                <MeasureCellButton
                  key={`sym-${cell.measure}`}
                  cell={cell}
                  activeMeasure={activeMeasure}
                  width={cellWidth(cell.measure)}
                  onMeasureClick={onMeasureClick}
                  onMeasureDoubleClick={onMeasureDoubleClick}
                  rowClass="text-[8px] font-semibold text-[#444]"
                  content={cell.display}
                  showWarningDot={
                    cell.warnings.length > 0 || Boolean(cell.cadence)
                  }
                  accent={ACCENT.harmony}
                  highlightPreview={cell.inPreviewRange}
                />
              ))}
            </div>

            <div className="flex h-[16px]">
              {cells.map((cell) => (
                <MeasureCellButton
                  key={`ch-${cell.measure}`}
                  cell={cell}
                  activeMeasure={activeMeasure}
                  width={cellWidth(cell.measure)}
                  onMeasureClick={onMeasureClick}
                  onMeasureDoubleClick={onMeasureDoubleClick}
                  rowClass="text-[8px] text-[#666]"
                  content={
                    cell.previewChord
                      ? `${cell.chord || "—"}→${cell.previewChord}`
                      : cell.chord || "—"
                  }
                  preview={Boolean(cell.previewChord)}
                />
              ))}
            </div>

            <div className="flex h-[16px]">
              {cells.map((cell) => (
                <MeasureCellButton
                  key={`fn-${cell.measure}`}
                  cell={cell}
                  activeMeasure={activeMeasure}
                  width={cellWidth(cell.measure)}
                  onMeasureClick={onMeasureClick}
                  onMeasureDoubleClick={onMeasureDoubleClick}
                  rowClass="text-[7px] text-[#888]"
                  content={
                    cell.cadence
                      ? `${cell.functional}·${cell.cadence}`
                      : cell.functional
                  }
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function MeasureCellButton({
  cell,
  activeMeasure,
  width,
  onMeasureClick,
  onMeasureDoubleClick,
  rowClass,
  content,
  showWarningDot,
  accent,
  preview,
  highlightPreview,
}: {
  cell: {
    measure: number;
    chord: string;
    roman: string;
    functional: string;
    cadence: string | null;
    warnings: string[];
    previewChord?: string;
    linkedSuggestion?: AiSuggestion;
  };
  activeMeasure: number | null;
  width: number;
  onMeasureClick: (measure: number) => void;
  onMeasureDoubleClick?: (measure: number) => void;
  rowClass: string;
  content: string;
  showWarningDot?: boolean;
  accent?: string;
  preview?: boolean;
  highlightPreview?: boolean;
}) {
  const tooltip = buildDetailedTooltip({
    measure: cell.measure,
    chord: cell.chord,
    roman: cell.roman,
    functional: cell.functional,
    cadence: cell.cadence,
    warnings: cell.warnings,
    ghostChord: cell.previewChord,
    linkedSuggestion: cell.linkedSuggestion,
  });

  return (
    <button
      type="button"
      onClick={() => onMeasureClick(cell.measure)}
      onDoubleClick={() => onMeasureDoubleClick?.(cell.measure)}
      title={tooltip}
      className={`group relative shrink-0 truncate text-center hover:bg-[#ece8e0] ${rowClass} ${
        activeMeasure === cell.measure ? "bg-[#ece8e0] font-bold text-[#222]" : ""
      } ${preview ? "text-[#7c3aed]" : ""} ${
        highlightPreview ? "ring-1 ring-inset ring-[#7c3aed55]" : ""
      }`}
      style={{
        width,
        marginRight: GAP,
        color:
          activeMeasure === cell.measure && accent && !preview ? accent : undefined,
      }}
    >
      {content}
      {showWarningDot && (
        <span className="absolute right-0 top-0 h-1 w-1 rounded-full bg-[#c084fc]" />
      )}
      <span className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 hidden w-max max-w-[220px] -translate-x-1/2 whitespace-pre-wrap rounded border border-[#ccc] bg-[#1a1a1a] px-2 py-1.5 text-left shadow-lg group-hover:block">
        <span className="text-[8px] leading-snug text-[#ddd]">{tooltip}</span>
      </span>
    </button>
  );
}
