import { createNote, PIANO_ROLL_PITCHES, type Note } from "@/types/music";

export interface PianoRollClick {
  x: number;
  y: number;
  gridWidth: number;
  gridHeight: number;
  beatWidth: number;
  zoom: number;
  totalBeats?: number;
}

export function parseInput(
  click: PianoRollClick,
  existingNotes: Note[] = []
): Note[] {
  const totalBeats = click.totalBeats ?? 16;
  const beat = Math.max(
    0,
    Math.min(totalBeats - 0.25, Math.floor(click.x / click.beatWidth))
  );
  const rowHeight = click.gridHeight / PIANO_ROLL_PITCHES.length;
  const rowIndex = Math.max(
    0,
    Math.min(
      PIANO_ROLL_PITCHES.length - 1,
      Math.floor(click.y / rowHeight)
    )
  );
  const pitch = PIANO_ROLL_PITCHES[rowIndex];

  const note = createNote({
    pitch,
    duration: 1,
    velocity: 80,
    time: beat,
    instrument: "piano",
  });

  return [...existingNotes, note];
}

export function coordsToNote(
  click: PianoRollClick,
  instrument = "piano"
): Note {
  const totalBeats = click.totalBeats ?? 16;
  const beat = Math.max(
    0,
    Math.min(totalBeats - 0.25, click.x / click.beatWidth)
  );
  const rowHeight = click.gridHeight / PIANO_ROLL_PITCHES.length;
  const rowIndex = Math.max(
    0,
    Math.min(
      PIANO_ROLL_PITCHES.length - 1,
      Math.floor(click.y / rowHeight)
    )
  );

  return createNote({
    pitch: PIANO_ROLL_PITCHES[rowIndex],
    duration: 1,
    velocity: 80,
    time: Math.round(beat * 4) / 4,
    instrument,
  });
}
