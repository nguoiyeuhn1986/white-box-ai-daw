"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  Voice,
} from "vexflow";
import {
  clampPitchForClef,
  durationToVex,
  getMeasureCount,
  noteToVexKey,
  parseTimeSignature,
  SCORE_PADDING_LEFT,
  STAVE_WIDTH,
} from "@/lib/notationUtils";
import {
  collectTracksNotes,
  filterNotesByVisibleInstrument,
  sanitizeMeasure,
  totalScorePages,
  type SanitizedMeasure,
  type SanitizedScore,
  type SanitizedTickable,
} from "@/lib/sanitizeNotesForVexFlow";
import { useMusicStore } from "@/store/useMusicStore";
import type { Note } from "@/types/music";
import { ScoreViewFilter } from "./ScoreViewFilter";
import { OrchestralScoreRendererHost } from "@/components/notation/OrchestralScoreRendererHost";
import { resolveFallbackGeometry } from "@/lib/engraving/fallbackGeometry";

const BARS_PER_PAGE = 4;
const STAVE_SPACING = 120;
const STAVE_Y_START = 40;
const HEIGHT_PER_INSTRUMENT = 150;
const HEIGHT_PADDING = 50;

function clefForInstrument(instrumentName: string): "treble" | "bass" {
  if (instrumentName === "Cello" || instrumentName === "Timpani") return "bass";
  return "treble";
}

function restKeyForClef(clef: "treble" | "bass"): string {
  return clef === "bass" ? "d/3" : "b/4";
}

function tickableToStaveNote(
  tickable: SanitizedTickable,
  clef: "treble" | "bass"
): StaveNote {
  if (tickable.kind === "rest") {
    return new StaveNote({
      keys: [restKeyForClef(clef)],
      duration: durationToVex(tickable.duration, true, tickable.dotted),
    });
  }
  const pitch = clampPitchForClef(tickable.pitch, clef);
  return new StaveNote({
    keys: [noteToVexKey(pitch)],
    duration: durationToVex(tickable.duration, false, tickable.dotted),
    clef,
  });
}

function buildInstrumentScore(
  notes: Note[],
  timeSignature: string,
  measureCount: number
): SanitizedScore {
  const parsed = parseTimeSignature(timeSignature);
  const measures: SanitizedMeasure[] = [];
  for (let m = 0; m < measureCount; m++) {
    measures.push(sanitizeMeasure(notes, m, parsed.measureBeats));
  }
  return { ...parsed, timeSignature, measures };
}

function drawMeasureOnStave(
  measure: SanitizedMeasure,
  stave: Stave,
  timeSignature: string,
  clef: "treble" | "bass",
  ctx: ReturnType<Renderer["getContext"]>,
  formatWidth: number
): void {
  if (measure.tickables.length === 0) return;
  const staveNotes = measure.tickables.map((t) => tickableToStaveNote(t, clef));
  const voice = new Voice(timeSignature);
  voice.setStrict(measure.valid);
  voice.addTickables(staveNotes);
  new Formatter()
    .joinVoices([voice])
    .format([voice], formatWidth);
  voice.draw(ctx, stave);
}

function connectColumnStaves(
  columnStaves: Stave[],
  ctx: ReturnType<Renderer["getContext"]>,
  options: { bracket: boolean; rightBar: boolean }
): void {
  if (columnStaves.length < 2) return;

  const top = columnStaves[0];
  const bottom = columnStaves[columnStaves.length - 1];

  if (options.bracket) {
    const bracket = new StaveConnector(top, bottom);
    bracket.setType(StaveConnector.type.BRACKET);
    bracket.setContext(ctx).draw();
  }

  const leftBar = new StaveConnector(top, bottom);
  leftBar.setType(StaveConnector.type.SINGLE);
  leftBar.setContext(ctx).draw();

  if (options.rightBar) {
    const rightBar = new StaveConnector(top, bottom);
    rightBar.setType(StaveConnector.type.SINGLE_RIGHT);
    rightBar.setContext(ctx).draw();
  }
}

function createColumnStave(
  x: number,
  y: number,
  clef: "treble" | "bass",
  options: { systemStart: boolean; lineStart: boolean },
  timeSignature: string
): Stave {
  const stave = new Stave(x, y, STAVE_WIDTH);
  if (options.systemStart) {
    stave.addClef(clef);
    stave.addTimeSignature(timeSignature);
  } else if (options.lineStart) {
    stave.addClef(clef);
  }
  return stave;
}

function formatWidthForStave(stave: Stave): number {
  return stave.width - (stave.getNoteStartX() - stave.getX()) - 10;
}

interface ScoreViewerProps {
  expanded?: boolean;
  onClose?: () => void;
}

export function ScoreViewer({ onClose }: ScoreViewerProps) {
  return (
    <OrchestralScoreRendererHost
      legacyFallback={<LegacyScoreViewer onClose={onClose} />}
    />
  );
}

function LegacyScoreViewer({ onClose }: ScoreViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const [skippedCells, setSkippedCells] = useState<string[]>([]);

  const tracks = useMusicStore((s) => s.tracks);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const visibleInstruments = useMusicStore((s) => s.visibleInstruments);

  const { measureBeats } = useMemo(
    () => parseTimeSignature(timeSignature),
    [timeSignature]
  );

  const allNotes = useMemo(() => collectTracksNotes(tracks), [tracks]);

  const instrumentScores = useMemo(() => {
    const visibleNotes = visibleInstruments.flatMap((inst) =>
      filterNotesByVisibleInstrument(allNotes, inst)
    );
    const measureCount = Math.max(
      1,
      visibleNotes.length === 0
        ? BARS_PER_PAGE
        : getMeasureCount(visibleNotes, measureBeats, BARS_PER_PAGE)
    );

    return visibleInstruments.map((inst) => ({
      inst,
      clef: clefForInstrument(inst),
      score: buildInstrumentScore(
        filterNotesByVisibleInstrument(allNotes, inst),
        timeSignature,
        measureCount
      ),
    }));
  }, [allNotes, visibleInstruments, timeSignature, measureBeats]);

  const measureCount = instrumentScores[0]?.score.measures.length ?? 1;
  const pageCount = totalScorePages(measureCount, BARS_PER_PAGE);

  const { width: totalWidth, height: pageHeight } = resolveFallbackGeometry({
    visibleInstrumentCount: visibleInstruments.length,
    barsPerPage: BARS_PER_PAGE,
    staveWidth: STAVE_WIDTH,
    paddingLeft: SCORE_PADDING_LEFT,
    heightPerInstrument: HEIGHT_PER_INSTRUMENT,
    heightPadding: HEIGHT_PADDING,
  });

  const renderScore = useCallback(() => {
    if (!containerRef.current) return;
    containerRef.current.innerHTML = "";

    if (visibleInstruments.length === 0) {
      containerRef.current.innerHTML =
        '<p class="text-sm text-[#888] text-center py-8">Chọn ít nhất một nhạc cụ để hiển thị bản phổ.</p>';
      setSkippedCells([]);
      return;
    }

    const skipped: string[] = [];
    const pageStart = page * BARS_PER_PAGE;
    const barsOnPage = Math.max(0, Math.min(BARS_PER_PAGE, measureCount - pageStart));

    const renderer = new Renderer(containerRef.current, Renderer.Backends.SVG);
    renderer.resize(totalWidth, pageHeight);
    const ctx = renderer.getContext();
    ctx.setFillStyle("#1a1a1a");
    ctx.setStrokeStyle("#1a1a1a");

    let alignedNoteStartX: number | undefined;

    for (let col = 0; col < barsOnPage; col++) {
      const measureIndex = pageStart + col;
      const x = SCORE_PADDING_LEFT + col * STAVE_WIDTH;
      const isSystemStart = measureIndex === 0;
      const isLineStart = col === 0;
      const columnStaves: Stave[] = [];
      const columnMeasures: (SanitizedMeasure | undefined)[] = [];
      const columnClefs: ("treble" | "bass")[] = [];

      visibleInstruments.forEach((inst, index) => {
        const y = STAVE_Y_START + index * STAVE_SPACING;
        const instData = instrumentScores.find((s) => s.inst === inst);
        const clef = instData?.clef ?? clefForInstrument(inst);
        const measure = instData?.score.measures[measureIndex];

        columnStaves.push(
          createColumnStave(
            x,
            y,
            clef,
            { systemStart: isSystemStart, lineStart: isLineStart && !isSystemStart },
            timeSignature
          )
        );
        columnMeasures.push(measure);
        columnClefs.push(clef);
      });

      if (isLineStart && columnStaves.length > 0) {
        Stave.formatBegModifiers(columnStaves);
        alignedNoteStartX = Math.max(
          ...columnStaves.map((stave) => stave.getNoteStartX())
        );
      }

      columnStaves.forEach((stave) => {
        if (!isLineStart && alignedNoteStartX !== undefined) {
          stave.setNoteStartX(alignedNoteStartX);
        }
      });

      visibleInstruments.forEach((inst, index) => {
        const stave = columnStaves[index];
        try {
          stave.setContext(ctx).draw();
        } catch {
          skipped.push(`${inst} ô ${measureIndex + 1}`);
        }
      });

      try {
        connectColumnStaves(columnStaves, ctx, {
          bracket: isSystemStart,
          rightBar: col === barsOnPage - 1,
        });
      } catch {
        /* connector lỗi không chặn ô nhịp */
      }

      visibleInstruments.forEach((inst, index) => {
        const stave = columnStaves[index];
        const clef = columnClefs[index];
        const measure = columnMeasures[index];

        try {
          if (measure) {
            drawMeasureOnStave(
              measure,
              stave,
              timeSignature,
              clef,
              ctx,
              formatWidthForStave(stave)
            );
          }
        } catch {
          skipped.push(`${inst} ô ${measureIndex + 1}`);
        }
      });
    }

    setSkippedCells(skipped);
  }, [
    visibleInstruments,
    instrumentScores,
    page,
    measureCount,
    timeSignature,
    totalWidth,
    pageHeight,
  ]);

  useEffect(() => {
    if (page >= pageCount) {
      queueMicrotask(() => setPage(Math.max(0, pageCount - 1)));
    }
  }, [page, pageCount]);

  useEffect(() => {
    queueMicrotask(() => {
      renderScore();
    });
  }, [renderScore]);

  const visibleLabel =
    visibleInstruments.length > 0
      ? visibleInstruments.join(", ")
      : "không có nhạc cụ";

  return (
    <div className="flex h-full min-h-[200px] flex-col bg-[#faf6ef]">
      <div className="flex items-center justify-between gap-2 border-b border-[#e0dbd2] bg-[#f5f0e8] px-3 py-2">
        <div className="min-w-0">
          <h2 className="text-xs font-bold tracking-wide text-[#3d3830]">
            Bản phổ dàn nhạc — {timeSignature}
          </h2>
          <p className="truncate text-[10px] text-[#777]">
            {measureCount} ô • {visibleInstruments.length} khuông • {visibleLabel}
            {skippedCells.length > 0 && (
              <span className="text-[#c45c26]">
                {" "}
                • bỏ qua: {skippedCells.join(", ")}
              </span>
            )}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={page <= 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
          >
            ←
          </button>
          <span className="min-w-[2.5rem] text-center text-[10px] text-[#666]">
            {page + 1}/{pageCount}
          </span>
          <button
            type="button"
            disabled={page >= pageCount - 1}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
            className="rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#444] disabled:opacity-40"
          >
            →
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Thu gọn bản phổ"
              className="ml-1 rounded border border-[#d4cfc4] bg-white px-2 py-0.5 text-[10px] text-[#666] hover:bg-[#ede8df] hover:text-[#333]"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      <ScoreViewFilter />

      <div className="flex min-h-0 flex-1 justify-center overflow-auto p-3">
        <div
          ref={containerRef}
          className="mx-auto"
          style={{ minWidth: totalWidth, minHeight: pageHeight }}
        />
      </div>

      <div className="border-t border-[#e8e4dc] px-3 py-1 text-center text-[9px] text-[#999]">
        {BARS_PER_PAGE} ô/trang • khoảng cách khuông {STAVE_SPACING}px • chiều cao{" "}
        {pageHeight}px
      </div>
    </div>
  );
}
