import { Formatter, Stave, StaveNote, Voice } from "vexflow";
import type { Note } from "@/types/music";
import {
  clampPitchForClef,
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

function restKeyForClef(clef: ClefType): string {
  if (clef === "bass") return "d/3";
  if (clef === "alto") return "c/4";
  return "b/4";
}

function tickableToStaveNote(tickable: SanitizedTickable, clef: ClefType): StaveNote {
  const vfClef = vexflowClef(clef);
  const clampClef = vfClef === "bass" ? "bass" : "treble";
  if (tickable.kind === "rest") {
    return new StaveNote({
      keys: [restKeyForClef(clef)],
      duration: durationToVex(tickable.duration, true, tickable.dotted),
    });
  }
  const pitch = clampPitchForClef(tickable.pitch, clampClef);
  return new StaveNote({
    keys: [noteToVexKey(pitch)],
    duration: durationToVex(tickable.duration, false, tickable.dotted),
    clef: vfClef,
  });
}

export function drawMeasureNotesOnStave(input: {
  notes: Note[];
  measureIndex: number;
  timeSignature: string;
  clef: ClefType;
  stave: Stave;
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>;
  formatWidth: number;
}): OrchestralRenderDiagnostic | null {
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const sanitized = sanitizeMeasure(input.notes, input.measureIndex, measureBeats);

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

  try {
    const staveNotes = sanitized.tickables.map((tickable) =>
      tickableToStaveNote(tickable, input.clef)
    );
    const voice = new Voice(input.timeSignature);
    voice.setStrict(sanitized.valid);
    voice.addTickables(staveNotes);
    new Formatter().joinVoices([voice]).format([voice], input.formatWidth);
    voice.draw(input.ctx, input.stave);
  } catch (error) {
    return createOrchestralDiagnostic(
      "VEXFLOW_FORMAT_ERROR",
      error instanceof Error ? error.message : "VexFlow formatting failed",
      [`measureIndex=${input.measureIndex}`]
    );
  }

  return null;
}

export function formatWidthForStave(stave: Stave): number {
  return stave.width - (stave.getNoteStartX() - stave.getX()) - 10;
}
