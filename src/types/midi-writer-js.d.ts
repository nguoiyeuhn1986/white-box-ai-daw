declare module "midi-writer-js" {
  class NoteEvent {
    constructor(options: {
      pitch: string | string[];
      duration: string;
      velocity?: number;
      startTick?: number;
    });
  }

  class Track {
    setTempo(tempo: number): void;
    addTrackName(name: string): void;
    setInstrument(channel: number): void;
    addEvent(events: NoteEvent | NoteEvent[], options?: { sequential?: boolean }): void;
  }

  class Writer {
    tracks: Track[];
    dataUri(): string;
  }

  export default { Writer, Track, NoteEvent };
}
