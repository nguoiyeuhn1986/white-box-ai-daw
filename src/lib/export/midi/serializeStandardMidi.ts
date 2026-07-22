/**
 * Phase 7.3 — Deterministic Standard MIDI File binary serialization.
 */

import type { ExportSerializationContext, ExportSerializedArtifact } from "@/lib/export/types";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
} from "@/lib/export/diagnostics";
import { encodeVlq } from "./binary/vlq";
import { eventsToDeltaTimes } from "./eventOrdering";
import type {
  MidiTrackEventProjection,
  StandardMidiExportProjection,
} from "./types";

const MIDI_MIME_TYPE = "audio/midi";
const MIDI_FILE_EXTENSION = ".mid";

function writeUint32BE(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  bytes[0] = (value >>> 24) & 0xff;
  bytes[1] = (value >>> 16) & 0xff;
  bytes[2] = (value >>> 8) & 0xff;
  bytes[3] = value & 0xff;
  return bytes;
}

function writeUint16BE(value: number): Uint8Array {
  const bytes = new Uint8Array(2);
  bytes[0] = (value >>> 8) & 0xff;
  bytes[1] = value & 0xff;
  return bytes;
}

function concatChunks(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function asciiBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function writeMetaEvent(
  delta: number,
  type: number,
  data: Uint8Array
): Uint8Array {
  return concatChunks([
    Uint8Array.from(encodeVlq(delta)),
    Uint8Array.from([0xff, type]),
    Uint8Array.from(encodeVlq(data.length)),
    data,
  ]);
}

function writeTrackEvent(event: MidiTrackEventProjection & { delta: number }): Uint8Array {
  const deltaBytes = Uint8Array.from(encodeVlq(event.delta));
  if (event.kind === "trackName") {
    return writeMetaEvent(event.delta, 0x03, asciiBytes(event.name));
  }
  if (event.kind === "copyright") {
    return writeMetaEvent(event.delta, 0x02, asciiBytes(event.text));
  }
  if (event.kind === "marker") {
    return writeMetaEvent(event.delta, 0x06, asciiBytes(event.text));
  }
  if (event.kind === "endOfTrack") {
    return writeMetaEvent(event.delta, 0x2f, new Uint8Array(0));
  }
  if (event.kind === "programChange") {
    return concatChunks([
      deltaBytes,
      Uint8Array.from([0xc0 | (event.channel & 0x0f), event.program & 0x7f]),
    ]);
  }
  if (event.kind === "controlChange") {
    return concatChunks([
      deltaBytes,
      Uint8Array.from([
        0xb0 | (event.channel & 0x0f),
        event.controller & 0x7f,
        event.value & 0x7f,
      ]),
    ]);
  }
  if (event.kind === "noteOn") {
    return concatChunks([
      deltaBytes,
      Uint8Array.from([
        0x90 | (event.channel & 0x0f),
        event.pitch & 0x7f,
        event.velocity & 0x7f,
      ]),
    ]);
  }
  if (event.kind === "noteOff") {
    return concatChunks([
      deltaBytes,
      Uint8Array.from([
        0x80 | (event.channel & 0x0f),
        event.pitch & 0x7f,
        event.velocity & 0x7f,
      ]),
    ]);
  }
  throw exportDiagnostic(
    EXPORT_DIAGNOSTIC_CODES.MIDI_SERIALIZATION_FAILED,
    "error",
    `Unsupported MIDI track event kind`,
    []
  );
}

function buildConductorTrackData(
  projection: StandardMidiExportProjection
): Uint8Array {
  type MetaEntry = { tick: number; type: number; data: Uint8Array };
  const entries: MetaEntry[] = [
    { tick: 0, type: 0x03, data: asciiBytes("Conductor") },
  ];

  for (const tempo of projection.tempoEvents) {
    const data = new Uint8Array(3);
    const value = tempo.microsecondsPerQuarter;
    data[0] = (value >>> 16) & 0xff;
    data[1] = (value >>> 8) & 0xff;
    data[2] = value & 0xff;
    entries.push({ tick: tempo.tick, type: 0x51, data });
  }
  for (const timeSignature of projection.timeSignatureEvents) {
    entries.push({
      tick: timeSignature.tick,
      type: 0x58,
      data: Uint8Array.from([
        timeSignature.numerator & 0xff,
        timeSignature.denominator & 0xff,
        timeSignature.clocksPerClick ?? 24,
        timeSignature.thirtySecondsPerQuarter ?? 8,
      ]),
    });
  }
  for (const keySignature of projection.keySignatureEvents) {
    entries.push({
      tick: keySignature.tick,
      type: 0x59,
      data: Uint8Array.from([
        keySignature.fifths & 0xff,
        keySignature.mode === "minor" ? 1 : 0,
      ]),
    });
  }

  const endTick = Math.max(
    ...entries.map((entry) => entry.tick),
    ...projection.tracks.flatMap((track) => track.events.map((event) => event.tick)),
    0
  );
  entries.push({ tick: endTick, type: 0x2f, data: new Uint8Array(0) });

  entries.sort(
    (a, b) => a.tick - b.tick || a.type - b.type
  );

  const chunks: Uint8Array[] = [];
  let previousTick = 0;
  for (const entry of entries) {
    const delta = entry.tick - previousTick;
    if (delta < 0) {
      throw new Error("MIDI_DELTA_TIME_INVALID");
    }
    chunks.push(writeMetaEvent(delta, entry.type, entry.data));
    previousTick = entry.tick;
  }
  return concatChunks(chunks);
}

function buildTrackChunk(events: readonly MidiTrackEventProjection[]): Uint8Array {
  const deltaEvents = eventsToDeltaTimes(events);
  const chunks = deltaEvents.map((event) => writeTrackEvent(event));
  const trackData = concatChunks(chunks);
  return concatChunks([
    asciiBytes("MTrk"),
    writeUint32BE(trackData.length),
    trackData,
  ]);
}

export function serializeStandardMidiBytes(
  projection: StandardMidiExportProjection
): Uint8Array {
  const conductorData = buildConductorTrackData(projection);
  const trackCount = projection.tracks.length + 1;
  const header = concatChunks([
    asciiBytes("MThd"),
    writeUint32BE(6),
    writeUint16BE(projection.format),
    writeUint16BE(trackCount),
    writeUint16BE(projection.ticksPerQuarter),
  ]);
  const conductor = concatChunks([
    asciiBytes("MTrk"),
    writeUint32BE(conductorData.length),
    conductorData,
  ]);
  const musicalTracks = projection.tracks.map((track) => buildTrackChunk(track.events));
  return concatChunks([header, conductor, ...musicalTracks]);
}

export async function serializeStandardMidi(
  projection: StandardMidiExportProjection,
  context: ExportSerializationContext
): Promise<ExportSerializedArtifact> {
  try {
    const bytes = serializeStandardMidiBytes(projection);
    const filenameHint =
      context.request.destination.kind === "browserDownload"
        ? context.request.destination.filenameHint
        : `${context.snapshot.metadata.title || "score"}${MIDI_FILE_EXTENSION}`;
    return {
      format: "midi",
      mimeType: MIDI_MIME_TYPE,
      bytes,
      filenameHint,
    };
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "MIDI serialization failed"
    );
  }
}

export const standardMidiExportSerializer = {
  serialize: serializeStandardMidi,
};
