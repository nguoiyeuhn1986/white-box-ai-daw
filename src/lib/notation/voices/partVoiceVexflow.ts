/**
 * Phase 2F.3C — VexFlow adapters for prepared multi-voice measures.
 */

import { Formatter, Stem, StaveNote, Voice, type Stave } from "vexflow";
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
  PreparedPartVoiceMeasure,
  VoiceRenderDiagnostic,
  VoiceRenderStemDirection,
} from "@/lib/notation/voices/partVoiceRenderTypes";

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
  stemDirection: VoiceRenderStemDirection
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
  return staveNote;
}

export function tickablesBeatTotal(
  tickables: readonly PartVoiceTickable[],
  measureBeats: number
): number {
  return tickables.reduce((sum, tickable) => {
    const beats = durationToBeats(tickable.duration, measureBeats);
    return sum + beats * (tickable.dotted ? 1.5 : 1);
  }, 0);
}

export type FormatPreparedMeasureVoicesInput = {
  voices: readonly PreparedPartVoiceMeasure[];
  staves: readonly Stave[];
  clefs: readonly NotationStaffClef[];
  measureMeter: string;
  measureBeats: number;
  formatWidth: number;
  ctx: Parameters<Voice["draw"]>[0];
};

/**
 * Format and draw one VexFlow Voice per prepared notation voice.
 * Simultaneous voices on the same stave are formatted together.
 */
export function formatAndDrawPreparedMeasureVoices(
  input: FormatPreparedMeasureVoicesInput
): VoiceRenderDiagnostic | null {
  if (input.voices.length === 0) return null;

  try {
    const drawn: { voice: Voice; stave: Stave }[] = [];

    for (const prepared of input.voices) {
      const stave = input.staves[prepared.staffIndex];
      const clef = input.clefs[prepared.staffIndex] ?? "treble";
      if (!stave) continue;
      if (prepared.tickables.length === 0) continue;

      const staveNotes = prepared.tickables.map((tickable) =>
        preparedTickableToStaveNote(tickable, clef, prepared.stemDirection)
      );
      const voice = new Voice(input.measureMeter);
      const total = tickablesBeatTotal(prepared.tickables, input.measureBeats);
      voice.setStrict(total >= input.measureBeats - 0.05);
      voice.addTickables(staveNotes);
      drawn.push({ voice, stave });
    }

    if (drawn.length === 0) return null;

    const formatter = new Formatter();
    const vexVoices = drawn.map((entry) => entry.voice);
    formatter.joinVoices(vexVoices);
    formatter.format(vexVoices, input.formatWidth);
    for (const { voice, stave } of drawn) {
      voice.draw(input.ctx, stave);
    }
    return null;
  } catch (error) {
    return {
      code: "VEXFLOW_MULTI_VOICE_FORMAT_ERROR",
      message:
        error instanceof Error
          ? error.message
          : "VexFlow multi-voice formatting failed",
      measureIndex: input.voices[0]?.measureIndex,
      staffId: input.voices[0] ? String(input.voices[0].staffId) : undefined,
    };
  }
}
