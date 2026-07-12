import {
  durationToBeats,
  pitchFromStaffLine,
  quantizeBeat,
  staffYFromPitch,
  xFromBeatInMeasure,
} from "@/lib/notationUtils";
import { parsePitch } from "@/lib/pitchUtils";
import type { NotationDuration } from "@/types/music";
import type { ScoreInputCaret } from "@/types/scoreEditMode";

const TREBLE_STAFF_LINES: Record<string, number> = {
  G5: -0.5,
  F5: 0,
  E5: 0.5,
  D5: 1,
  C5: 1.5,
  B4: 2,
  A4: 2.5,
  G4: 3,
  F4: 3.5,
  E4: 4,
  D4: 4.5,
  C4: 5,
  B3: 5.5,
  A3: 6,
  G3: 6.5,
  F3: 7,
};

const BASS_STAFF_LINES: Record<string, number> = {
  E4: -2,
  D4: -1.5,
  C4: -1,
  B3: -0.5,
  A3: 0,
  G3: 0.5,
  F3: 1,
  E3: 1.5,
  D3: 2,
  C3: 2.5,
  B2: 3,
  A2: 3.5,
  G2: 4,
  F2: 4.5,
  E2: 5,
  D2: 5.5,
  C2: 6,
  B1: 6.5,
  A1: 7,
};

const ALTO_STAFF_LINES: Record<string, number> = {
  D5: -2, C5: -1.5, B4: -1, A4: -0.5, G4: 0, F4: 0.5, E4: 1,
  D4: 1.5, C4: 2, B3: 2.5, A3: 3, G3: 3.5, F3: 4, E3: 4.5,
  D3: 5, C3: 5.5, B2: 6, A2: 6.5, G2: 7,
};

function staffLineForPitch(
  pitch: string,
  clef: ScoreInputCaret["clef"]
): number {
  if (clef === "tenor" || clef === "percussion") {
    return (staffYFromPitch(pitch, clef) - 90 - 40) / 10;
  }
  const map =
    clef === "treble"
      ? TREBLE_STAFF_LINES
      : clef === "bass"
        ? BASS_STAFF_LINES
        : ALTO_STAFF_LINES;
  if (pitch in map) return map[pitch]!;
  const target = parsePitch(pitch);
  let bestLine = 2;
  let bestDist = Infinity;
  for (const [p, line] of Object.entries(map)) {
    const dist = Math.abs(parsePitch(p) - target);
    if (dist < bestDist) {
      bestDist = dist;
      bestLine = line;
    }
  }
  return bestLine;
}

export function stepCaretPitch(
  caret: ScoreInputCaret,
  direction: "up" | "down"
): ScoreInputCaret {
  const line = staffLineForPitch(caret.pitch, caret.clef);
  const delta = direction === "up" ? -0.5 : 0.5;
  const nextLine = line + delta;
  return {
    ...caret,
    pitch: pitchFromStaffLine(nextLine, caret.clef),
  };
}

export function moveCaretHorizontally(
  caret: ScoreInputCaret,
  direction: "left" | "right",
  measureBeats: number,
  snapGrid: number,
  duration: NotationDuration,
  dotted: boolean
): ScoreInputCaret {
  const step =
    direction === "left"
      ? -Math.max(snapGrid, durationToBeats(duration, measureBeats) * (dotted ? 1.5 : 1))
      : Math.max(snapGrid, durationToBeats(duration, measureBeats) * (dotted ? 1.5 : 1));

  let beat = quantizeBeat(caret.beatInMeasure + step, snapGrid);
  let measure = caret.measure;

  if (beat < 0) {
    if (measure > 0) {
      measure -= 1;
      beat = quantizeBeat(measureBeats - step, snapGrid);
    } else {
      beat = 0;
    }
  } else if (beat >= measureBeats) {
    measure += 1;
    beat = 0;
  }

  return { ...caret, measure, beatInMeasure: beat };
}

export function advanceCaretAfterEntry(
  caret: ScoreInputCaret,
  duration: NotationDuration,
  measureBeats: number,
  dotted: boolean,
  snapGrid: number
): ScoreInputCaret {
  const beats = durationToBeats(duration, measureBeats) * (dotted ? 1.5 : 1);
  let beat = quantizeBeat(caret.beatInMeasure + beats, snapGrid);
  let measure = caret.measure;
  if (beat >= measureBeats - 0.001) {
    measure += 1;
    beat = quantizeBeat(beat - measureBeats, snapGrid);
  }
  return { ...caret, measure, beatInMeasure: beat };
}

export function caretDisplayPosition(
  caret: ScoreInputCaret,
  measureBeats: number,
  paddingLeft: number,
  measureWidths: number[],
  staveY?: number
): { x: number; y: number } {
  return {
    x: xFromBeatInMeasure(
      caret.measure,
      caret.beatInMeasure,
      measureBeats,
      paddingLeft,
      measureWidths
    ),
    y: staffYFromPitch(caret.pitch, caret.clef, staveY),
  };
}
