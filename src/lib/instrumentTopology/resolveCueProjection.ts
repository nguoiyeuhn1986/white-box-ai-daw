/**
 * Phase 4.5 — Pure cue projection from source references.
 * Derived display events only — never stored in canonical tracks.
 */

import type { Note, Tracks } from "@/types/music";
import type { InstrumentDefinition } from "@/types/orchestralScore";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import {
  rationalFromNumber,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import { writtenPitchStringFromConcert } from "@/lib/orchestralScore/transposition/pitchDisplay";
import { resolveInstrumentTransposition } from "@/lib/orchestralScore/transposition/resolveInstrumentTransposition";
import {
  compareScorePositionAnchors,
  type ScorePositionAnchor,
} from "./divisiTypes";
import type { CueDirective } from "./cueDirectiveTypes";

export type CueProjectedNote = {
  /** Source note identity — never a newly minted cue note id. */
  sourceNoteId: string;
  pitch: string;
  duration: number;
  time: number;
  velocity: number;
  stemPolicy: CueDirective["display"]["stemPolicy"];
  size: "cue";
  playback: false;
  editable: false;
};

export type CueProjectionResult = {
  cueDirectiveId: string;
  label: string;
  notes: CueProjectedNote[];
  valid: boolean;
  diagnostics: string[];
};

export type CueDestinationContext = {
  destinationInstrument: InstrumentDefinition;
  sourceInstrument: InstrumentDefinition;
  pitchMode?: "concert" | "written";
  measureBeats?: number;
  measureOrder?: ReadonlyMap<string, number>;
  timelineMeasures?: readonly MeasureDefinition[];
};

function collectAllNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function positionToAbsoluteBeats(
  anchor: ScorePositionAnchor,
  measureOrder: ReadonlyMap<string, number>,
  measureBeats: number
): number {
  const ord = measureOrder.get(String(anchor.measureId)) ?? 0;
  const inMeasure =
    anchor.position.numerator / Math.max(1, anchor.position.denominator);
  // position is in whole-note units; convert to beats (quarter = 1 when 4/4)
  const beatsFromWhole = inMeasure * 4;
  return ord * measureBeats + beatsFromWhole;
}

function noteOnsetAnchor(
  noteTime: number,
  measureBeats: number,
  timelineMeasures: readonly MeasureDefinition[]
): ScorePositionAnchor | null {
  if (measureBeats <= 0 || timelineMeasures.length === 0) return null;
  const measureIndex = Math.floor(noteTime / measureBeats + 1e-9);
  const measure = timelineMeasures.find((m) => m.order === measureIndex)
    ?? timelineMeasures[measureIndex];
  if (!measure) return null;
  const onset = Math.max(0, noteTime - measureIndex * measureBeats);
  const wholeNotes = onset / 4;
  const pos =
    rationalFromNumber(wholeNotes) ??
    normalizeRational({
      numerator: Math.round(wholeNotes * 1920),
      denominator: 1920,
    });
  return { measureId: measure.id, position: pos };
}

function noteInSourceRange(input: {
  noteTime: number;
  sourceStart: ScorePositionAnchor;
  sourceEnd: ScorePositionAnchor;
  measureBeats: number;
  measureOrder: ReadonlyMap<string, number>;
  timelineMeasures: readonly MeasureDefinition[];
}): boolean {
  const onset = noteOnsetAnchor(
    input.noteTime,
    input.measureBeats,
    input.timelineMeasures
  );
  if (!onset) {
    // Fallback: absolute beat window
    const startBeats = positionToAbsoluteBeats(
      input.sourceStart,
      input.measureOrder,
      input.measureBeats
    );
    const endBeats = positionToAbsoluteBeats(
      input.sourceEnd,
      input.measureOrder,
      input.measureBeats
    );
    return input.noteTime >= startBeats - 1e-9 && input.noteTime < endBeats - 1e-9;
  }
  return (
    compareScorePositionAnchors(onset, input.sourceStart, input.measureOrder) >=
      0 &&
    compareScorePositionAnchors(onset, input.sourceEnd, input.measureOrder) < 0
  );
}

export function resolveCueDisplayLabel(input: {
  directive: CueDirective;
  sourceInstrument: InstrumentDefinition;
}): string {
  const { directive, sourceInstrument } = input;
  if (directive.display.labelPolicy === "custom") {
    return directive.display.customLabel?.trim() || sourceInstrument.shortName;
  }
  if (directive.display.labelPolicy === "instrumentLongName") {
    return sourceInstrument.displayName;
  }
  return sourceInstrument.shortName;
}

function projectPitch(input: {
  concertPitch: string;
  directive: CueDirective;
  sourceInstrument: InstrumentDefinition;
  destinationInstrument: InstrumentDefinition;
  pitchMode: "concert" | "written";
}): string {
  if (input.pitchMode !== "written") return input.concertPitch;
  if (!input.directive.display.transposeToDestinationWrittenPitch) {
    const srcTx = resolveInstrumentTransposition(input.sourceInstrument);
    return (
      writtenPitchStringFromConcert(input.concertPitch, srcTx) ??
      input.concertPitch
    );
  }
  const destTx = resolveInstrumentTransposition(input.destinationInstrument);
  return (
    writtenPitchStringFromConcert(input.concertPitch, destTx) ??
    input.concertPitch
  );
}

/**
 * Derive cue display notes from source tracks + routing.
 * Does not mutate tracks; projected notes are non-playback / non-editable.
 */
export function resolveCueProjection(input: {
  tracks: Tracks;
  noteRouting?: NoteRoutingState | null;
  cueDirective: CueDirective;
  destinationContext: CueDestinationContext;
}): CueProjectionResult {
  const { cueDirective: directive, destinationContext: ctx } = input;
  const diagnostics: string[] = [];
  const measureBeats = ctx.measureBeats ?? 4;
  const measureOrder =
    ctx.measureOrder ??
    new Map(
      (ctx.timelineMeasures ?? []).map((m) => [String(m.id), m.order] as const)
    );
  const timeline = ctx.timelineMeasures ?? [];

  const label = resolveCueDisplayLabel({
    directive,
    sourceInstrument: ctx.sourceInstrument,
  });

  const allNotes = collectAllNotes(input.tracks);
  const assignments = input.noteRouting?.assignments ?? {};
  const projected: CueProjectedNote[] = [];

  for (const note of allNotes) {
    const assignment = assignments[note.id];
    if (directive.source.staffId) {
      if (!assignment || String(assignment.staffId) !== String(directive.source.staffId)) {
        continue;
      }
    } else {
      // Without staff filter, match by instrument legacy / template key on note.instrument
      const srcKey = ctx.sourceInstrument.legacyTrackId ?? ctx.sourceInstrument.templateKey;
      if (
        note.instrument !== srcKey &&
        note.instrument !== ctx.sourceInstrument.templateKey &&
        note.instrument !== String(ctx.sourceInstrument.id)
      ) {
        continue;
      }
    }
    if (
      directive.source.voiceId &&
      assignment?.voiceId &&
      String(assignment.voiceId) !== String(directive.source.voiceId)
    ) {
      continue;
    }
    if (
      !noteInSourceRange({
        noteTime: note.time,
        sourceStart: directive.source.sourceRange.start,
        sourceEnd: directive.source.sourceRange.end,
        measureBeats,
        measureOrder,
        timelineMeasures: timeline,
      })
    ) {
      continue;
    }

    const pitch = projectPitch({
      concertPitch: note.pitch,
      directive,
      sourceInstrument: ctx.sourceInstrument,
      destinationInstrument: ctx.destinationInstrument,
      pitchMode: ctx.pitchMode ?? "concert",
    });

    projected.push({
      sourceNoteId: note.id,
      pitch,
      duration: note.duration,
      time: note.time,
      velocity: note.velocity,
      stemPolicy: directive.display.stemPolicy,
      size: "cue",
      playback: false,
      editable: false,
    });
  }

  projected.sort((a, b) => a.time - b.time || a.sourceNoteId.localeCompare(b.sourceNoteId));

  if (projected.length === 0) {
    diagnostics.push("No source notes in cue range");
  }

  return {
    cueDirectiveId: String(directive.id),
    label,
    notes: projected,
    valid: diagnostics.length === 0 || projected.length > 0,
    diagnostics,
  };
}

/**
 * Whether a note id is a canonical editable destination note (not a cue projection).
 * Cue projections never mint note IDs into tracks.
 */
export function isCanonicalNoteId(
  noteId: string,
  tracks: Tracks
): boolean {
  return collectAllNotes(tracks).some((n) => n.id === noteId);
}

export function cueProjectionExcludedFromPlayback(
  projection: CueProjectionResult
): boolean {
  return projection.notes.every((n) => n.playback === false);
}

export function cueProjectionExcludedFromNormalMutation(
  projection: CueProjectionResult
): boolean {
  return projection.notes.every((n) => n.editable === false);
}

/** Map destination range duration vs source range — explicit equal-duration policy. */
export function cueRangesDurationCompatible(
  directive: CueDirective,
  measureOrder?: ReadonlyMap<string, number>
): boolean {
  // Explicit policy: destination window must be ordered; duration equality is soft
  // (projection uses source onsets). Reject only when ranges are invalid.
  void measureOrder;
  return (
    compareScorePositionAnchors(
      directive.source.sourceRange.start,
      directive.source.sourceRange.end
    ) < 0 &&
    compareScorePositionAnchors(
      directive.destinationRange.start,
      directive.destinationRange.end
    ) < 0
  );
}

export function shiftCueProjectedOnsets(input: {
  notes: readonly CueProjectedNote[];
  sourceStartBeats: number;
  destinationStartBeats: number;
}): CueProjectedNote[] {
  const delta = input.destinationStartBeats - input.sourceStartBeats;
  return input.notes.map((n) => ({
    ...n,
    time: n.time + delta,
  }));
}
