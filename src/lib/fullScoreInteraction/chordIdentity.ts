/**
 * Phase 3B.3 — Deterministic chord identity from semantic fields.
 *
 * No persistent chord IDs — identity is normalized note ID set + locus.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
  VoiceId,
} from "@/types/orchestralScore";
import { normalizeFullScoreEntityRef } from "./selection";
import type { FullScoreEntityRef } from "./types";

export type FullScoreChordLocus = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  systemId: SystemId;
  /** Onset in measure beats (or absolute time bucket). */
  onset: number;
  voiceId?: VoiceId;
};

export function fullScoreChordGroupKey(locus: FullScoreChordLocus): string {
  const onset = Number.isFinite(locus.onset) ? locus.onset : 0;
  const voice = locus.voiceId !== undefined ? String(locus.voiceId) : "";
  return [
    String(locus.instrumentId),
    String(locus.staffId),
    String(locus.measureId),
    String(locus.systemId),
    onset.toFixed(6),
    voice,
  ].join("|");
}

/**
 * Build a normalized chord entity from note IDs at a shared locus.
 * Returns null when fewer than two distinct note IDs remain.
 */
export function buildFullScoreChordEntity(input: {
  noteIds: readonly NoteId[];
  instrumentId: InstrumentId;
  staffId: StaffId;
  voiceId?: VoiceId;
  measureId: MeasureId;
  systemId: SystemId;
  position?: import("@/types/scorePosition").Rational;
}): Extract<FullScoreEntityRef, { type: "chord" }> | null {
  const chord = normalizeFullScoreEntityRef({
    type: "chord",
    noteIds: input.noteIds,
    instrumentId: input.instrumentId,
    staffId: input.staffId,
    ...(input.voiceId !== undefined ? { voiceId: input.voiceId } : {}),
    measureId: input.measureId,
    systemId: input.systemId,
    ...(input.position !== undefined ? { position: input.position } : {}),
  });
  if (chord.type !== "chord" || chord.noteIds.length < 2) return null;
  return chord;
}

/**
 * Group note refs that share instrument/staff/measure/system/onset/voice.
 */
export function groupNotesIntoFullScoreChords(
  notes: readonly {
    noteId: NoteId;
    instrumentId: InstrumentId;
    staffId: StaffId;
    measureId: MeasureId;
    systemId: SystemId;
    onset: number;
    voiceId?: VoiceId;
  }[]
): readonly Extract<FullScoreEntityRef, { type: "chord" }>[] {
  const buckets = new Map<string, NoteId[]>();
  const meta = new Map<
    string,
    {
      instrumentId: InstrumentId;
      staffId: StaffId;
      voiceId?: VoiceId;
      measureId: MeasureId;
      systemId: SystemId;
    }
  >();

  for (const note of notes) {
    const key = fullScoreChordGroupKey(note);
    const list = buckets.get(key) ?? [];
    list.push(note.noteId);
    buckets.set(key, list);
    if (!meta.has(key)) {
      meta.set(key, {
        instrumentId: note.instrumentId,
        staffId: note.staffId,
        ...(note.voiceId !== undefined ? { voiceId: note.voiceId } : {}),
        measureId: note.measureId,
        systemId: note.systemId,
      });
    }
  }

  const chords: Extract<FullScoreEntityRef, { type: "chord" }>[] = [];
  for (const [key, noteIds] of buckets) {
    const locus = meta.get(key)!;
    const chord = buildFullScoreChordEntity({ noteIds, ...locus });
    if (chord) chords.push(chord);
  }
  return Object.freeze(chords);
}
