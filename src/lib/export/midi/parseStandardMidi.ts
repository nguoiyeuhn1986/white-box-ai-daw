/**
 * Phase 7.3 — Minimal Standard MIDI parser for export gate tests.
 */

import { decodeVlq } from "./binary/vlq";

export type ParsedMidiFile = {
  readonly format: number;
  readonly trackCount: number;
  readonly ticksPerQuarter: number;
  readonly tracks: readonly ParsedMidiTrack[];
};

export type ParsedMidiTrack = {
  readonly events: readonly ParsedMidiEvent[];
};

export type ParsedMidiEvent =
  | { readonly kind: "meta"; readonly tick: number; readonly type: number; readonly data: Uint8Array }
  | {
      readonly kind: "noteOn";
      readonly tick: number;
      readonly channel: number;
      readonly pitch: number;
      readonly velocity: number;
    }
  | {
      readonly kind: "noteOff";
      readonly tick: number;
      readonly channel: number;
      readonly pitch: number;
      readonly velocity: number;
    }
  | {
      readonly kind: "controlChange";
      readonly tick: number;
      readonly channel: number;
      readonly controller: number;
      readonly value: number;
    }
  | {
      readonly kind: "programChange";
      readonly tick: number;
      readonly channel: number;
      readonly program: number;
    };

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]! << 24) |
    (bytes[offset + 1]! << 16) |
    (bytes[offset + 2]! << 8) |
    bytes[offset + 3]!
  );
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! << 8) | bytes[offset + 1]!;
}

function readAscii(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export function parseStandardMidi(bytes: Uint8Array): ParsedMidiFile {
  if (readAscii(bytes.slice(0, 4)) !== "MThd") {
    throw new Error("Invalid MIDI header");
  }
  const headerLength = readUint32BE(bytes, 4);
  if (headerLength !== 6) {
    throw new Error("Unexpected MIDI header length");
  }
  const format = readUint16BE(bytes, 8);
  const trackCount = readUint16BE(bytes, 10);
  const ticksPerQuarter = readUint16BE(bytes, 12);

  let offset = 14;
  const tracks: ParsedMidiTrack[] = [];
  for (let i = 0; i < trackCount; i++) {
    if (readAscii(bytes.slice(offset, offset + 4)) !== "MTrk") {
      throw new Error("Invalid MIDI track chunk");
    }
    const trackLength = readUint32BE(bytes, offset + 4);
    const trackEnd = offset + 8 + trackLength;
    let cursor = offset + 8;
    let tick = 0;
    const events: ParsedMidiEvent[] = [];
    while (cursor < trackEnd) {
      const delta = decodeVlq(bytes, cursor);
      cursor = delta.nextOffset;
      tick += delta.value;
      const status = bytes[cursor]!;
      cursor += 1;
      if (status === 0xff) {
        const metaType = bytes[cursor]!;
        cursor += 1;
        const length = decodeVlq(bytes, cursor);
        cursor = length.nextOffset;
        const data = bytes.slice(cursor, cursor + length.value);
        cursor += length.value;
        events.push({ kind: "meta", tick, type: metaType, data });
        continue;
      }
      const type = status & 0xf0;
      const channel = status & 0x0f;
      if (type === 0x90) {
        const pitch = bytes[cursor]!;
        const velocity = bytes[cursor + 1]!;
        cursor += 2;
        events.push({ kind: "noteOn", tick, channel, pitch, velocity });
      } else if (type === 0x80) {
        const pitch = bytes[cursor]!;
        const velocity = bytes[cursor + 1]!;
        cursor += 2;
        events.push({ kind: "noteOff", tick, channel, pitch, velocity });
      } else if (type === 0xb0) {
        const controller = bytes[cursor]!;
        const value = bytes[cursor + 1]!;
        cursor += 2;
        events.push({ kind: "controlChange", tick, channel, controller, value });
      } else if (type === 0xc0) {
        const program = bytes[cursor]!;
        cursor += 1;
        events.push({ kind: "programChange", tick, channel, program });
      } else {
        throw new Error(`Unsupported MIDI status ${status}`);
      }
    }
    tracks.push({ events });
    offset = trackEnd;
  }

  return { format, trackCount, ticksPerQuarter, tracks };
}

export function isValidStandardMidi(bytes: Uint8Array): boolean {
  try {
    parseStandardMidi(bytes);
    return true;
  } catch {
    return false;
  }
}
