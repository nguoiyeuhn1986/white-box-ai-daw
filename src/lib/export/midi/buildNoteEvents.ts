/**
 * Phase 7.3 — Tie merge and note-event construction.
 */

import type { ExportNoteSnapshot, ExportNotationSnapshot } from "@/lib/export/types";
import type { DynamicKind } from "@/types/expressiveMarks";
import { pitchToMidi } from "@/lib/pitchUtils";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { beatNumberToTicks } from "./ppq";
import type { MidiNoteEventProjection } from "./types";

const DYNAMIC_VELOCITY: Readonly<Partial<Record<DynamicKind, number>>> =
  Object.freeze({
    pppp: 20,
    ppp: 30,
    pp: 42,
    p: 54,
    mp: 66,
    mf: 78,
    f: 90,
    ff: 102,
    fff: 114,
    ffff: 126,
  });

export type MidiNoteSpan = {
  readonly sourceNoteId: string;
  readonly startBeat: number;
  readonly durationBeats: number;
  readonly pitch: number;
  readonly velocity: number;
  readonly instrumentId: string;
  readonly trackFamily: string;
  readonly percussionSoundId?: string;
};

export function buildTieSkipSet(
  notation: ExportNotationSnapshot
): ReadonlySet<string> {
  const skip = new Set<string>();
  for (const tie of Object.values(notation.ties?.ties ?? {})) {
    skip.add(String(tie.toNoteId));
  }
  return skip;
}

export function buildTieDurationExtensions(
  notation: ExportNotationSnapshot
): ReadonlyMap<string, number> {
  const extensions = new Map<string, number>();
  for (const tie of Object.values(notation.ties?.ties ?? {})) {
    const from = String(tie.fromNoteId);
    const to = String(tie.toNoteId);
    const toNote = notation.notes.find((n) => String(n.id) === to);
    if (!toNote) continue;
    extensions.set(from, (extensions.get(from) ?? 0) + toNote.duration);
  }
  return extensions;
}

export function resolveNotationVelocity(
  note: ExportNoteSnapshot,
  notation: ExportNotationSnapshot
): number {
  const dynamicMarks = Object.values(notation.expressiveMarks?.dynamics ?? {});
  const mark = dynamicMarks.find((entry) => {
    const anchor = entry.anchor;
    return String(anchor.instrumentId) === String(note.instrumentId);
  });
  if (mark) {
    return DYNAMIC_VELOCITY[mark.kind] ?? note.velocity;
  }
  return Math.max(1, Math.min(127, Math.round(note.velocity || 80)));
}

export function buildNotationAccurateSpans(input: {
  notes: readonly ExportNoteSnapshot[];
  notation: ExportNotationSnapshot;
  ticksPerQuarter: number;
}): { spans: MidiNoteSpan[]; diagnostics: ExportDiagnostic[] } {
  const diagnostics: ExportDiagnostic[] = [];
  const tieSkip = buildTieSkipSet(input.notation);
  const tieExtensions = buildTieDurationExtensions(input.notation);
  const spans: MidiNoteSpan[] = [];

  for (const note of [...input.notes].sort(
    (a, b) => a.time - b.time || String(a.id).localeCompare(String(b.id))
  )) {
    if (tieSkip.has(String(note.id))) continue;
    const pitch = pitchToMidi(note.pitch);
    if (pitch < 0 || pitch > 127) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MIDI_PITCH_OUT_OF_RANGE,
          "error",
          `Pitch ${note.pitch} is outside MIDI range`,
          [String(note.id)]
        )
      );
      continue;
    }
    spans.push({
      sourceNoteId: String(note.id),
      startBeat: note.time,
      durationBeats: note.duration + (tieExtensions.get(String(note.id)) ?? 0),
      pitch,
      velocity: resolveNotationVelocity(note, input.notation),
      instrumentId: String(note.instrumentId),
      trackFamily: note.trackFamily,
      percussionSoundId: note.percussionSoundId,
    });
  }

  for (const span of spans) {
    const start = beatNumberToTicks(span.startBeat, input.ticksPerQuarter);
    const duration = beatNumberToTicks(span.durationBeats, input.ticksPerQuarter);
    diagnostics.push(...start.diagnostics, ...duration.diagnostics);
    void start.ticks;
    void duration.ticks;
  }

  return { spans, diagnostics };
}

export function spansToNoteEvents(
  spans: readonly MidiNoteSpan[],
  channel: number,
  ticksPerQuarter: number
): { events: MidiNoteEventProjection[]; diagnostics: ExportDiagnostic[] } {
  const diagnostics: ExportDiagnostic[] = [];
  const events: MidiNoteEventProjection[] = [];

  for (const span of spans) {
    const start = beatNumberToTicks(span.startBeat, ticksPerQuarter);
    const duration = beatNumberToTicks(span.durationBeats, ticksPerQuarter);
    diagnostics.push(...start.diagnostics, ...duration.diagnostics);
    const endTick = start.ticks + duration.ticks;
    events.push({
      kind: "noteOn",
      tick: start.ticks,
      channel,
      pitch: span.pitch,
      velocity: span.velocity,
      sourceNoteId: span.sourceNoteId,
    });
    events.push({
      kind: "noteOff",
      tick: endTick,
      channel,
      pitch: span.pitch,
      velocity: 0,
      sourceNoteId: span.sourceNoteId,
    });
  }

  return { events, diagnostics };
}
