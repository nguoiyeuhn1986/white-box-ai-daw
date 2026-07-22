/**
 * Phase 7.8 — Normalize MusicXML projections for round-trip comparison.
 */

import type { MusicXmlExportProjection } from "@/lib/export/musicxml/types";
import type { ParsedMusicXmlNote, ParsedMusicXmlPart, ParsedMusicXmlSubset } from "./parseMusicXmlSubset";

function normalizeNote(note: import("@/lib/export/musicxml/types").MusicXmlNoteProjection): ParsedMusicXmlNote {
  return Object.freeze({
    duration: note.duration,
    voice: note.voice,
    staff: note.staff,
    rest: note.rest,
    chord: note.chord,
    pitch:
      note.pitch?.kind === "pitched"
        ? Object.freeze({
            step: note.pitch.step,
            alter: note.pitch.alter,
            octave: note.pitch.octave,
          })
        : undefined,
    ties: Object.freeze(
      [...new Set([
        ...(note.tie ?? []).map((entry) => entry.type),
        ...(note.notations?.tied ?? []).map((entry) => entry.type),
      ])]
    ),
    slurs: Object.freeze(
      (note.notations?.slur ?? []).map((entry) => entry.type)
    ),
    hasTuplet: Boolean(note.timeModification || note.notations?.tuplet),
  });
}

export function normalizeMusicXmlProjection(
  projection: MusicXmlExportProjection
): ParsedMusicXmlSubset {
  const parts: ParsedMusicXmlPart[] = projection.parts.map((part) =>
    Object.freeze({
      id: part.id,
      measures: Object.freeze(
        part.measures.map((measure) =>
          Object.freeze({
            number: measure.number,
            divisions: measure.attributes?.divisions,
            keyFifths: measure.attributes?.key?.fifths,
            timeBeats: measure.attributes?.time?.beats,
            timeBeatType: measure.attributes?.time?.beatType,
            transposeChromatic: measure.attributes?.transpose?.chromatic,
            notes: Object.freeze((measure.notes ?? []).map(normalizeNote)),
          })
        )
      ),
    })
  );
  return Object.freeze({
    version: projection.version,
    partListIds: Object.freeze(projection.partList.map((part) => part.id)),
    parts: Object.freeze(parts),
  });
}
