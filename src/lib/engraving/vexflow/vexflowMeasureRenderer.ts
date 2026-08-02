import { Formatter, Stave, StaveNote, Voice } from "vexflow";
import type { Note } from "@/types/music";
import {
  clampPitchForClef,
  durationToBeats,
  durationToVex,
  noteToVexKey,
  parseTimeSignature,
} from "@/lib/notationUtils";
import {
  sanitizeMeasure,
  type SanitizedTickable,
} from "@/lib/sanitizeNotesForVexFlow";
import type { ClefType } from "@/types/orchestralScore";
import { vexflowClef } from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";
import {
  createOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import { projectNotesForPitchDisplay } from "@/lib/orchestralScore/transposition/projectNotesForPitchDisplay";
import {
  prepareArticulationsFromState,
  articulationsForTickableNoteIds,
  buildArticulationRenderSpecs,
  applyArticulationSpecsToStaveNote,
} from "@/lib/notation/expressive/articulationRender";
import {
  prepareDynamicsFromState,
  dynamicsForMeasureStaff,
  drawDynamicsOnStave,
  resolveDynamicSide,
} from "@/lib/notation/expressive/dynamicRender";
import {
  prepareHairpinsFromState,
  hairpinFragmentsForMeasureStaff,
  drawHairpinFragmentsOnStave,
} from "@/lib/notation/expressive/hairpinRender";
import {
  prepareExpressionTextsFromState,
  expressionTextsForMeasureStaff,
  drawExpressionTextsOnStave,
} from "@/lib/notation/expressive/expressionTextRender";
import {
  preparePedalsFromState,
  pedalFragmentsForMeasureStaff,
  drawPedalFragmentsOnStave,
} from "@/lib/notation/performance/pedalRender";
import {
  prepareOttavasFromState,
  ottavaFragmentsForMeasureStaff,
  drawOttavaFragmentsOnStave,
} from "@/lib/notation/performance/ottavaRender";
import {
  prepareTremolosFromState,
  singleTremolosForTickableNoteIds,
  applySingleTremoloToStaveNote,
  drawBetweenEventTremolos,
  type PreparedTremolo,
} from "@/lib/notation/performance/tremoloRender";
import {
  prepareArpeggiosFromState,
  arpeggiosForTickableNoteIds,
  applyArpeggioToStaveNote,
  drawPairedStaffArpeggios,
  type PreparedArpeggio,
} from "@/lib/notation/performance/arpeggioRender";
import {
  prepareGlissandosFromState,
  drawGlissandoRelations,
} from "@/lib/notation/performance/glissandoRender";

export type RenderedMeasureEventGeometry = {
  kind: "note" | "rest";
  noteIds: readonly string[];
  position: { numerator: number; denominator: number };
  bounds: { x: number; y: number; width: number; height: number };
};

function restKeyForClef(clef: ClefType): string {
  if (clef === "bass") return "d/3";
  if (clef === "alto" || clef === "tenor") return "c/4";
  if (clef === "percussion") return "d/5";
  return "b/4";
}

/** @internal exported for unit tests — rest must carry clef for correct Y. */
export function createOrchestralRestStaveNote(input: {
  clef: ClefType;
  duration: string;
}): StaveNote {
  return new StaveNote({
    keys: [restKeyForClef(input.clef)],
    duration: input.duration,
    clef: vexflowClef(input.clef),
  });
}


/**
 * Map absolute quarter-note beats → VexFlow duration.
 * App "w" means full-measure (variable beats); VexFlow "w" is always 4 quarters.
 */
export function vexflowDurationFromBeats(beats: number, isRest: boolean): string {
  const suffix = isRest ? "r" : "";
  const near = (target: number) => Math.abs(beats - target) < 0.001;

  if (near(4)) return `w${suffix}`;
  if (near(3)) return `hd${suffix}`;
  if (near(2)) return `h${suffix}`;
  if (near(1.5)) return `qd${suffix}`;
  if (near(1)) return `q${suffix}`;
  if (near(0.75)) return `8d${suffix}`;
  if (near(0.5)) return `8${suffix}`;
  if (near(0.375)) return `16d${suffix}`;
  if (near(0.25)) return `16${suffix}`;
  if (near(0.125)) return `32${suffix}`;

  if (beats >= 2) return `h${suffix}`;
  if (beats >= 1) return `q${suffix}`;
  if (beats >= 0.5) return `8${suffix}`;
  return `16${suffix}`;
}

function tickableAbsoluteBeats(
  tickable: SanitizedTickable,
  measureBeats: number
): number {
  let beats = durationToBeats(tickable.duration, measureBeats);
  if (tickable.dotted) beats *= 1.5;
  return beats;
}

function tickableToStaveNote(
  tickable: SanitizedTickable,
  clef: ClefType,
  measureBeats: number,
  articulations?: ReturnType<typeof prepareArticulationsFromState>["prepared"],
  singleTremolos?: readonly PreparedTremolo[],
  arpeggios?: readonly PreparedArpeggio[]
): StaveNote {
  const vfClef = vexflowClef(clef);
  const clampClef = vfClef === "bass" ? "bass" : "treble";
  const absoluteBeats = tickableAbsoluteBeats(tickable, measureBeats);
  // Prefer absolute beat mapping so full-measure "w" works in 3/4, 6/8, 2/4, etc.
  const vexDuration =
    tickable.duration === "w"
      ? vexflowDurationFromBeats(absoluteBeats, tickable.kind === "rest")
      : durationToVex(tickable.duration, tickable.kind === "rest", tickable.dotted);

  if (tickable.kind === "rest") {
    return createOrchestralRestStaveNote({
      clef,
      duration: vexDuration,
    });
  }
  const sourcePitches =
    tickable.pitches && tickable.pitches.length > 0
      ? tickable.pitches
      : [tickable.pitch];
  const keys = sourcePitches.map((pitch) =>
    noteToVexKey(clampPitchForClef(pitch, clampClef))
  );
  const staveNote = new StaveNote({
    keys,
    duration: vexDuration,
    clef: vfClef,
  });

  if (articulations && tickable.noteIds && tickable.noteIds.length > 0) {
    const matched = articulationsForTickableNoteIds(
      articulations,
      tickable.noteIds
    );
    const { specs } = buildArticulationRenderSpecs(matched, "auto");
    applyArticulationSpecsToStaveNote(staveNote, specs);
  }

  if (
    singleTremolos &&
    singleTremolos.length > 0 &&
    tickable.noteIds &&
    tickable.noteIds.length > 0
  ) {
    const matched = singleTremolosForTickableNoteIds(
      singleTremolos,
      tickable.noteIds
    );
    for (const mark of matched) {
      applySingleTremoloToStaveNote(staveNote, mark.strokes);
    }
  }

  if (
    arpeggios &&
    arpeggios.length > 0 &&
    tickable.noteIds &&
    tickable.noteIds.length > 0
  ) {
    const matched = arpeggiosForTickableNoteIds(arpeggios, tickable.noteIds).filter(
      (mark) => !mark.spansStaves
    );
    for (const mark of matched) {
      applyArpeggioToStaveNote(staveNote, mark);
    }
  }

  return staveNote;
}

export function drawMeasureNotesOnStave(input: {
  notes: Note[];
  measureIndex: number;
  timeSignature: string;
  clef: ClefType;
  stave: Stave;
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>;
  formatWidth: number;
  /** Canonical articulations — rendered read-only in Full Score. */
  expressiveMarks?: ExpressiveMarkState | null;
  /** Canonical performance marks (pedals) — read-only Full Score display. */
  performanceMarks?: import("@/types/performanceMarks").PerformanceMarkState | null;
  /** Staff id for filtering staff-positioned dynamics. */
  staffId?: string | null;
  /** Optional measure id → order map for dynamics. */
  measureOrderById?: ReadonlyMap<string, number>;
  pitchDisplayMode?: "concert" | "written" | "transposed";
  transposition?: import("@/types/orchestralScore").Transposition | null;
  /**
   * Phase 4.3 — when set, written pitch uses the effective instrument
   * transposition at each note onset (instrument-change timeline).
   */
  transpositionForNote?: (
    note: Note
  ) => import("@/types/orchestralScore").Transposition | null | undefined;
  onEventGeometry?: (records: readonly RenderedMeasureEventGeometry[]) => void;
}): OrchestralRenderDiagnostic | null {
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const displayNotes = projectNotesForPitchDisplay(
    input.notes,
    input.transposition,
    input.pitchDisplayMode ?? "concert",
    input.transpositionForNote
      ? { transpositionForNote: input.transpositionForNote }
      : undefined
  );
  const sanitized = sanitizeMeasure(displayNotes, input.measureIndex, measureBeats);

  if (!sanitized.valid) {
    return createOrchestralDiagnostic(
      "UNSUPPORTED_NOTE_DURATION",
      sanitized.error ?? "Unsupported note duration in measure",
      [`measureIndex=${input.measureIndex}`]
    );
  }

  if (sanitized.tickables.length === 0) {
    return null;
  }

  const mountedIds = new Set<string>();
  for (const tickable of sanitized.tickables) {
    for (const noteId of tickable.noteIds ?? []) {
      mountedIds.add(noteId);
    }
  }
  const { prepared: articulations } = prepareArticulationsFromState(
    input.expressiveMarks ?? null,
    mountedIds.size > 0 ? mountedIds : undefined
  );
  const { prepared: tremolos } = prepareTremolosFromState(
    input.performanceMarks ?? null,
    mountedIds.size > 0 ? mountedIds : undefined
  );
  const { prepared: arpeggios } = prepareArpeggiosFromState(
    input.performanceMarks ?? null,
    mountedIds.size > 0 ? mountedIds : undefined
  );
  const { prepared: glissandos } = prepareGlissandosFromState(
    input.performanceMarks ?? null,
    mountedIds.size > 0 ? mountedIds : undefined
  );

  try {
    const noteIdToStaveNote = new Map<string, StaveNote>();
    const renderedEvents = sanitized.tickables.map((tickable) => {
      const staveNote = tickableToStaveNote(
        tickable,
        input.clef,
        measureBeats,
        articulations,
        tremolos,
        arpeggios
      );
      for (const noteId of tickable.noteIds ?? []) {
        noteIdToStaveNote.set(noteId, staveNote);
      }
      return { tickable, staveNote };
    });
    const staveNotes = renderedEvents.map((event) => event.staveNote);
    const voice = new Voice(input.timeSignature);
    voice.setStrict(sanitized.valid);
    voice.addTickables(staveNotes);
    new Formatter().joinVoices([voice]).format([voice], input.formatWidth);
    voice.draw(input.ctx, input.stave);
    if (input.onEventGeometry) {
      let cursor = 0;
      const records: RenderedMeasureEventGeometry[] = [];
      for (const { tickable, staveNote } of renderedEvents) {
        const bounding = staveNote.getBoundingBox();
        if (bounding) {
          const x = bounding.getX();
          const y = bounding.getY();
          const width = bounding.getW();
          const height = bounding.getH();
          if ([x, y, width, height].every(Number.isFinite)) {
            records.push({
              kind: tickable.kind,
              noteIds: Object.freeze([...(tickable.noteIds ?? [])]),
              position: {
                numerator: Math.round(cursor * 1000),
                denominator: Math.max(1, Math.round(measureBeats * 1000)),
              },
              bounds: {
                x,
                y,
                width: Math.max(1, width),
                height: Math.max(1, height),
              },
            });
          }
        }
        cursor += tickableAbsoluteBeats(tickable, measureBeats);
      }
      input.onEventGeometry(Object.freeze(records));
    }
    const betweenTremolos = tremolos.filter(
      (mark): mark is PreparedTremolo & { mark: "betweenTremolo" } =>
        mark.mark === "betweenTremolo"
    );
    if (betweenTremolos.length > 0) {
      drawBetweenEventTremolos({
        between: betweenTremolos,
        noteIdToStaveNote,
        ctx: input.ctx as unknown as Parameters<
          typeof drawBetweenEventTremolos
        >[0]["ctx"],
      });
    }
    const spanningArpeggios = arpeggios.filter((mark) => mark.spansStaves);
    if (spanningArpeggios.length > 0) {
      drawPairedStaffArpeggios({
        prepared: spanningArpeggios,
        noteIdToStaveNote,
        ctx: input.ctx as unknown as Parameters<
          typeof drawPairedStaffArpeggios
        >[0]["ctx"],
      });
    }
    if (glissandos.length > 0) {
      drawGlissandoRelations({
        prepared: glissandos,
        noteIdToStaveNote,
        ctx: input.ctx as unknown as Parameters<
          typeof drawGlissandoRelations
        >[0]["ctx"],
      });
    }

    if (input.staffId && input.expressiveMarks) {
      const measureOrderById =
        input.measureOrderById ??
        new Map([[`m${input.measureIndex}`, input.measureIndex]]);
      const { prepared } = prepareDynamicsFromState(input.expressiveMarks, {
        measureOrderById,
        staffIds: new Set([String(input.staffId)]),
        measureIndices: new Set([input.measureIndex]),
      });
      const measureDynamics = dynamicsForMeasureStaff(
        prepared,
        input.measureIndex,
        String(input.staffId)
      );
      const dynamicBeatsBySide: Partial<
        Record<"above" | "below", Set<string>>
      > = { above: new Set(), below: new Set() };
      for (const mark of measureDynamics) {
        const side = resolveDynamicSide(mark.placement);
        dynamicBeatsBySide[side]!.add(mark.beatInMeasure.toFixed(6));
      }
      drawDynamicsOnStave({
        dynamics: measureDynamics,
        stave: input.stave,
        ctx: input.ctx,
        measureBeats,
        formatWidth: input.formatWidth,
      });
      const { prepared: preparedHairpins } = prepareHairpinsFromState(
        input.expressiveMarks,
        {
          measureOrderById,
          staffIds: new Set([String(input.staffId)]),
          measureIndices: new Set([input.measureIndex]),
        }
      );
      const measureHairpins = hairpinFragmentsForMeasureStaff(
        preparedHairpins,
        input.measureIndex,
        String(input.staffId),
        measureBeats
      );
      drawHairpinFragmentsOnStave({
        fragments: measureHairpins,
        stave: input.stave,
        ctx: input.ctx,
        measureBeats,
        formatWidth: input.formatWidth,
        dynamicBeatsBySide,
      });
      const { prepared: preparedTexts } = prepareExpressionTextsFromState(
        input.expressiveMarks,
        {
          measureOrderById,
          staffIds: new Set([String(input.staffId)]),
          measureIndices: new Set([input.measureIndex]),
        }
      );
      const measureTexts = expressionTextsForMeasureStaff(
        preparedTexts,
        input.measureIndex,
        String(input.staffId)
      );
      drawExpressionTextsOnStave({
        texts: measureTexts,
        stave: input.stave,
        ctx: input.ctx,
        measureBeats,
        formatWidth: input.formatWidth,
        occupiedBeatsBySide: dynamicBeatsBySide,
      });
      if (input.performanceMarks) {
        const { prepared: preparedPedals } = preparePedalsFromState(
          input.performanceMarks,
          {
            measureOrderById,
            staffIds: new Set([String(input.staffId)]),
            measureIndices: new Set([input.measureIndex]),
          }
        );
        const measurePedals = pedalFragmentsForMeasureStaff(
          preparedPedals,
          input.measureIndex,
          String(input.staffId),
          measureBeats
        );
        drawPedalFragmentsOnStave({
          fragments: measurePedals,
          stave: input.stave,
          ctx: input.ctx,
          measureBeats,
          formatWidth: input.formatWidth,
        });
        const { prepared: preparedOttavas } = prepareOttavasFromState(
          input.performanceMarks,
          {
            measureOrderById,
            staffIds: new Set([String(input.staffId)]),
            measureIndices: new Set([input.measureIndex]),
          }
        );
        const measureOttavas = ottavaFragmentsForMeasureStaff(
          preparedOttavas,
          input.measureIndex,
          String(input.staffId),
          measureBeats
        );
        drawOttavaFragmentsOnStave({
          fragments: measureOttavas,
          stave: input.stave,
          ctx: input.ctx,
          measureBeats,
          formatWidth: input.formatWidth,
        });
      }
    }
  } catch (error) {
    return createOrchestralDiagnostic(
      "VEXFLOW_FORMAT_ERROR",
      error instanceof Error ? error.message : "VexFlow formatting failed",
      [
        `measureIndex=${input.measureIndex}`,
        `timeSignature=${input.timeSignature}`,
      ]
    );
  }

  return null;
}

export function formatWidthForStave(stave: Stave): number {
  return stave.width - (stave.getNoteStartX() - stave.getX()) - 10;
}
