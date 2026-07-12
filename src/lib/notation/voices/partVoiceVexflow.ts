/**
 * Phase 2F.3C/F — VexFlow adapters for prepared multi-voice measures
 * and explicit cross-staff beam groups.
 */

import { Beam, Formatter, Stem, StaveNote, Voice, type Stave } from "vexflow";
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
  /** Explicit beam groups for this measure only — never inferred. */
  crossStaffBeams?: readonly PreparedCrossStaffBeam[];
};

export type FormatPreparedMeasureVoicesResult = {
  formatError: VoiceRenderDiagnostic | null;
  beamDiagnostics: VoiceRenderDiagnostic[];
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
  if (input.voices.length === 0) {
    return { formatError: null, beamDiagnostics };
  }

  try {
    const drawn: { voice: Voice; stave: Stave; prepared: PreparedPartVoiceMeasure }[] =
      [];
    const noteIdToStaveNote = new Map<string, StaveNote>();
    const staveNoteToStaffIndex = new Map<StaveNote, number>();

    for (const prepared of input.voices) {
      const stave = input.staves[prepared.staffIndex];
      const clef = input.clefs[prepared.staffIndex] ?? "treble";
      if (!stave) continue;
      if (prepared.tickables.length === 0) continue;

      const staveNotes = prepared.tickables.map((tickable) => {
        const staveNote = preparedTickableToStaveNote(
          tickable,
          clef,
          prepared.stemDirection
        );
        if (tickable.kind === "note") {
          for (const noteId of tickable.noteIds) {
            noteIdToStaveNote.set(noteId, staveNote);
          }
          staveNoteToStaffIndex.set(staveNote, prepared.staffIndex);
        }
        return staveNote;
      });
      const voice = new Voice(input.measureMeter);
      const total = tickablesBeatTotal(prepared.tickables, input.measureBeats);
      voice.setStrict(total >= input.measureBeats - 0.05);
      voice.addTickables(staveNotes);
      drawn.push({ voice, stave, prepared });
    }

    if (drawn.length === 0) {
      return { formatError: null, beamDiagnostics };
    }

    const beams: Beam[] = [];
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

        // Conventional cross-staff stems when group stem is auto:
        // upper-display → down, lower-display → up.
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
          code: "CROSS_STAFF_BEAM_RENDER_UNSUPPORTED",
          message:
            error instanceof Error
              ? error.message
              : "VexFlow could not draw cross-staff beam",
          measureIndex: input.voices[0]?.measureIndex,
        });
      }
    }

    return { formatError: null, beamDiagnostics };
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
    };
  }
}
