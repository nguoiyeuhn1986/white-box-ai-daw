import { parsePitch, midiToPitch } from "@/lib/pitchUtils";
import {
  resolveStaffClefForPartNote,
  type LegacyPartStaffLayout,
  type PartNoteRoutingContext,
} from "@/lib/notation/legacyPartStaffLayout";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type { Note, NotationDuration, NotationStaffClef as NoteStaffClef, Tracks } from "@/types/music";
import type { StaffId } from "@/types/orchestralScore";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";

export const STAVE_WIDTH = 170;
export type NotationStaffClef = NoteStaffClef;
/** Khoảng tối thiểu giữa các đầu nốt khi format (tránh chồng ngang) */
export const MIN_NOTE_HEAD_PX = 12;
export const STAVE_MARGIN_PX = 36;

export function parseTimeSignature(sig: string): {
  beats: number;
  beatValue: number;
  measureBeats: number;
} {
  const [beats, beatValue] = sig.split("/").map(Number);
  const b = beats || 4;
  const bv = beatValue || 4;
  return { beats: b, beatValue: bv, measureBeats: (b * 4) / bv };
}

/** Phách chuẩn theo nốt đen (q=1), không phụ thuộc nhịp — nốt tròn = cả ô */
const STANDARD_DURATION_BEATS: Record<NotationDuration, number> = {
  w: 4,
  h: 2,
  q: 1,
  "8": 0.5,
  "16": 0.25,
  "32": 0.125,
};

export function durationToBeats(d: NotationDuration, measureBeats = 4): number {
  if (d === "w") return measureBeats;
  return STANDARD_DURATION_BEATS[d] ?? 1;
}

export function beatsToNotationDuration(beats: number, measureBeats = 4): NotationDuration {
  if (beats >= measureBeats - 0.001) return "w";
  if (beats >= 2 - 0.001) return "h";
  if (beats >= 1 - 0.001) return "q";
  if (beats >= 0.5 - 0.001) return "8";
  if (beats >= 0.25 - 0.001) return "16";
  return "32";
}

/** Số nốt tối đa trong một ô theo nhịp và trường độ */
export function maxNotesPerMeasure(
  measureBeats: number,
  duration: NotationDuration,
  dotted = false
): number {
  let noteBeats = durationToBeats(duration, measureBeats);
  if (dotted) noteBeats *= 1.5;
  if (noteBeats < 0.001) return 0;
  return Math.floor((measureBeats + 0.001) / noteBeats);
}

const DURATION_LABEL_VI: Record<NotationDuration, string> = {
  w: "nốt tròn",
  h: "nốt trắng",
  q: "nốt đen",
  "8": "móc đơn",
  "16": "móc kép",
  "32": "móc tam",
};

/** Mô tả sức chứa ô nhịp, vd. "2/4 • tối đa 2 nốt đen/ô" */
export function describeMeasureCapacity(
  timeSignature: string,
  duration: NotationDuration,
  dotted = false
): string {
  const { measureBeats } = parseTimeSignature(timeSignature);
  const max = maxNotesPerMeasure(measureBeats, duration, dotted);
  const label = DURATION_LABEL_VI[duration];
  return `${timeSignature} • tối đa ${max} ${label}/khuông/ô (${measureBeats} phách)`;
}

export function quantizeGridForDuration(
  duration: NotationDuration,
  measureBeats: number,
  dotted = false
): number {
  let grid = durationToBeats(duration, measureBeats);
  if (dotted) grid *= 1.5;
  return Math.max(0.125, grid);
}

export function quantizeBeatToDuration(
  beat: number,
  duration: NotationDuration,
  measureBeats: number,
  dotted = false
): number {
  const grid = quantizeGridForDuration(duration, measureBeats, dotted);
  const q = Math.round(beat / grid) * grid;
  return Math.round(q * 1000) / 1000;
}

export function noteToVexKey(pitch: string): string {
  const midi = parsePitch(pitch);
  const names = ["c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"];
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${names[pc]}/${octave}`;
}

export function durationToVex(
  duration: NotationDuration,
  isRest = false,
  dotted = false
): string {
  const base = isRest ? "r" : "";
  return dotted ? `${duration}d${base}` : `${duration}${base}`;
}

export function getMeasureCount(notes: Note[], measureBeats: number, min = 4): number {
  if (notes.length === 0) return min;
  const maxBeat = Math.max(
    ...notes.map((n) => n.time + noteNotatedDurationBeats(n, measureBeats))
  );
  return Math.max(min, Math.ceil(maxBeat / measureBeats));
}

/** Tính phách tiếp theo trong ô sau khi xếp tuần tự (xử lý nốt cùng phách) */
function sequentialCursorInMeasure(
  inMeasureNotes: Note[],
  measureStart: number,
  measureBeats: number
): number {
  const grid = 0.25;
  const sorted = [...inMeasureNotes].sort((a, b) => a.time - b.time);
  let cursor = measureStart;

  for (const n of sorted) {
    const dur = noteNotatedDurationBeats(n, measureBeats);
    let t = measureStart + quantizeBeat(n.time - measureStart, grid);
    if (t < cursor - 0.001) {
      t = measureStart + quantizeBeat(cursor - measureStart, grid);
    }
    cursor = Math.max(cursor, t + dur);
  }

  return cursor;
}

export function measureHasNotationOverflow(
  notes: Note[],
  measure: number,
  measureBeats: number
): boolean {
  const start = measure * measureBeats;
  const pitched = notesInMeasure(notes, measure, measureBeats).filter((n) => n.velocity > 0);
  if (pitched.length === 0) return false;

  for (const clef of ["treble", "bass"] as const) {
    const voice = pitched.filter((n) => noteStaffClef(n) === clef);
    if (voice.length === 0) continue;

    const rhythmicLoad = voice.reduce(
      (sum, n) => sum + noteNotatedDurationBeats(n, measureBeats),
      0
    );
    if (rhythmicLoad > measureBeats + 0.001) return true;

    const seen = new Set<string>();
    for (const n of voice) {
      const key = String(quantizeBeat(n.time - start, 0.25));
      if (seen.has(key)) return true;
      seen.add(key);
    }

    const cursor = sequentialCursorInMeasure(voice, start, measureBeats);
    if (cursor - start > measureBeats + 0.001) return true;
  }

  return false;
}

export function measureHasValidStoredLayout(
  notes: Note[],
  measure: number,
  measureBeats: number
): boolean {
  if (measureHasNotationOverflow(notes, measure, measureBeats)) return false;

  const pitched = notesInMeasure(notes, measure, measureBeats).filter((n) => n.velocity > 0);
  for (const clef of ["treble", "bass"] as const) {
    const voice = pitched
      .filter((n) => noteStaffClef(n) === clef)
      .sort((a, b) => a.time - b.time);
    for (let i = 0; i < voice.length; i++) {
      for (let j = i + 1; j < voice.length; j++) {
        const a = voice[i];
        const b = voice[j];
        const aEnd = a.time + noteNotatedDurationBeats(a, measureBeats);
        const bEnd = b.time + noteNotatedDurationBeats(b, measureBeats);
        if (a.time < bEnd - 0.001 && b.time < aEnd - 0.001) return false;
      }
    }
  }
  return true;
}

function measureExceedsPackedDensity(
  notes: Note[],
  measure: number,
  measureBeats: number
): boolean {
  const maxEighths = maxNotesPerMeasure(measureBeats, "8");
  for (const clef of ["treble", "bass"] as const) {
    const packed = layoutVoicePackedForMeasure(notes, measure, measureBeats, clef);
    if (packed.length > maxEighths) return true;
  }
  return false;
}

export function trackNeedsNotationRepair(notes: Note[], measureBeats: number): boolean {
  const count = getMeasureCount(notes, measureBeats, 1);
  for (let m = 0; m < count; m++) {
    if (measureHasNotationOverflow(notes, m, measureBeats)) return true;
    if (measureExceedsPackedDensity(notes, m, measureBeats)) return true;
  }
  return false;
}

export function getDisplayNotationNotes(notes: Note[], measureBeats: number): Note[] {
  if (notes.filter((n) => n.velocity > 0).length === 0) return notes;
  if (!trackNeedsNotationRepair(notes, measureBeats)) return notes;
  return repairSequentialGrandStaff(notes, measureBeats);
}

export function notesEqualForNotation(a: Note[], b: Note[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const na = a[i];
    const nb = b[i];
    if (na.id !== nb.id) return false;
    if (Math.abs(na.time - nb.time) > 0.001) return false;
    if (Math.abs(na.duration - nb.duration) > 0.001) return false;
  }
  return true;
}

/**
 * Gán lại phách tuần tự — mỗi khuông (Sol/Fa) độc lập, tối đa measureBeats phách/ô.
 */
export function repairSequentialGrandStaff(notes: Note[], measureBeats: number): Note[] {
  const timeById = new Map<string, number>();

  for (const clef of ["treble", "bass"] as const) {
    const pitched = notes
      .map((n, index) => ({ n, index }))
      .filter(({ n }) => n.velocity > 0 && noteStaffClef(n) === clef)
      .sort((a, b) => {
        const td = a.n.time - b.n.time;
        if (Math.abs(td) > 0.001) return td;
        return a.index - b.index;
      });

    let cursor = 0;
    for (const { n } of pitched) {
      const dur = noteNotatedDurationBeats(n, measureBeats);
      const measureStart = Math.floor(cursor / measureBeats) * measureBeats;
      const rel = cursor - measureStart;

      if (rel + dur > measureBeats + 0.001) {
        cursor = measureStart + measureBeats;
      }

      timeById.set(n.id, cursor);
      cursor += dur;
    }
  }

  if (timeById.size === 0) return notes;

  return notes.map((n) => {
    if (!timeById.has(n.id)) return n;
    const dur = noteNotatedDurationBeats(n, measureBeats);
    return { ...n, time: timeById.get(n.id)!, duration: dur };
  });
}

/** Reflow one Current Part voice without creating a second grand-staff voice. */
export function repairSequentialSingleStaff(
  notes: Note[],
  measureBeats: number,
  instrumentId: string
): Note[] {
  const timeById = new Map<string, number>();
  const pitched = notes
    .map((note, index) => ({ note, index }))
    .filter(({ note }) => note.velocity > 0 && note.instrument === instrumentId)
    .sort((a, b) => a.note.time - b.note.time || a.index - b.index);
  let cursor = 0;
  for (const { note } of pitched) {
    const duration = noteNotatedDurationBeats(note, measureBeats);
    const measureStart = Math.floor(cursor / measureBeats) * measureBeats;
    if (cursor - measureStart + duration > measureBeats + 0.001) {
      cursor = measureStart + measureBeats;
    }
    timeById.set(note.id, cursor);
    cursor += duration;
  }
  return notes.map((note) =>
    timeById.has(note.id)
      ? { ...note, time: timeById.get(note.id)!, duration: noteNotatedDurationBeats(note, measureBeats) }
      : note
  );
}

/** Xếp nốt liền nhau trong một khuông — không chồng, tối đa measureBeats phách */
export function layoutVoicePackedForMeasure(
  notes: Note[],
  measure: number,
  measureBeats: number,
  clef: NotationStaffClef
): Note[] {
  const start = measure * measureBeats;
  const voiceNotes = notesInMeasure(notes, measure, measureBeats)
    .filter((n) => n.velocity > 0 && noteStaffClef(n) === clef)
    .map((n, i) => ({ n, i }))
    .sort((a, b) => {
      const td = a.n.time - b.n.time;
      if (Math.abs(td) > 0.001) return td;
      return a.i - b.i;
    });

  const laid: Note[] = [];
  let rel = 0;

  for (const { n } of voiceNotes) {
    const dur = noteNotatedDurationBeats(n, measureBeats);
    if (rel + dur > measureBeats + 0.001) break;
    laid.push({ ...n, time: start + rel, duration: dur });
    rel += dur;
  }

  return laid;
}

/**
 * Layout khuông đôi — Sol và Fa mỗi khuông tối đa measureBeats phách (vd. 8 móc đơn/ô 4/4).
 */
export function layoutGrandStaffForMeasure(
  notes: Note[],
  measure: number,
  measureBeats: number
): { treble: Note[]; bass: Note[] } {
  return {
    treble: layoutVoicePackedForMeasure(notes, measure, measureBeats, "treble"),
    bass: layoutVoicePackedForMeasure(notes, measure, measureBeats, "bass"),
  };
}

export function layoutMeasureForRender(
  notes: Note[],
  measure: number,
  measureBeats: number
): { treble: Note[]; bass: Note[] } {
  return layoutGrandStaffForMeasure(notes, measure, measureBeats);
}

/**
 * Xếp tuần tự toàn bộ track theo khuông — không phụ thuộc time gốc (tránh chồng ô).
 */
export function layoutScoreVoicesForRender(
  notes: Note[],
  measureBeats: number,
  minMeasures = 8
): { treble: Note[][]; bass: Note[][]; measureCount: number } {
  const measureCount = getMeasureCount(notes, measureBeats, minMeasures);
  const treble: Note[][] = Array.from({ length: measureCount }, () => []);
  const bass: Note[][] = Array.from({ length: measureCount }, () => []);

  for (const clef of ["treble", "bass"] as const) {
    const pitched = notes
      .map((n, index) => ({ n, index }))
      .filter(({ n }) => n.velocity > 0 && noteStaffClef(n) === clef)
      .sort((a, b) => {
        const td = a.n.time - b.n.time;
        if (Math.abs(td) > 0.001) return td;
        return a.index - b.index;
      });

    let cursor = 0;
    for (const { n } of pitched) {
      const dur = noteNotatedDurationBeats(n, measureBeats);
      const measureStart = Math.floor(cursor / measureBeats) * measureBeats;
      const rel = cursor - measureStart;

      if (rel + dur > measureBeats + 0.001) {
        cursor = measureStart + measureBeats;
      }

      const measure = Math.floor(cursor / measureBeats);
      const placed = { ...n, time: cursor, duration: dur };
      (clef === "treble" ? treble : bass)[measure].push(placed);
      cursor += dur;
    }
  }

  return { treble, bass, measureCount };
}

/** Layout Current Part against its instrument-template staff configuration. */
export function layoutScoreVoicesForPart(
  notes: Note[],
  measureBeats: number,
  partLayout: LegacyPartStaffLayout,
  minMeasures = 8,
  routingContext?: PartNoteRoutingContext | null
): { byStaff: Note[][][]; measureCount: number } {
  let measureCount = getMeasureCount(notes, measureBeats, minMeasures);
  const byStaff = partLayout.staves.map(() =>
    Array.from({ length: measureCount }, () => [] as Note[])
  );
  const ensureMeasure = (measure: number) => {
    while (measure >= measureCount) {
      for (const staff of byStaff) staff.push([]);
      measureCount++;
    }
  };

  const placeSequentially = (voice: Note[], staffIndex: number, clef: NotationStaffClef) => {
    let cursor = 0;
    for (const note of voice) {
      const duration = noteNotatedDurationBeats(note, measureBeats);
      const measureStart = Math.floor(cursor / measureBeats) * measureBeats;
      if (cursor - measureStart + duration > measureBeats + 0.001) {
        cursor = measureStart + measureBeats;
      }
      const measure = Math.floor(cursor / measureBeats);
      ensureMeasure(measure);
      byStaff[staffIndex]![measure]!.push({
        ...note,
        time: cursor,
        duration,
        staffClef: clef,
      });
      cursor += duration;
    }
  };

  const pitched = notes
    .map((note, index) => ({ note, index }))
    .filter(({ note }) => note.velocity > 0)
    .sort((a, b) => a.note.time - b.note.time || a.index - b.index);

  if (partLayout.isPaired) {
    const treble = pitched
      .filter(
        ({ note }) =>
          resolveStaffClefForPartNote(note, partLayout, routingContext) === "treble"
      )
      .map(({ note }) => note);
    const bass = pitched
      .filter(
        ({ note }) =>
          resolveStaffClefForPartNote(note, partLayout, routingContext) === "bass"
      )
      .map(({ note }) => note);
    placeSequentially(treble, 0, "treble");
    placeSequentially(bass, 1, "bass");
  } else {
    const clef = partLayout.staves[0]?.clef ?? "treble";
    placeSequentially(
      pitched.map(({ note }) => note),
      0,
      clef
    );
  }

  return { byStaff, measureCount };
}

export function measureStaveWidthForTickables(tickableCount: number): number {
  if (tickableCount <= 0) return STAVE_WIDTH;
  const content = Math.max(
    STAVE_WIDTH - STAVE_MARGIN_PX,
    tickableCount * MIN_NOTE_HEAD_PX
  );
  return content + STAVE_MARGIN_PX;
}

export function measureStaveWidthsForScore(
  trebleByMeasure: Note[][],
  bassByMeasure: Note[][],
  measureBeats: number
): number[] {
  const count = Math.max(trebleByMeasure.length, bassByMeasure.length, 1);
  return Array.from({ length: count }, (_, m) => {
    const measureStart = m * measureBeats;
    const trebleSpecs = buildMeasureStaveNotes(
      trebleByMeasure[m] ?? [],
      measureStart,
      measureBeats
    );
    const bassSpecs = buildMeasureStaveNotes(
      bassByMeasure[m] ?? [],
      measureStart,
      measureBeats
    );
    return measureStaveWidthForTickables(
      Math.max(trebleSpecs.length, bassSpecs.length)
    );
  });
}

export function measureStaveWidthsForPart(
  byStaff: Note[][][],
  measureBeats: number
): number[] {
  const count = Math.max(...byStaff.map((staff) => staff.length), 1);
  return Array.from({ length: count }, (_, measure) =>
    measureStaveWidthForTickables(
      Math.max(
        ...byStaff.map((staff) =>
          buildMeasureStaveNotes(
            staff[measure] ?? [],
            measure * measureBeats,
            measureBeats
          ).length
        ),
        0
      )
    )
  );
}

export function measureXContent(
  measure: number,
  measureWidths: number[],
  paddingLeft = SCORE_PADDING_LEFT
): number {
  let x = paddingLeft;
  for (let i = 0; i < measure; i++) {
    x += measureWidths[i] ?? STAVE_WIDTH;
  }
  return x;
}

export function measureIndexFromX(
  x: number,
  measureCount: number,
  measureWidths: number[],
  paddingLeft = SCORE_PADDING_LEFT
): number {
  let cursor = paddingLeft;
  for (let m = 0; m < measureCount; m++) {
    const width = measureWidths[m] ?? STAVE_WIDTH;
    if (x < cursor + width) return m;
    cursor += width;
  }
  return Math.max(0, measureCount - 1);
}

export function notesInMeasure(
  notes: Note[],
  measure: number,
  measureBeats: number
): Note[] {
  const start = measure * measureBeats;
  const end = start + measureBeats;
  return notes
    .filter((n) => n.time >= start - 0.001 && n.time < end - 0.001)
    .sort((a, b) => a.time - b.time);
}

/** Snap phách trong ô về lưới (mặc định móc đơn = 0.25) */
export function quantizeBeat(beat: number, grid = 0.25): number {
  const q = Math.round(beat / grid) * grid;
  return Math.round(q * 1000) / 1000;
}

export function noteNotatedDurationBeats(note: Note, measureBeats = 4): number {
  const durNotation = note.writtenDuration ?? beatsToNotationDuration(note.duration, measureBeats);
  let beats = durationToBeats(durNotation, measureBeats);
  if (note.dotted) beats *= 1.5;
  return beats;
}

/**
 * Sắp xếp nốt theo phách trong ô — quantize lưới, đẩy chồng lấn tuần tự.
 */
export function layoutVoiceNotesForMeasure(
  notes: Note[],
  measure: number,
  measureBeats: number,
  clef: NotationStaffClef,
  includeRests = false
): Note[] {
  const start = measure * measureBeats;
  const grid = 0.25;

  const voiceNotes = notesInMeasure(notes, measure, measureBeats)
    .filter((n) => {
      if (n.velocity === 0) return includeRests;
      return noteStaffClef(n) === clef;
    })
    .sort((a, b) => a.time - b.time || parsePitch(a.pitch) - parsePitch(b.pitch));

  const laid: Note[] = [];

  for (const note of voiceNotes) {
    const dur = noteNotatedDurationBeats(note, measureBeats);
    let t = start + quantizeBeat(note.time - start, grid);

    let latestEnd = start;
    for (const placed of laid) {
      latestEnd = Math.max(latestEnd, placed.time + placed.duration);
    }
    if (t < latestEnd - 0.001) {
      t = start + quantizeBeat(latestEnd - start, grid);
    }

    if (t - start + dur > measureBeats + 0.001) {
      const remaining = start + measureBeats - t;
      if (remaining < 0.0625) break;
      laid.push({ ...note, time: t, duration: Math.min(dur, remaining) });
      break;
    }

    laid.push({ ...note, time: t, duration: dur });
  }

  return laid;
}

/** @deprecated use layoutVoiceNotesForMeasure */
export function notesFittingMeasureForVoice(
  notes: Note[],
  measure: number,
  measureBeats: number,
  clef: NotationStaffClef,
  includeRests = false
): Note[] {
  return layoutVoiceNotesForMeasure(notes, measure, measureBeats, clef, includeRests);
}

export function measureBeatUsage(
  notes: Note[],
  measure: number,
  measureBeats: number
): number {
  const start = measure * measureBeats;
  const usageForClef = (clef: NotationStaffClef) => {
    const laid = layoutVoicePackedForMeasure(notes, measure, measureBeats, clef);
    if (laid.length === 0) return 0;
    return Math.max(...laid.map((n) => n.time - start + n.duration));
  };
  return Math.max(usageForClef("treble"), usageForClef("bass"));
}

export function canPlaceAtVoice(
  notes: Note[],
  time: number,
  duration: number,
  staffClef: NotationStaffClef,
  measureBeats = 4
): boolean {
  const voiceNotes = notes.filter((n) => n.velocity > 0 && noteStaffClef(n) === staffClef);
  const end = time + duration;
  for (const n of voiceNotes) {
    const nEnd = n.time + noteNotatedDurationBeats(n, measureBeats);
    if (time < nEnd - 0.001 && end > n.time + 0.001) return false;
  }
  return true;
}

export function nextBeatInMeasure(
  notes: Note[],
  measure: number,
  measureBeats: number,
  staffClef?: NotationStaffClef
): number {
  const start = measure * measureBeats;
  const end = start + measureBeats;
  let inMeasure = notes.filter((n) => n.time >= start - 0.001 && n.time < end - 0.001);
  if (staffClef) {
    inMeasure = inMeasure.filter((n) => n.velocity > 0 && noteStaffClef(n) === staffClef);
  } else {
    inMeasure = inMeasure.filter((n) => n.velocity > 0);
  }
  if (inMeasure.length === 0) return start;

  const cursor = sequentialCursorInMeasure(inMeasure, start, measureBeats);
  return Math.min(end, cursor);
}

export function findSlotForNote(
  notes: Note[],
  startMeasure: number,
  duration: number,
  measureBeats: number,
  maxSearch = 32,
  staffClef?: NotationStaffClef,
  preferredBeatInMeasure?: number,
  globalCursor = false,
  writtenDuration?: NotationDuration,
  dotted = false
): { measure: number; time: number } | null {
  const cursorClef = globalCursor ? undefined : staffClef;
  const durType = writtenDuration ?? beatsToNotationDuration(duration, measureBeats);
  const quantize = (beat: number) =>
    quantizeBeatToDuration(beat, durType, measureBeats, dotted);

  for (let m = startMeasure; m < startMeasure + maxSearch; m++) {
    const start = m * measureBeats;
    const end = start + measureBeats;

    if (staffClef && preferredBeatInMeasure !== undefined && !globalCursor) {
      const beat = Math.max(0, Math.min(measureBeats - duration, preferredBeatInMeasure));
      const time = start + quantize(beat);
      if (
        canPlaceAtVoice(notes, time, duration, staffClef, measureBeats) &&
        time + duration <= end + 0.001
      ) {
        return { measure: m, time };
      }
    }

    let time = nextBeatInMeasure(notes, m, measureBeats, cursorClef);
    time = start + quantize(time - start);

    while (time + duration <= end + 0.001) {
      if (!staffClef || canPlaceAtVoice(notes, time, duration, staffClef, measureBeats)) {
        return { measure: m, time };
      }
      time = start + quantize(time - start + quantizeGridForDuration(durType, measureBeats, dotted));
    }
  }
  return null;
}

const PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function deriveChordSymbol(notes: Note[]): string {
  if (notes.length === 0) return "";
  const pcs = [...new Set(notes.map((n) => parsePitch(n.pitch) % 12))].sort((a, b) => a - b);
  const root = pcs[0];
  const rootName = PITCH_NAMES[root];
  const hasMinorThird = pcs.includes((root + 3) % 12);
  const hasMajorThird = pcs.includes((root + 4) % 12);
  const hasFifth = pcs.includes((root + 7) % 12);
  if (hasMinorThird && hasFifth) return `${rootName}m`;
  if (hasMajorThird && hasFifth) return rootName;
  return rootName;
}

export function applyAccidental(pitch: string, accidental: "#" | "b" | "n" | null): string {
  if (!accidental || accidental === "n") {
    return pitch.replace(/[#b]/, "");
  }
  const base = pitch.replace(/[#b]/, "");
  const match = base.match(/^([A-G])(\d+)$/);
  if (!match) return pitch;
  return `${match[1]}${accidental}${match[2]}`;
}

export const SCORE_PADDING_LEFT = 20;
export const TREBLE_STAVE_Y = 90;
export const BASS_STAVE_Y = 200;
/** Khớp VexFlow: spaceAboveStaffLn(4) × spacingBetweenLinesPx(10) */
export const STAFF_LINE0_OFFSET = 40;
export const STAFF_LINE_SPACING = 10;
export const STAFF_HEIGHT = 40;

export type StaffHitBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type StaffHit = {
  clef: NotationStaffClef;
  /** Alias of clef — physical staff clef at hit time. */
  staffClef: NotationStaffClef;
  /** Staff definition index from the resolved Current Part topology. */
  staffIndex: number;
  staffId?: StaffId;
  instrumentId?: string;
  /** Set when a pitched note under the pointer is resolved. */
  noteId?: string;
  pitch: string;
  snapY: number;
  /** Measure index (0-based). */
  measure: number;
  x: number;
  /** Phách trong ô (0 … measureBeats) từ vị trí click ngang */
  beatInMeasure: number;
  /** Visual stave cell bounds for hitbox invalidation / debugging. */
  bounds: StaffHitBounds;
};

export type StaffHitLayoutOptions = {
  instrumentId?: string;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  > | null;
};

/** Vùng nốt trong ô (sau khóa/nhịp) — khớp Formatter width - margin */
export const STAVE_CONTENT_LEFT = STAVE_MARGIN_PX;
export const STAVE_CONTENT_WIDTH = STAVE_WIDTH - STAVE_CONTENT_LEFT - 8;

export function beatFromMeasureX(
  x: number,
  measure: number,
  measureBeats: number,
  paddingLeft = SCORE_PADDING_LEFT,
  measureWidths?: number[]
): number {
  const measureX = measureWidths
    ? measureXContent(measure, measureWidths, paddingLeft)
    : paddingLeft + measure * STAVE_WIDTH;
  const staveWidth = measureWidths?.[measure] ?? STAVE_WIDTH;
  const contentWidth = staveWidth - STAVE_CONTENT_LEFT - 8;
  const relX = x - measureX - STAVE_CONTENT_LEFT;
  const ratio = Math.max(0, Math.min(1, relX / contentWidth));
  const beat = ratio * measureBeats;
  return Math.round(beat * 4) / 4;
}

export function xFromBeatInMeasure(
  measure: number,
  beatInMeasure: number,
  measureBeats: number,
  paddingLeft = SCORE_PADDING_LEFT,
  measureWidths?: number[]
): number {
  const measureX = measureWidths
    ? measureXContent(measure, measureWidths, paddingLeft)
    : paddingLeft + measure * STAVE_WIDTH;
  const staveWidth = measureWidths?.[measure] ?? STAVE_WIDTH;
  const contentWidth = staveWidth - STAVE_CONTENT_LEFT - 8;
  const ratio = measureBeats > 0 ? beatInMeasure / measureBeats : 0;
  return measureX + STAVE_CONTENT_LEFT + ratio * contentWidth;
}

const TREBLE_STAFF_PITCH: Record<number, string> = {
  [-2]: "C6",
  [-1.5]: "B5",
  [-1]: "A5",
  [-0.5]: "G5",
  0: "F5",
  0.5: "E5",
  1: "D5",
  1.5: "C5",
  2: "B4",
  2.5: "A4",
  3: "G4",
  3.5: "F4",
  4: "E4",
  4.5: "D4",
  5: "C4",
  5.5: "B3",
  6: "A3",
  6.5: "G3",
  7: "F3",
};

const BASS_STAFF_PITCH: Record<number, string> = {
  [-2]: "E4",
  [-1.5]: "D4",
  [-1]: "C4",
  [-0.5]: "B3",
  0: "A3",
  0.5: "G3",
  1: "F3",
  1.5: "E3",
  2: "D3",
  2.5: "C3",
  3: "B2",
  3.5: "A2",
  4: "G2",
  4.5: "F2",
  5: "E2",
  5.5: "D2",
  6: "C2",
  6.5: "B1",
  7: "A1",
};

/** Alto clef: the centre line (staff line 2) is C4. */
const ALTO_STAFF_PITCH: Record<number, string> = {
  [-2]: "D5",
  [-1.5]: "C5",
  [-1]: "B4",
  [-0.5]: "A4",
  0: "G4",
  0.5: "F4",
  1: "E4",
  1.5: "D4",
  2: "C4",
  2.5: "B3",
  3: "A3",
  3.5: "G3",
  4: "F3",
  4.5: "E3",
  5: "D3",
  5.5: "C3",
  6: "B2",
  6.5: "A2",
  7: "G2",
};

/** Tenor clef: the fourth line is C4. */
const TENOR_STAFF_PITCH: Record<number, string> = {
  [-2]: "B4", [-1.5]: "A4", [-1]: "G4", [-0.5]: "F4", 0: "E4", 0.5: "D4",
  1: "C4", 1.5: "B3", 2: "A3", 2.5: "G3", 3: "F3", 3.5: "E3", 4: "D3",
  4.5: "C3", 5: "B2", 5.5: "A2", 6: "G2", 6.5: "F2", 7: "E2",
};

/** Percussion input uses a neutral, readable middle-register staff mapping. */
const PERCUSSION_STAFF_PITCH: Record<number, string> = {
  [-2]: "E5", [-1.5]: "D5", [-1]: "C5", [-0.5]: "B4", 0: "A4", 0.5: "G4",
  1: "F4", 1.5: "E4", 2: "D4", 2.5: "C4", 3: "B3", 3.5: "A3", 4: "G3",
  4.5: "F3", 5: "E3", 5.5: "D3", 6: "C3", 6.5: "B2", 7: "A2",
};

function staffPitchMap(clef: NotationStaffClef): Record<number, string> {
  if (clef === "bass") return BASS_STAFF_PITCH;
  if (clef === "alto") return ALTO_STAFF_PITCH;
  if (clef === "tenor") return TENOR_STAFF_PITCH;
  if (clef === "percussion") return PERCUSSION_STAFF_PITCH;
  return TREBLE_STAFF_PITCH;
}

function defaultStaveY(clef: NotationStaffClef): number {
  return clef === "bass" ? BASS_STAVE_Y : TREBLE_STAVE_Y;
}

/** Đổi dòng khuông → cao độ (dòng kẻ và khe giữa dòng) */
export function pitchFromStaffLine(staffLine: number, clef: NotationStaffClef): string {
  const map = staffPitchMap(clef);
  if (staffLine in map) return map[staffLine];

  const anchors = Object.keys(map)
    .map(Number)
    .sort((a, b) => a - b);
  let anchor = anchors[0];
  for (const line of anchors) {
    if (line <= staffLine) anchor = line;
    else break;
  }
  const semitones = Math.round((staffLine - anchor) * 2);
  const midi = parsePitch(map[anchor]) - semitones;
  return midiToPitch(Math.max(21, Math.min(108, midi)));
}

/** Snap Y vào đúng dòng kẻ hoặc giữa khe (bước 0.5 dòng) */
export function snapStaffPosition(
  staveY: number,
  y: number
): { staffLine: number; snapY: number } {
  const rawLine = (y - staveY) / STAFF_LINE_SPACING - STAFF_LINE0_OFFSET / STAFF_LINE_SPACING;
  const staffLine = Math.round(rawLine * 2) / 2;
  const snapY = staveY + STAFF_LINE0_OFFSET + staffLine * STAFF_LINE_SPACING;
  return { staffLine, snapY };
}

export function staffHitFromCoordinates(
  x: number,
  y: number,
  measureCount: number,
  measureBeats: number,
  paddingLeft = SCORE_PADDING_LEFT,
  measureWidths?: number[]
): StaffHit | null {
  const measure = measureWidths
    ? measureIndexFromX(x, measureCount, measureWidths, paddingLeft)
    : Math.floor((x - paddingLeft) / STAVE_WIDTH);
  if (measure < 0 || measure >= measureCount) return null;

  const trebleLine0 = TREBLE_STAVE_Y + STAFF_LINE0_OFFSET;
  const bassLine0 = BASS_STAVE_Y + STAFF_LINE0_OFFSET;
  const margin = 35;

  const inTreble = y >= trebleLine0 - margin && y <= trebleLine0 + STAFF_HEIGHT + margin;
  const inBass = y >= bassLine0 - margin && y <= bassLine0 + STAFF_HEIGHT + margin;

  let clef: "treble" | "bass" | null = null;
  let staveY = 0;

  if (inTreble && inBass) {
    const trebleCenter = trebleLine0 + STAFF_HEIGHT / 2;
    const bassCenter = bassLine0 + STAFF_HEIGHT / 2;
    clef = Math.abs(y - trebleCenter) <= Math.abs(y - bassCenter) ? "treble" : "bass";
    staveY = clef === "treble" ? TREBLE_STAVE_Y : BASS_STAVE_Y;
  } else if (inTreble) {
    clef = "treble";
    staveY = TREBLE_STAVE_Y;
  } else if (inBass) {
    clef = "bass";
    staveY = BASS_STAVE_Y;
  } else {
    return null;
  }

  const { staffLine, snapY } = snapStaffPosition(staveY, y);
  const pitch = pitchFromStaffLine(staffLine, clef);
  const beatInMeasure = beatFromMeasureX(
    x,
    measure,
    measureBeats,
    paddingLeft,
    measureWidths
  );
  const snapX = xFromBeatInMeasure(
    measure,
    beatInMeasure,
    measureBeats,
    paddingLeft,
    measureWidths
  );

  return {
    clef,
    staffClef: clef,
    staffIndex: clef === "bass" ? 1 : 0,
    pitch,
    snapY,
    measure,
    x: snapX,
    beatInMeasure,
    bounds: {
      x: measureWidths
        ? measureXContent(measure, measureWidths, paddingLeft)
        : paddingLeft + measure * STAVE_WIDTH,
      y: defaultStaveY(clef),
      width: measureWidths?.[measure] ?? STAVE_WIDTH,
      height: STAFF_HEIGHT + STAFF_LINE0_OFFSET + 20,
    },
  };
}

export function staffHitFromPartLayout(
  x: number,
  y: number,
  measureCount: number,
  measureBeats: number,
  partLayout: LegacyPartStaffLayout,
  paddingLeft = SCORE_PADDING_LEFT,
  measureWidths?: number[],
  options?: StaffHitLayoutOptions
): StaffHit | null {
  const measure = measureWidths
    ? measureIndexFromX(x, measureCount, measureWidths, paddingLeft)
    : Math.floor((x - paddingLeft) / STAVE_WIDTH);
  if (measure < 0 || measure >= measureCount) return null;

  const margin = 35;
  const staff = partLayout.staves
    .filter((slot) => {
      const line0 = slot.y + STAFF_LINE0_OFFSET;
      return y >= line0 - margin && y <= line0 + STAFF_HEIGHT + margin;
    })
    .sort((a, b) => {
      const aCenter = a.y + STAFF_LINE0_OFFSET + STAFF_HEIGHT / 2;
      const bCenter = b.y + STAFF_LINE0_OFFSET + STAFF_HEIGHT / 2;
      return Math.abs(y - aCenter) - Math.abs(y - bCenter);
    })[0];
  if (!staff) return null;

  const { staffLine, snapY } = snapStaffPosition(staff.y, y);
  const beatInMeasure = beatFromMeasureX(
    x,
    measure,
    measureBeats,
    paddingLeft,
    measureWidths
  );
  const measureX = measureWidths
    ? measureXContent(measure, measureWidths, paddingLeft)
    : paddingLeft + measure * STAVE_WIDTH;
  const staveWidth = measureWidths?.[measure] ?? STAVE_WIDTH;
  const instrumentId = options?.instrumentId ?? partLayout.instrumentId;
  const staffId =
    options?.document && instrumentId
      ? findStaffForLegacyInstrument(
          options.document,
          instrumentId,
          staff.staffIndex
        )
      : undefined;

  return {
    clef: staff.clef,
    staffClef: staff.clef,
    staffIndex: staff.staffIndex,
    staffId,
    instrumentId,
    pitch: pitchFromStaffLine(staffLine, staff.clef),
    snapY,
    measure,
    x: xFromBeatInMeasure(
      measure,
      beatInMeasure,
      measureBeats,
      paddingLeft,
      measureWidths
    ),
    beatInMeasure,
    bounds: {
      x: measureX,
      y: staff.y,
      width: staveWidth,
      height: STAFF_HEIGHT + STAFF_LINE0_OFFSET + margin,
    },
  };
}

/** Y trên khuông từ cao độ nốt */
export function staffYFromPitch(
  pitch: string,
  clef: NotationStaffClef,
  staveY = defaultStaveY(clef)
): number {
  const map = staffPitchMap(clef);
  const targetMidi = parsePitch(pitch);
  let bestLine = 2;
  let bestDist = Infinity;
  for (const [line, p] of Object.entries(map)) {
    const dist = Math.abs(parsePitch(p) - targetMidi);
    if (dist < bestDist) {
      bestDist = dist;
      bestLine = Number(line);
    }
  }
  return staveY + STAFF_LINE0_OFFSET + bestLine * STAFF_LINE_SPACING;
}

/** @deprecated use staffHitFromCoordinates */
export function pitchFromStaffClick(
  y: number,
  staveTop: number,
  clef: NotationStaffClef
): string {
  const { staffLine } = snapStaffPosition(staveTop, y);
  return pitchFromStaffLine(staffLine, clef);
}

export function stemGoesUp(
  snapY: number,
  clef: NotationStaffClef,
  staveY = defaultStaveY(clef)
): boolean {
  const middleY = staveY + STAFF_LINE0_OFFSET + 2 * STAFF_LINE_SPACING;
  return snapY >= middleY - 1;
}

export function findNoteAtStaffHit(
  notes: Note[],
  hit: StaffHit,
  measureBeats: number
): Note | undefined {
  const inMeasure = notesInMeasure(notes, hit.measure, measureBeats).filter(
    (n) =>
      n.velocity !== 0 &&
      noteStaffClef(n) === hit.clef &&
      (hit.staffIndex === undefined ||
        (n.staffClef
          ? n.staffClef === hit.clef
          : clefForPitch(n.pitch) === hit.clef))
  );
  if (inMeasure.length === 0) return undefined;

  const targetMidi = parsePitch(hit.pitch);
  let best: Note | undefined;
  let bestDist = Infinity;
  for (const note of inMeasure) {
    const dist = Math.abs(parsePitch(note.pitch) - targetMidi);
    if (dist < bestDist) {
      bestDist = dist;
      best = note;
    }
  }
  return best;
}

export function noteStaffClef(note: Note): NotationStaffClef {
  return note.staffClef ?? clefForPitch(note.pitch);
}

export function clefForPitch(pitch: string): "treble" | "bass" {
  return parsePitch(pitch) >= 60 ? "treble" : "bass";
}

function restsForGapPartial(gapBeats: number, measureBeats: number): NotationDuration[] {
  if (gapBeats >= measureBeats - 0.001) return ["w"];
  const rests: NotationDuration[] = [];
  let remaining = gapBeats;
  const order: NotationDuration[] = ["h", "q", "8", "16", "32"];
  for (const dur of order) {
    const beats = durationToBeats(dur, measureBeats);
    while (remaining >= beats - 0.001) {
      rests.push(dur);
      remaining -= beats;
    }
  }
  return rests;
}

function specBeatSize(spec: StaveNoteSpec, measureBeats: number): number {
  let beats = durationToBeats(spec.duration, measureBeats);
  if (spec.dotted) beats *= 1.5;
  return beats;
}

function specsBeatTotal(specs: StaveNoteSpec[], measureBeats: number): number {
  return specs.reduce((sum, s) => sum + specBeatSize(s, measureBeats), 0);
}

export function specsBeatTotalForMeasure(
  specs: StaveNoteSpec[],
  measureBeats: number
): number {
  return specsBeatTotal(specs, measureBeats);
}

export function clampPitchForClef(pitch: string, _clef: NotationStaffClef): string {
  const midi = parsePitch(pitch);
  return midiToPitch(Math.max(21, Math.min(108, midi)));
}

/** Chỉ nốt — không tự chèn lặng (gọi lại sau khi cần lặng đen/móc đơn) */
export function buildMeasureStaveNotes(
  fittedNotes: Note[],
  _measureStart: number,
  measureBeats: number
): StaveNoteSpec[] {
  const pitched = fittedNotes
    .filter((n) => n.velocity !== 0)
    .sort((a, b) => a.time - b.time || parsePitch(a.pitch) - parsePitch(b.pitch));

  if (pitched.length === 0) {
    return [];
  }

  const specs: StaveNoteSpec[] = [];
  let relCursor = 0;
  let idx = 0;

  while (idx < pitched.length && relCursor < measureBeats - 0.001) {
    const note = pitched[idx];

    const chord: Note[] = [note];
    while (
      idx + 1 < pitched.length &&
      Math.abs(pitched[idx + 1].time - note.time) < 0.001
    ) {
      idx++;
      chord.push(pitched[idx]);
    }

    const head = chord[0];
    const durNotation =
      head.writtenDuration ?? beatsToNotationDuration(head.duration, measureBeats);
    const dotted = head.dotted ?? false;
    const notatedBeats = durationToBeats(durNotation, measureBeats) * (dotted ? 1.5 : 1);

    if (relCursor + notatedBeats > measureBeats + 0.001) break;

    specs.push({
      kind: "note",
      pitches: chord.map((n) => n.pitch),
      duration: durNotation,
      dotted,
    });
    relCursor += notatedBeats;
    idx++;
  }

  return specs;
}

/** Sửa phách tuần tự cho mọi track khi AI/orchestration tạo nốt chồng lấn. */
export function repairTracksNotation(tracks: Tracks, measureBeats: number): Tracks {
  const repaired = { ...tracks };
  for (const family of Object.keys(tracks) as (keyof Tracks)[]) {
    const notes = tracks[family];
    if (notes.filter((n) => n.velocity > 0).length === 0) continue;
    if (!trackNeedsNotationRepair(notes, measureBeats)) continue;
    repaired[family] = repairSequentialGrandStaff(notes, measureBeats);
  }
  return repaired;
}

export type StaveNoteSpec =
  | { kind: "note"; pitches: string[]; duration: NotationDuration; dotted?: boolean }
  | { kind: "rest"; duration: NotationDuration; dotted?: boolean };

export function specToStaveNote(
  spec: StaveNoteSpec,
  StaveNoteCtor: typeof import("vexflow").StaveNote,
  clef: NotationStaffClef = "treble"
): import("vexflow").StaveNote {
  if (spec.kind === "rest") {
    return new StaveNoteCtor({
      keys: ["b/4"],
      duration: durationToVex(spec.duration, true, spec.dotted),
    });
  }
  const keys = spec.pitches.map((p) => noteToVexKey(clampPitchForClef(p, clef)));
  return new StaveNoteCtor({
    keys,
    duration: durationToVex(spec.duration, false, spec.dotted),
    clef,
  });
}

export function midiToSolfege(pitch: string): string {
  const sol = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];
  const midi = parsePitch(pitch);
  const name = sol[midi % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${midiToPitch(midi).replace(/[A-G#b]/g, "")}${octave}`;
}

/** @deprecated use parseTimeSignature */
export const MEASURE_BEATS = 4;
