import type { Note, Tracks, TrackFamily } from "@/types/music";
import { pitchToMidi } from "@/lib/pitchUtils";

const TRACK_EXPORT_ORDER: {
  name: string;
  family: TrackFamily;
  channel: number;
}[] = [
  { name: "Strings", family: "strings", channel: 1 },
  { name: "Woodwinds", family: "woodwinds", channel: 2 },
  { name: "Brass", family: "brass", channel: 3 },
  { name: "Percussion", family: "percussion", channel: 10 },
];

export async function exportMIDI(tracks: Tracks, tempo: number): Promise<Blob> {
  const MidiWriter = (await import("midi-writer-js")).default;

  const writer = new MidiWriter.Writer();
  const midiTracks: InstanceType<typeof MidiWriter.Track>[] = [];

  for (const { name, family, channel } of TRACK_EXPORT_ORDER) {
    const notes = tracks[family];
    if (notes.length === 0) continue;

    const track = new MidiWriter.Track();
    track.setTempo(tempo);
    track.addTrackName(name);
    if (channel !== 10) track.setInstrument(channel);

    const events = notes.map(
      (note) =>
        new MidiWriter.NoteEvent({
          pitch: midiToWriterPitch(pitchToMidi(note.pitch)),
          duration: beatsToDuration(note.duration),
          velocity: note.velocity,
          startTick: Math.round(note.time * 128),
        })
    );

    track.addEvent(events, { sequential: false });
    midiTracks.push(track);
  }

  if (midiTracks.length === 0) {
    const empty = new MidiWriter.Track();
    empty.setTempo(tempo);
    empty.addTrackName("Empty");
    midiTracks.push(empty);
  }

  writer.tracks = midiTracks;
  return dataUriToBlob(writer.dataUri());
}

function midiToWriterPitch(midi: number): string {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const octave = Math.floor(midi / 12) - 1;
  return `${names[((midi % 12) + 12) % 12]}${octave}`;
}

function beatsToDuration(beats: number): string {
  if (beats >= 4) return "1";
  if (beats >= 2) return "2";
  if (beats >= 1) return "4";
  if (beats >= 0.5) return "8";
  return "16";
}

export function exportSheet(tracks: Tracks, key: string, tempo: number): Blob {
  const parts: { name: string; notes: Note[] }[] = [
    { name: "Strings", notes: tracks.strings },
    { name: "Woodwinds", notes: tracks.woodwinds },
    { name: "Brass", notes: tracks.brass },
    { name: "Percussion", notes: tracks.percussion },
  ].filter((p) => p.notes.length > 0);

  const rootKey = key.replace("m", "");
  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>`;

  parts.forEach((p, i) => {
    xml += `\n    <score-part id="P${i + 1}"><part-name>${p.name}</part-name></score-part>`;
  });

  xml += `\n  </part-list>`;

  parts.forEach((part, pi) => {
    const sorted = [...part.notes].sort((a, b) => a.time - b.time);
    const measures = groupByMeasure(sorted, 4);

    xml += `\n  <part id="P${pi + 1}">`;

    measures.forEach((measureNotes, mi) => {
      xml += `\n    <measure number="${mi + 1}">`;
      if (mi === 0) {
        xml += `
      <attributes>
        <divisions>4</divisions>
        <key><fifths>${keyToFifths(rootKey)}</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <direction><sound tempo="${tempo}"/></direction>`;
      }

      for (const note of measureNotes) {
        const parsed = parsePitchForXml(note.pitch);
        xml += `
      <note>
        <pitch>
          <step>${parsed.step}</step>
          ${parsed.alter !== 0 ? `<alter>${parsed.alter}</alter>` : ""}
          <octave>${parsed.octave}</octave>
        </pitch>
        <duration>${Math.max(1, Math.round(note.duration * 4))}</duration>
        <type>${beatsToDuration(note.duration)}</type>
      </note>`;
      }
      xml += `\n    </measure>`;
    });

    xml += `\n  </part>`;
  });

  if (parts.length === 0) {
    xml += `
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
    </measure>
  </part>`;
  }

  xml += `\n</score-partwise>`;
  return new Blob([xml], { type: "application/vnd.recordare.musicxml+xml" });
}

function parsePitchForXml(pitch: string): {
  step: string;
  alter: number;
  octave: string;
} {
  const match = pitch.match(/^([A-G])(#|b)?(\d+)$/);
  if (!match) return { step: "C", alter: 0, octave: "4" };
  return {
    step: match[1],
    alter: match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0,
    octave: match[3],
  };
}

function keyToFifths(key: string): number {
  const map: Record<string, number> = {
    C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, "F#": 6,
    F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6,
  };
  return map[key] ?? 0;
}

function groupByMeasure(notes: Note[], beatsPerMeasure: number): Note[][] {
  if (notes.length === 0) return [[]];
  const maxTime = Math.max(...notes.map((n) => n.time + n.duration));
  const measureCount = Math.ceil(maxTime / beatsPerMeasure) || 1;
  const measures: Note[][] = Array.from({ length: measureCount }, () => []);
  notes.forEach((note) => {
    const idx = Math.floor(note.time / beatsPerMeasure);
    measures[Math.min(idx, measureCount - 1)]?.push(note);
  });
  return measures;
}

function dataUriToBlob(dataUri: string): Blob {
  const base64 = dataUri.split(",")[1];
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: "audio/midi" });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
