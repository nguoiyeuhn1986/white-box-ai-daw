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
  measureBeats: number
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
  const pitch = clampPitchForClef(tickable.pitch, clampClef);
  return new StaveNote({
    keys: [noteToVexKey(pitch)],
    duration: vexDuration,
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
      tickableToStaveNote(tickable, input.clef, measureBeats)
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
