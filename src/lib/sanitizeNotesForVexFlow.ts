import {
  beatsToNotationDuration,
  durationToBeats,
  getMeasureCount,
  parseTimeSignature,
  quantizeBeat,
} from "@/lib/notationUtils";
import type { Note, NotationDuration, Tracks } from "@/types/music";

export const VISIBLE_INSTRUMENT_ALIASES: Record<string, string[]> = {
  Violin: ["violin", "violin1", "violin2"],
  Viola: ["viola"],
  Cello: ["cello"],
  Flute: ["flute", "piccolo"],
  Oboe: ["oboe"],
  Trumpet: ["trumpet", "trumpet2"],
  Timpani: ["timpani", "trống", "trong"],
};

export function noteMatchesVisibleInstrument(
  note: Note,
  instrumentName: string
): boolean {
  const inst = (note.instrument ?? "").toLowerCase();
  const target = instrumentName.toLowerCase();
  if (inst === target || inst.includes(target)) return true;
  const aliases = VISIBLE_INSTRUMENT_ALIASES[instrumentName] ?? [target];
  return aliases.some((alias) => inst === alias || inst.includes(alias));
}

export function collectTracksNotes(tracks: Tracks): Note[] {
  return (Object.keys(tracks) as (keyof Tracks)[]).flatMap((family) =>
    tracks[family]
  );
}

export function filterNotesByVisibleInstrument(
  notes: Note[],
  instrumentName: string
): Note[] {
  return notes.filter((n) => noteMatchesVisibleInstrument(n, instrumentName));
}

export type SanitizedTickable =
  | {
      kind: "note";
      pitch: string;
      pitches?: string[];
      duration: NotationDuration;
      dotted?: boolean;
      noteIds?: string[];
    }
  | {
      kind: "rest";
      duration: NotationDuration;
      dotted?: boolean;
      noteIds?: string[];
    };

export type SanitizedMeasure = {
  measureIndex: number;
  tickables: SanitizedTickable[];
  valid: boolean;
  error?: string;
};

export type SanitizedScore = {
  measures: SanitizedMeasure[];
  measureBeats: number;
  timeSignature: string;
  beats: number;
  beatValue: number;
};

const MIN_QUANTIZE_GRID = 0.25;

function tickableBeats(t: SanitizedTickable, measureBeats: number): number {
  let b = durationToBeats(t.duration, measureBeats);
  if (t.dotted) b *= 1.5;
  return b;
}

function restsForGap(gapBeats: number, measureBeats: number): NotationDuration[] {
  if (gapBeats >= measureBeats - 0.001) {
    return [beatsToNotationDuration(measureBeats, measureBeats)];
  }
  const rests: NotationDuration[] = [];
  let remaining = gapBeats;
  const order: NotationDuration[] = ["h", "q", "8", "16"];
  for (const dur of order) {
    const beats = durationToBeats(dur, measureBeats);
    while (remaining >= beats - 0.001) {
      rests.push(dur);
      remaining -= beats;
    }
  }
  return rests;
}

/** Quantize nốt quá ngắn (1/32 bị đè) → 1/16 hoặc 1/8 */
export function quantizeDurationBeats(
  rawBeats: number,
  measureBeats: number
): { beats: number; duration: NotationDuration } {
  let beats = rawBeats;
  if (beats < 0.25 - 0.001) {
    beats = beats < 0.125 - 0.001 ? 0.5 : 0.25;
  }
  const duration = beatsToNotationDuration(beats, measureBeats);
  return { beats: durationToBeats(duration, measureBeats), duration };
}

function noteRawBeats(note: Note, measureBeats: number): number {
  if (note.writtenDuration) {
    let b = durationToBeats(note.writtenDuration, measureBeats);
    if (note.dotted) b *= 1.5;
    return b;
  }
  return note.duration;
}

export function sanitizeMeasure(
  notes: Note[],
  measureIndex: number,
  measureBeats: number
): SanitizedMeasure {
  const start = measureIndex * measureBeats;
  const end = start + measureBeats;

  const inMeasure = notes
    .filter((n) => n.velocity > 0 && n.time >= start - 0.001 && n.time < end - 0.001)
    .sort((a, b) => a.time - b.time);

  if (inMeasure.length === 0) {
    return {
      measureIndex,
      tickables: [
        {
          kind: "rest",
          duration: beatsToNotationDuration(measureBeats, measureBeats),
        },
      ],
      valid: true,
    };
  }

  const tickables: SanitizedTickable[] = [];
  let relCursor = 0;

  const pushRests = (gap: number) => {
    if (gap < 0.0625) return;
    for (const dur of restsForGap(gap, measureBeats)) {
      tickables.push({ kind: "rest", duration: dur });
      relCursor += durationToBeats(dur, measureBeats);
    }
  };

  // Group same-onset notes into chords so articulations render once.
  const TIME_EPS = 0.001;
  let i = 0;
  while (i < inMeasure.length) {
    const head = inMeasure[i]!;
    const chord: Note[] = [head];
    let j = i + 1;
    while (
      j < inMeasure.length &&
      Math.abs(inMeasure[j]!.time - head.time) < TIME_EPS
    ) {
      chord.push(inMeasure[j]!);
      j += 1;
    }
    i = j;

    const primary = chord[0]!;
    const { beats: durBeats, duration: durNotation } = quantizeDurationBeats(
      noteRawBeats(primary, measureBeats),
      measureBeats
    );
    const dotted = primary.dotted ?? false;

    let relStart = quantizeBeat(primary.time - start, MIN_QUANTIZE_GRID);
    if (relStart < relCursor - 0.001) relStart = relCursor;
    if (relStart >= measureBeats - 0.001) break;

    if (relStart > relCursor + 0.001) {
      pushRests(relStart - relCursor);
    }
    if (relCursor >= measureBeats - 0.001) break;

    if (relCursor + durBeats > measureBeats + 0.001) break;

    const sorted = [...chord].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const pitches = sorted.map((note) => note.pitch);
    tickables.push({
      kind: "note",
      pitch: pitches[0]!,
      pitches: pitches.length > 1 ? pitches : undefined,
      duration: durNotation,
      dotted,
      noteIds: sorted.map((note) => note.id),
    });
    relCursor += durBeats;
  }

  if (relCursor < measureBeats - 0.001) {
    pushRests(measureBeats - relCursor);
  }

  const total = tickables.reduce((sum, t) => sum + tickableBeats(t, measureBeats), 0);
  const valid = Math.abs(total - measureBeats) < 0.06 && tickables.length > 0;

  return {
    measureIndex,
    tickables,
    valid,
    error: valid ? undefined : `Tổng phách ${total.toFixed(2)}/${measureBeats}`,
  };
}

/**
 * Chuẩn hóa nốt MIDI → VexFlow: nhóm theo ô nhịp, quantize, thêm lặng cho đủ phách.
 */
export function sanitizeNotesForVexFlow(
  notes: Note[],
  timeSignature: string
): SanitizedScore {
  const { beats, beatValue, measureBeats } = parseTimeSignature(timeSignature);
  const pitched = notes.filter((n) => n.velocity > 0);
  const measureCount = pitched.length === 0 ? 1 : getMeasureCount(pitched, measureBeats, 1);

  const measures: SanitizedMeasure[] = [];
  for (let m = 0; m < measureCount; m++) {
    measures.push(sanitizeMeasure(notes, m, measureBeats));
  }

  return { measures, measureBeats, timeSignature, beats, beatValue };
}

export function sliceMeasuresPage(
  score: SanitizedScore,
  page: number,
  barsPerPage: number
): SanitizedMeasure[] {
  const start = page * barsPerPage;
  return score.measures.slice(start, start + barsPerPage);
}

export function totalScorePages(measureCount: number, barsPerPage: number): number {
  return Math.max(1, Math.ceil(measureCount / barsPerPage));
}
