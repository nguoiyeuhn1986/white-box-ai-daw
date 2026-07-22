/**
 * Phase 7.3 — Stable same-tick event ordering for MIDI tracks.
 */

import type { MidiTrackEventProjection } from "./types";

const EVENT_PRIORITY: Readonly<Record<string, number>> = Object.freeze({
  trackName: 0,
  copyright: 1,
  marker: 2,
  programChange: 10,
  controlChange: 20,
  noteOff: 30,
  noteOn: 40,
  endOfTrack: 100,
});

function eventPriority(event: MidiTrackEventProjection): number {
  if (event.kind === "noteOn" || event.kind === "noteOff") {
    return EVENT_PRIORITY[event.kind] ?? 50;
  }
  return EVENT_PRIORITY[event.kind] ?? 50;
}

export function sortMidiTrackEvents(
  events: readonly MidiTrackEventProjection[]
): MidiTrackEventProjection[] {
  return [...events].sort((a, b) => {
    const tickCmp = a.tick - b.tick;
    if (tickCmp !== 0) return tickCmp;
    const priorityCmp = eventPriority(a) - eventPriority(b);
    if (priorityCmp !== 0) return priorityCmp;
    const channelA = "channel" in a ? a.channel : -1;
    const channelB = "channel" in b ? b.channel : -1;
    if (channelA !== channelB) return channelA - channelB;
    if ("pitch" in a && "pitch" in b) return a.pitch - b.pitch;
    return String(a.kind).localeCompare(String(b.kind));
  });
}

export function eventsToDeltaTimes(
  events: readonly MidiTrackEventProjection[]
): Array<MidiTrackEventProjection & { delta: number }> {
  const sorted = sortMidiTrackEvents(events);
  let previousTick = 0;
  return sorted.map((event) => {
    const delta = event.tick - previousTick;
    if (delta < 0) {
      throw new Error("MIDI_DELTA_TIME_INVALID");
    }
    previousTick = event.tick;
    return { ...event, delta };
  });
}
