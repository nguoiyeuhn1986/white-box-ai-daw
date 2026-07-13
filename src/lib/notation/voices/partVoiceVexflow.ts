/**
 * Phase 2F.3C/F / 2F.4B — VexFlow adapters for prepared multi-voice measures,
 * explicit cross-staff beams, and explicit ties.
 */

import {
  Beam,
  Curve,
  Formatter,
  Stem,
  StaveNote,
  StaveTie,
  Tuplet,
  Voice,
  type Stave,
} from "vexflow";
import type { NotationStaffClef } from "@/types/music";
import {
  durationToBeats,
  durationToVex,
  noteToVexKey,
  clampPitchForClef,
  type StaveNoteSpec,
} from "@/lib/notationUtils";
import type {
  PartVoiceTickable,
  PreparedCrossStaffBeam,
  PreparedPartVoiceMeasure,
  PreparedSlurRelation,
  PreparedTieRelation,
  PreparedTupletRelation,
  PreparedBeamOverride,
  PreparedArticulation,
  PreparedBetweenTremoloMark,
  PreparedSingleTremoloMark,
  PreparedArpeggioMark,
  PreparedGlissandoMark,
  VoiceRenderDiagnostic,
  VoiceRenderStemDirection,
} from "@/lib/notation/voices/partVoiceRenderTypes";
import {
  segmentTieForMountedNotes,
  tiePlacementToDirection,
} from "@/lib/notation/tieRender";
import {
  segmentSlurForMountedNotes,
  slurPlacementToCurveOptions,
} from "@/lib/notation/slurRender";
import {
  resolveMountedTupletNoteIds,
  tupletDisplayToVexflowOptions,
} from "@/lib/notation/tupletRender";
import { tupletOccupiedBeats } from "@/lib/notation/tupletRatios";
import { createMeterBasedBeams } from "@/lib/notation/voices/meterBasedBeams";
import {
  articulationsForTickableNoteIds,
  buildArticulationRenderSpecs,
  applyArticulationSpecsToStaveNote,
  stemDirectionFromStaveNote,
} from "@/lib/notation/expressive/articulationRender";
import {
  applySingleTremoloToStaveNote,
  drawBetweenEventTremolos,
  singleTremolosForTickableNoteIds,
  type PreparedTremolo,
} from "@/lib/notation/performance/tremoloRender";
import {
  applyArpeggioToStaveNote,
  arpeggiosForTickableNoteIds,
  drawPairedStaffArpeggios,
  type PreparedArpeggio,
} from "@/lib/notation/performance/arpeggioRender";
import {
  drawGlissandoRelations,
} from "@/lib/notation/performance/glissandoRender";

export function tickableToStaveNoteSpec(
  tickable: PartVoiceTickable
): StaveNoteSpec {
  if (tickable.kind === "rest") {
    return {
      kind: "rest",
      duration: tickable.duration,
      dotted: tickable.dotted,
    };
  }
  return {
    kind: "note",
    pitches: tickable.pitches,
    duration: tickable.duration,
    dotted: tickable.dotted,
  };
}

export function applyStemDirection(
  staveNote: StaveNote,
  direction: VoiceRenderStemDirection
): void {
  if (direction === "auto") return;
  staveNote.setStemDirection(direction === "up" ? Stem.UP : Stem.DOWN);
}

export function preparedTickableToStaveNote(
  tickable: PartVoiceTickable,
  clef: NotationStaffClef,
  stemDirection: VoiceRenderStemDirection,
  articulations?: readonly PreparedArticulation[],
  singleTremolos?: readonly PreparedTremolo[] | readonly PreparedSingleTremoloMark[],
  arpeggios?: readonly PreparedArpeggio[] | readonly PreparedArpeggioMark[],
  noteIdToStaffIndex?: ReadonlyMap<string, number>
): StaveNote {
  if (tickable.kind === "rest") {
    return new StaveNote({
      keys: [clef === "bass" ? "d/3" : "b/4"],
      duration: durationToVex(tickable.duration, true, tickable.dotted),
    });
  }
  const keys = tickable.pitches.map((pitch) =>
    noteToVexKey(clampPitchForClef(pitch, clef))
  );
  const staveNote = new StaveNote({
    keys,
    duration: durationToVex(tickable.duration, false, tickable.dotted),
    clef,
  });
  applyStemDirection(staveNote, stemDirection);
  if (articulations && articulations.length > 0) {
    const matched = articulationsForTickableNoteIds(
      articulations,
      tickable.noteIds
    );
    const stem = stemDirectionFromStaveNote(staveNote, stemDirection);
    const { specs } = buildArticulationRenderSpecs(matched, stem);
    applyArticulationSpecsToStaveNote(staveNote, specs);
  }
  if (singleTremolos && singleTremolos.length > 0 && tickable.noteIds.length > 0) {
    const matched = singleTremolosForTickableNoteIds(
      singleTremolos as readonly PreparedTremolo[],
      tickable.noteIds
    );
    for (const mark of matched) {
      applySingleTremoloToStaveNote(staveNote, mark.strokes);
    }
  }
  if (arpeggios && arpeggios.length > 0 && tickable.noteIds.length > 0) {
    const matched = arpeggiosForTickableNoteIds(
      arpeggios as readonly PreparedArpeggio[],
      tickable.noteIds,
      { noteIdToStaffIndex }
    ).filter((mark) => !mark.spansStaves);
    for (const mark of matched) {
      applyArpeggioToStaveNote(staveNote, mark);
    }
  }
  return staveNote;
}

export function tickablesBeatTotal(
  tickables: readonly PartVoiceTickable[],
  measureBeats: number,
  tuplets?: readonly PreparedTupletRelation[]
): number {
  const noteToTuplet = new Map<string, PreparedTupletRelation>();
  for (const tuplet of tuplets ?? []) {
    for (const noteId of tuplet.noteIds) {
      noteToTuplet.set(noteId, tuplet);
    }
  }

  let sum = 0;
  const countedTupletIds = new Set<string>();
  for (const tickable of tickables) {
    const written =
      durationToBeats(tickable.duration, measureBeats) *
      (tickable.dotted ? 1.5 : 1);
    const ids =
      tickable.kind === "note" || tickable.kind === "rest"
        ? tickable.noteIds
        : [];
    const tuplet = ids
      .map((id) => noteToTuplet.get(id))
      .find((entry): entry is PreparedTupletRelation => entry != null);
    if (tuplet) {
      if (countedTupletIds.has(tuplet.tupletId)) continue;
      countedTupletIds.add(tuplet.tupletId);
      let groupWritten = 0;
      for (const member of tickables) {
        const memberIds =
          member.kind === "note" || member.kind === "rest"
            ? member.noteIds
            : [];
        if (!memberIds.some((id) => tuplet.noteIds.includes(id))) continue;
        groupWritten +=
          durationToBeats(member.duration, measureBeats) *
          (member.dotted ? 1.5 : 1);
      }
      sum += tupletOccupiedBeats(groupWritten, {
        actualNotes: tuplet.actualNotes,
        normalNotes: tuplet.normalNotes,
      });
      continue;
    }
    sum += written;
  }
  return sum;
}

export type FormatPreparedMeasureVoicesInput = {
  voices: readonly PreparedPartVoiceMeasure[];
  staves: readonly Stave[];
  clefs: readonly NotationStaffClef[];
  measureMeter: string;
  measureBeats: number;
  formatWidth: number;
  ctx: Parameters<Voice["draw"]>[0];
  /** Explicit beam groups for this measure only — never inferred. */
  crossStaffBeams?: readonly PreparedCrossStaffBeam[];
  /** Explicit same-staff beam overrides for this measure. */
  beamOverrides?: readonly PreparedBeamOverride[];
  /** Explicit tuplets for this measure only — never inferred. */
  tuplets?: readonly PreparedTupletRelation[];
  /** Explicit articulations for this measure / session — never inferred. */
  articulations?: readonly PreparedArticulation[];
  /** Explicit single-event tremolos (applied per StaveNote) — never inferred. */
  singleTremolos?: readonly PreparedSingleTremoloMark[];
  /**
   * Explicit between-event tremolos drawn after format for this measure.
   * Fragments are computed at draw and never persisted.
   */
  betweenTremolos?: readonly PreparedBetweenTremoloMark[];
  /** Explicit arpeggios (non-spanning on StaveNote; spanning after format). */
  arpeggios?: readonly PreparedArpeggioMark[];
  /**
   * Optional accumulator — when provided, noteId→StaveNote mappings are
   * merged so callers can draw cross-measure ties after all measures paint.
   */
  noteIdToStaveNote?: Map<string, StaveNote>;
};

export type FormatPreparedMeasureVoicesResult = {
  formatError: VoiceRenderDiagnostic | null;
  beamDiagnostics: VoiceRenderDiagnostic[];
  tupletDiagnostics: VoiceRenderDiagnostic[];
  articulationDiagnostics: VoiceRenderDiagnostic[];
  tremoloDiagnostics: VoiceRenderDiagnostic[];
  arpeggioDiagnostics: VoiceRenderDiagnostic[];
  noteIdToStaveNote: Map<string, StaveNote>;
};

/**
 * Format and draw one VexFlow Voice per prepared notation voice.
 * Explicit cross-staff beams are applied after note construction and
 * drawn after formatting. Metadata is preserved if rendering fails.
 */
export function formatAndDrawPreparedMeasureVoices(
  input: FormatPreparedMeasureVoicesInput
): FormatPreparedMeasureVoicesResult {
  const beamDiagnostics: VoiceRenderDiagnostic[] = [];
  const tupletDiagnostics: VoiceRenderDiagnostic[] = [];
  const articulationDiagnostics: VoiceRenderDiagnostic[] = [];
  const tremoloDiagnostics: VoiceRenderDiagnostic[] = [];
  const arpeggioDiagnostics: VoiceRenderDiagnostic[] = [];
  const noteIdToStaveNote = input.noteIdToStaveNote ?? new Map<string, StaveNote>();
  const articulations = input.articulations ?? [];
  const singleTremolos = input.singleTremolos ?? [];
  const betweenTremolos = input.betweenTremolos ?? [];
  const arpeggios = input.arpeggios ?? [];
  const noteIdToStaffIndex = new Map<string, number>();
  if (input.voices.length === 0) {
    return {
      formatError: null,
      beamDiagnostics,
      tupletDiagnostics,
      articulationDiagnostics,
      tremoloDiagnostics,
      arpeggioDiagnostics,
      noteIdToStaveNote,
    };
  }

  try {
    const drawn: { voice: Voice; stave: Stave; prepared: PreparedPartVoiceMeasure; staveNotes: StaveNote[] }[] =
      [];
    const staveNoteToStaffIndex = new Map<StaveNote, number>();
    const staveNoteToNoteIds = new Map<StaveNote, string[]>();
    const vexTuplets: Tuplet[] = [];
    const measureTuplets = input.tuplets ?? [];

    for (const prepared of input.voices) {
      const stave = input.staves[prepared.staffIndex];
      const clef = input.clefs[prepared.staffIndex] ?? "treble";
      if (!stave) continue;
      if (prepared.tickables.length === 0) continue;

      const staveNotes = prepared.tickables.map((tickable) => {
        const staveNote = preparedTickableToStaveNote(
          tickable,
          clef,
          prepared.stemDirection,
          articulations,
          singleTremolos,
          arpeggios,
          noteIdToStaffIndex
        );
        if (tickable.kind === "note" || tickable.kind === "rest") {
          for (const noteId of tickable.noteIds) {
            noteIdToStaveNote.set(noteId, staveNote);
            if (tickable.kind === "note") {
              noteIdToStaffIndex.set(noteId, prepared.staffIndex);
            }
          }
          if (tickable.noteIds.length > 0) {
            staveNoteToNoteIds.set(staveNote, [...tickable.noteIds]);
          }
          if (tickable.kind === "note") {
            staveNoteToStaffIndex.set(staveNote, prepared.staffIndex);
          }
        }
        return staveNote;
      });

      // Attach VexFlow Tuplets before Voice.addTickables so tick totals compress.
      for (const tuplet of measureTuplets) {
        if (String(tuplet.voiceId) !== String(prepared.voiceId)) continue;
        if (tuplet.measureIndex !== prepared.measureIndex) continue;
        const mounted = resolveMountedTupletNoteIds(
          tuplet,
          new Set(noteIdToStaveNote.keys())
        );
        const uniqueNotes: StaveNote[] = [];
        const seen = new Set<StaveNote>();
        for (const noteId of mounted) {
          const staveNote = noteIdToStaveNote.get(noteId);
          if (!staveNote || seen.has(staveNote)) continue;
          seen.add(staveNote);
          uniqueNotes.push(staveNote);
        }
        if (uniqueNotes.length < 2) {
          tupletDiagnostics.push({
            code: "TUPLET_RENDER_DURATION_INVALID",
            message: `Tuplet ${tuplet.tupletId} could not resolve member StaveNotes`,
            voiceId: String(tuplet.voiceId),
            measureIndex: tuplet.measureIndex,
            tupletId: tuplet.tupletId,
          });
          continue;
        }
        try {
          const options = tupletDisplayToVexflowOptions(tuplet);
          vexTuplets.push(
            new Tuplet(uniqueNotes, {
              numNotes: options.numNotes,
              notesOccupied: options.notesOccupied,
              bracketed: options.bracketed,
              ratioed: options.ratioed,
            })
          );
        } catch (error) {
          tupletDiagnostics.push({
            code: "TUPLET_RENDER_DURATION_INVALID",
            message:
              error instanceof Error
                ? error.message
                : `Tuplet ${tuplet.tupletId} could not be constructed`,
            voiceId: String(tuplet.voiceId),
            measureIndex: tuplet.measureIndex,
            tupletId: tuplet.tupletId,
          });
        }
      }

      const voice = new Voice(input.measureMeter);
      const total = tickablesBeatTotal(
        prepared.tickables,
        input.measureBeats,
        measureTuplets.filter(
          (tuplet) =>
            String(tuplet.voiceId) === String(prepared.voiceId) &&
            tuplet.measureIndex === prepared.measureIndex
        )
      );
      voice.setStrict(total >= input.measureBeats - 0.05);
      voice.addTickables(staveNotes);
      drawn.push({ voice, stave, prepared, staveNotes });
    }

    if (drawn.length === 0) {
      return {
        formatError: null,
        beamDiagnostics,
        tupletDiagnostics,
        articulationDiagnostics,
        tremoloDiagnostics,
        arpeggioDiagnostics,
        noteIdToStaveNote,
      };
    }

    const beams: Beam[] = [];
    const coveredByHigherPrecedence = new Set<string>();

    // 1. Explicit cross-staff beams (highest precedence).
    for (const group of input.crossStaffBeams ?? []) {
      try {
        const uniqueNotes: StaveNote[] = [];
        const seen = new Set<StaveNote>();
        for (const noteId of group.noteIds) {
          const staveNote = noteIdToStaveNote.get(noteId);
          if (!staveNote || seen.has(staveNote)) continue;
          seen.add(staveNote);
          uniqueNotes.push(staveNote);
        }
        if (uniqueNotes.length < 2) {
          beamDiagnostics.push({
            code: "CROSS_STAFF_BEAM_RENDER_UNSUPPORTED",
            message: `Beam group ${group.groupId} could not resolve two StaveNotes`,
            voiceId: String(group.voiceId),
            measureIndex: group.measureIndex,
          });
          continue;
        }

        if (group.stemDirection === "auto") {
          for (const staveNote of uniqueNotes) {
            const staffIndex = staveNoteToStaffIndex.get(staveNote) ?? 0;
            staveNote.setStemDirection(
              staffIndex === 0 ? Stem.DOWN : Stem.UP
            );
          }
        } else {
          for (const staveNote of uniqueNotes) {
            applyStemDirection(staveNote, group.stemDirection);
          }
        }

        beams.push(new Beam(uniqueNotes, false));
        for (const noteId of group.noteIds) {
          coveredByHigherPrecedence.add(noteId);
        }
      } catch (error) {
        beamDiagnostics.push({
          code: "CROSS_STAFF_BEAM_RENDER_UNSUPPORTED",
          message:
            error instanceof Error
              ? error.message
              : `Beam group ${group.groupId} could not be constructed`,
          voiceId: String(group.voiceId),
          measureIndex: group.measureIndex,
        });
      }
    }

    // 2. Explicit normal beam joins.
    // 3. Explicit breaks (collected for auto path).
    const breakBeforeNoteIds = new Set<string>();
    for (const override of input.beamOverrides ?? []) {
      if (override.mode === "break") {
        for (const noteId of override.noteIds) {
          if (!coveredByHigherPrecedence.has(noteId)) {
            breakBeforeNoteIds.add(noteId);
          }
        }
        continue;
      }

      try {
        const uniqueNotes: StaveNote[] = [];
        const seen = new Set<StaveNote>();
        for (const noteId of override.noteIds) {
          if (coveredByHigherPrecedence.has(noteId)) continue;
          const staveNote = noteIdToStaveNote.get(noteId);
          if (!staveNote || seen.has(staveNote)) continue;
          seen.add(staveNote);
          uniqueNotes.push(staveNote);
        }
        if (uniqueNotes.length < 2) {
          beamDiagnostics.push({
            code: "BEAM_RENDER_UNSUPPORTED",
            message: `Beam override ${override.overrideId} could not resolve two StaveNotes`,
            voiceId: String(override.voiceId),
            measureIndex: override.measureIndex,
            beamOverrideId: override.overrideId,
          });
          continue;
        }
        beams.push(new Beam(uniqueNotes, false));
        for (const noteId of override.noteIds) {
          coveredByHigherPrecedence.add(noteId);
        }
      } catch (error) {
        beamDiagnostics.push({
          code: "BEAM_RENDER_UNSUPPORTED",
          message:
            error instanceof Error
              ? error.message
              : `Beam override ${override.overrideId} could not be constructed`,
          voiceId: String(override.voiceId),
          measureIndex: override.measureIndex,
          beamOverrideId: override.overrideId,
        });
      }
    }

    // 4. Automatic meter-based beaming for remaining notes.
    for (const entry of drawn) {
      try {
        const autoBeams = createMeterBasedBeams(entry.staveNotes, {
          measureMeter: input.measureMeter,
          excludedNoteIds: coveredByHigherPrecedence,
          breakBeforeNoteIds,
          staveNoteToNoteIds,
        });
        beams.push(...autoBeams);
      } catch (error) {
        beamDiagnostics.push({
          code: "BEAM_RENDER_UNSUPPORTED",
          message:
            error instanceof Error
              ? error.message
              : "Automatic meter-based beaming failed",
          voiceId: String(entry.prepared.voiceId),
          measureIndex: entry.prepared.measureIndex,
        });
      }
    }

    const formatter = new Formatter();
    const vexVoices = drawn.map((entry) => entry.voice);
    formatter.joinVoices(vexVoices);
    formatter.format(vexVoices, input.formatWidth);
    for (const { voice, stave } of drawn) {
      voice.draw(input.ctx, stave);
    }
    for (const beam of beams) {
      try {
        beam.setContext(input.ctx).draw();
      } catch (error) {
        beamDiagnostics.push({
          code: "BEAM_RENDER_UNSUPPORTED",
          message:
            error instanceof Error
              ? error.message
              : "VexFlow could not draw beam",
          measureIndex: input.voices[0]?.measureIndex,
        });
      }
    }

    for (const tuplet of vexTuplets) {
      try {
        tuplet.setContext(input.ctx).draw();
      } catch (error) {
        tupletDiagnostics.push({
          code: "TUPLET_RENDER_DURATION_INVALID",
          message:
            error instanceof Error
              ? error.message
              : "VexFlow could not draw tuplet",
          measureIndex: input.voices[0]?.measureIndex,
        });
      }
    }

    if (betweenTremolos.length > 0) {
      const rawDiagnostics = drawBetweenEventTremolos({
        between: betweenTremolos,
        noteIdToStaveNote,
        ctx: input.ctx as unknown as Parameters<
          typeof drawBetweenEventTremolos
        >[0]["ctx"],
      });
      for (const diagnostic of rawDiagnostics) {
        tremoloDiagnostics.push({
          code: "TREMOLO_RENDER_UNSUPPORTED",
          message: diagnostic.message,
          tremoloId: diagnostic.markId,
          measureIndex: input.voices[0]?.measureIndex,
        });
      }
    }

    const spanningArpeggios = arpeggios.filter((mark) => mark.spansStaves);
    if (spanningArpeggios.length > 0) {
      const rawDiagnostics = drawPairedStaffArpeggios({
        prepared: spanningArpeggios,
        noteIdToStaveNote,
        ctx: input.ctx as unknown as Parameters<
          typeof drawPairedStaffArpeggios
        >[0]["ctx"],
      });
      for (const diagnostic of rawDiagnostics) {
        arpeggioDiagnostics.push({
          code: "ARPEGGIO_RENDER_TARGET_UNAVAILABLE",
          message: diagnostic.message,
          arpeggioId: diagnostic.markId,
          measureIndex: input.voices[0]?.measureIndex,
        });
      }
    }

    return {
      formatError: null,
      beamDiagnostics,
      tupletDiagnostics,
      articulationDiagnostics,
      tremoloDiagnostics,
      arpeggioDiagnostics,
      noteIdToStaveNote,
    };
  } catch (error) {
    return {
      formatError: {
        code: "VEXFLOW_MULTI_VOICE_FORMAT_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "VexFlow multi-voice formatting failed",
        measureIndex: input.voices[0]?.measureIndex,
        staffId: input.voices[0] ? String(input.voices[0].staffId) : undefined,
      },
      beamDiagnostics,
      tupletDiagnostics,
      articulationDiagnostics,
      tremoloDiagnostics,
      arpeggioDiagnostics,
      noteIdToStaveNote,
    };
  }
}

export type DrawPreparedTiesInput = {
  ties: readonly PreparedTieRelation[];
  noteIdToStaveNote: ReadonlyMap<string, StaveNote>;
  ctx: Parameters<StaveTie["setContext"]>[0];
};

/**
 * Draw explicit StaveTie curves for prepared ties.
 * Supports full, start, and end fragments when one endpoint is unmounted.
 */
export function drawPreparedTies(
  input: DrawPreparedTiesInput
): VoiceRenderDiagnostic[] {
  const diagnostics: VoiceRenderDiagnostic[] = [];
  const mounted = new Set(input.noteIdToStaveNote.keys());

  for (const tie of input.ties) {
    const { fragment, diagnostic } = segmentTieForMountedNotes(
      {
        id: tie.tieId as never,
        voiceId: tie.voiceId,
        fromNoteId: tie.fromNoteId as never,
        toNoteId: tie.toNoteId as never,
        placement: tie.placement,
      },
      mounted
    );

    if (diagnostic) {
      diagnostics.push({
        code: "TIE_RENDER_ENDPOINT_UNAVAILABLE",
        message: diagnostic.message,
        voiceId: String(tie.voiceId),
        tieId: tie.tieId,
      });
      continue;
    }
    if (!fragment) continue;

    const first =
      fragment.firstNoteId != null
        ? input.noteIdToStaveNote.get(fragment.firstNoteId)
        : undefined;
    const last =
      fragment.lastNoteId != null
        ? input.noteIdToStaveNote.get(fragment.lastNoteId)
        : undefined;

    if (fragment.kind === "full" && (!first || !last)) {
      diagnostics.push({
        code: "TIE_RENDER_ENDPOINT_UNAVAILABLE",
        message: `Tie ${tie.tieId} could not resolve both StaveNotes`,
        voiceId: String(tie.voiceId),
        tieId: tie.tieId,
      });
      continue;
    }
    if (fragment.kind === "start" && !first) {
      diagnostics.push({
        code: "TIE_RENDER_ENDPOINT_UNAVAILABLE",
        message: `Tie ${tie.tieId} start fragment missing StaveNote`,
        voiceId: String(tie.voiceId),
        tieId: tie.tieId,
      });
      continue;
    }
    if (fragment.kind === "end" && !last) {
      diagnostics.push({
        code: "TIE_RENDER_ENDPOINT_UNAVAILABLE",
        message: `Tie ${tie.tieId} end fragment missing StaveNote`,
        voiceId: String(tie.voiceId),
        tieId: tie.tieId,
      });
      continue;
    }

    try {
      const staveTie = new StaveTie({
        firstNote: first,
        lastNote: last,
        firstIndexes: [0],
        lastIndexes: [0],
      });
      const direction = tiePlacementToDirection(tie.placement);
      if (direction != null) {
        staveTie.setDirection(direction);
      }
      staveTie.setContext(input.ctx).draw();
    } catch (error) {
      diagnostics.push({
        code: "TIE_RENDER_ENDPOINT_UNAVAILABLE",
        message:
          error instanceof Error
            ? error.message
            : `Tie ${tie.tieId} could not be drawn`,
        voiceId: String(tie.voiceId),
        tieId: tie.tieId,
      });
    }
  }

  return diagnostics;
}

export type DrawPreparedSlursInput = {
  slurs: readonly PreparedSlurRelation[];
  noteIdToStaveNote: ReadonlyMap<string, StaveNote>;
  ctx: Parameters<Curve["setContext"]>[0];
};

/**
 * Draw explicit VexFlow Curve slurs for prepared relations.
 * Supports full, start, and end fragments when one endpoint is unmounted.
 * Does not store control-point coordinates on the canonical relation.
 */
export function drawPreparedSlurs(
  input: DrawPreparedSlursInput
): VoiceRenderDiagnostic[] {
  const diagnostics: VoiceRenderDiagnostic[] = [];
  const mounted = new Set(input.noteIdToStaveNote.keys());

  for (const slur of input.slurs) {
    const { fragment, diagnostic } = segmentSlurForMountedNotes(
      {
        id: slur.slurId as never,
        voiceId: slur.voiceId,
        startNoteId: slur.startNoteId as never,
        endNoteId: slur.endNoteId as never,
        placement: slur.placement,
      },
      mounted
    );

    if (diagnostic) {
      diagnostics.push({
        code: "SLUR_RENDER_FRAGMENT_UNAVAILABLE",
        message: diagnostic.message,
        voiceId: String(slur.voiceId),
        slurId: slur.slurId,
      });
      continue;
    }
    if (!fragment) continue;

    const first =
      fragment.firstNoteId != null
        ? input.noteIdToStaveNote.get(fragment.firstNoteId)
        : undefined;
    const last =
      fragment.lastNoteId != null
        ? input.noteIdToStaveNote.get(fragment.lastNoteId)
        : undefined;

    if (fragment.kind === "full" && (!first || !last)) {
      diagnostics.push({
        code: "SLUR_RENDER_FRAGMENT_UNAVAILABLE",
        message: `Slur ${slur.slurId} could not resolve both StaveNotes`,
        voiceId: String(slur.voiceId),
        slurId: slur.slurId,
      });
      continue;
    }
    if (fragment.kind === "start" && !first) {
      diagnostics.push({
        code: "SLUR_RENDER_FRAGMENT_UNAVAILABLE",
        message: `Slur ${slur.slurId} start fragment missing StaveNote`,
        voiceId: String(slur.voiceId),
        slurId: slur.slurId,
      });
      continue;
    }
    if (fragment.kind === "end" && !last) {
      diagnostics.push({
        code: "SLUR_RENDER_FRAGMENT_UNAVAILABLE",
        message: `Slur ${slur.slurId} end fragment missing StaveNote`,
        voiceId: String(slur.voiceId),
        slurId: slur.slurId,
      });
      continue;
    }

    try {
      const curveOptions = slurPlacementToCurveOptions(slur.placement);
      const curve = new Curve(first, last, curveOptions);
      curve.setContext(input.ctx).draw();
    } catch (error) {
      diagnostics.push({
        code: "SLUR_RENDER_FRAGMENT_UNAVAILABLE",
        message:
          error instanceof Error
            ? error.message
            : `Slur ${slur.slurId} could not be drawn`,
        voiceId: String(slur.voiceId),
        slurId: slur.slurId,
      });
    }
  }

  return diagnostics;
}

export type DrawPreparedGlissandosInput = {
  glissandos: readonly PreparedGlissandoMark[];
  noteIdToStaveNote: ReadonlyMap<string, StaveNote>;
  ctx: Parameters<Curve["setContext"]>[0];
  systemBounds?: { left: number; right: number };
};

/**
 * Draw explicit glissando / portamento lines for prepared relations.
 * Supports full, start, and end fragments when one endpoint is unmounted.
 */
export function drawPreparedGlissandos(
  input: DrawPreparedGlissandosInput
): VoiceRenderDiagnostic[] {
  const rawDiagnostics = drawGlissandoRelations({
    prepared: input.glissandos,
    noteIdToStaveNote: input.noteIdToStaveNote,
    ctx: input.ctx as unknown as Parameters<
      typeof drawGlissandoRelations
    >[0]["ctx"],
    systemBounds: input.systemBounds,
  });
  return rawDiagnostics.map((diagnostic) => ({
    code:
      diagnostic.code === "GLISSANDO_FRAGMENT_UNAVAILABLE"
        ? "GLISSANDO_FRAGMENT_UNAVAILABLE"
        : "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE",
    message: diagnostic.message,
    glissandoId: diagnostic.markId,
    noteId: diagnostic.noteId,
  }));
}
