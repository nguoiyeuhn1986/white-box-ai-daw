/**
 * Phase 4.8 — Pure percussion map / notation projection helpers.
 */

import type { Note } from "@/types/music";
import type { InstrumentDefinition } from "@/types/orchestralScore";
import {
  asPercussionMapId,
  asPercussionSoundId,
  clonePercussionMap,
  type PercussionMap,
  type PercussionNotationProjection,
  type PercussionNoteheadKind,
  type PercussionSoundDefinition,
  type PercussionStemDirection,
} from "./percussionMapTypes";

export type PercussionMapDocument = {
  instruments: readonly InstrumentDefinition[];
  percussionMaps?: readonly PercussionMap[];
};

export function listPercussionMaps(
  document: PercussionMapDocument | { percussionMaps?: readonly PercussionMap[] }
): PercussionMap[] {
  return [...(document.percussionMaps ?? [])].map(clonePercussionMap);
}

export function findPercussionMapForInstrument(input: {
  maps: readonly PercussionMap[];
  instrumentId: string;
}): PercussionMap | null {
  const found = input.maps.find(
    (m) => String(m.instrumentId) === String(input.instrumentId)
  );
  return found ? clonePercussionMap(found) : null;
}

export function findPercussionSound(input: {
  map: PercussionMap;
  soundId: string;
}): PercussionSoundDefinition | null {
  const found = input.map.sounds.find(
    (s) => String(s.id) === String(input.soundId)
  );
  return found ?? null;
}

/**
 * Derive staff position / notehead / label for engraving.
 * Never returns y-coordinates, glyph IDs, or MIDI numbers.
 */
export function resolvePercussionNotationProjection(input: {
  note: Pick<
    Note,
    "pitch" | "percussionSoundId" | "percussionNotehead"
  >;
  map: PercussionMap;
}): PercussionNotationProjection | null {
  const soundId = input.note.percussionSoundId;
  if (!soundId) return null;
  const sound = findPercussionSound({
    map: input.map,
    soundId: String(soundId),
  });
  if (!sound) return null;

  const notehead: PercussionNoteheadKind =
    input.note.percussionNotehead ?? sound.display.notehead;
  const stemDirection: PercussionStemDirection =
    sound.display.stemDirection ?? "auto";

  return {
    percussionSoundId: sound.id,
    pitched: sound.pitched,
    staffLine:
      sound.display.staffLine !== undefined ? sound.display.staffLine : null,
    notehead,
    stemDirection,
    label: sound.display.label ?? sound.shortName ?? sound.name,
    canonicalPitch: sound.pitched ? input.note.pitch : null,
    noRenderedY: true,
    noMidiMapping: true,
  };
}

/**
 * Derive instrument-change / performer-change text for engraving (Phase 4.3).
 * Prefer explicit displayText; else sound labels. Never returns MIDI or y.
 */
export function resolvePercussionInstrumentChangeText(input: {
  explicitDisplayText?: string | null;
  toSound?: PercussionSoundDefinition | null;
  fromSound?: PercussionSoundDefinition | null;
}): string | null {
  const explicit = input.explicitDisplayText?.trim();
  if (explicit) return explicit;
  const toLabel =
    input.toSound?.display.label ??
    input.toSound?.shortName ??
    input.toSound?.name;
  if (!toLabel) return null;
  const fromLabel =
    input.fromSound?.display.label ??
    input.fromSound?.shortName ??
    input.fromSound?.name;
  if (fromLabel) return `${fromLabel} to ${toLabel}`;
  return `to ${toLabel}`;
}

/** Deterministic default single-line unpitched map. */
export function buildDefaultUnpitchedPercussionMap(input: {
  instrumentId: string;
  mapId?: string;
  soundId?: string;
  name: string;
  shortName?: string;
  notehead?: PercussionNoteheadKind;
  staffLine?: number;
}): PercussionMap {
  const instrumentId = input.instrumentId as PercussionMap["instrumentId"];
  const soundId = asPercussionSoundId(
    input.soundId ?? `ps:${String(input.instrumentId)}:primary`
  );
  return {
    id: asPercussionMapId(
      input.mapId ?? `pm:${String(input.instrumentId)}`
    ),
    instrumentId,
    staffLineCount: 1,
    sounds: [
      {
        id: soundId,
        instrumentId,
        name: input.name,
        shortName: input.shortName,
        pitched: false,
        display: {
          staffLine: input.staffLine ?? 0,
          notehead: input.notehead ?? "normal",
          stemDirection: "auto",
          label: input.shortName ?? input.name,
        },
      },
    ],
  };
}

/** Deterministic pitched percussion map (timpani / glockenspiel). */
export function buildDefaultPitchedPercussionMap(input: {
  instrumentId: string;
  mapId?: string;
  name: string;
  shortName?: string;
}): PercussionMap {
  const instrumentId = input.instrumentId as PercussionMap["instrumentId"];
  return {
    id: asPercussionMapId(
      input.mapId ?? `pm:${String(input.instrumentId)}`
    ),
    instrumentId,
    staffLineCount: 5,
    sounds: [
      {
        id: asPercussionSoundId(`ps:${String(input.instrumentId)}:pitched`),
        instrumentId,
        name: input.name,
        shortName: input.shortName,
        pitched: true,
        display: {
          notehead: "normal",
          stemDirection: "auto",
          label: input.shortName ?? input.name,
        },
      },
    ],
  };
}

/** Multi-line map with several unpitched sounds on one staff. */
export function buildMultiLinePercussionMap(input: {
  instrumentId: string;
  mapId?: string;
  staffLineCount: number;
  sounds: Array<{
    id?: string;
    name: string;
    shortName?: string;
    staffLine: number;
    notehead?: PercussionNoteheadKind;
  }>;
}): PercussionMap {
  const instrumentId = input.instrumentId as PercussionMap["instrumentId"];
  return {
    id: asPercussionMapId(
      input.mapId ?? `pm:${String(input.instrumentId)}`
    ),
    instrumentId,
    staffLineCount: input.staffLineCount,
    sounds: input.sounds.map((s, index) => ({
      id: asPercussionSoundId(
        s.id ?? `ps:${String(input.instrumentId)}:${index + 1}`
      ),
      instrumentId,
      name: s.name,
      shortName: s.shortName,
      pitched: false,
      display: {
        staffLine: s.staffLine,
        notehead: s.notehead ?? "normal",
        stemDirection: "auto" as const,
        label: s.shortName ?? s.name,
      },
    })),
  };
}

export function cleanupNotesForRemovedPercussionSounds(input: {
  notes: readonly Note[];
  removedSoundIds: readonly string[];
}): { nextNotes: Note[]; clearedNoteIds: string[] } {
  const removed = new Set(input.removedSoundIds.map(String));
  const clearedNoteIds: string[] = [];
  const nextNotes = input.notes.map((n) => {
    if (n.percussionSoundId && removed.has(String(n.percussionSoundId))) {
      clearedNoteIds.push(String(n.id));
      const { percussionSoundId: _removed, ...rest } = n;
      void _removed;
      return { ...rest };
    }
    return { ...n };
  });
  return { nextNotes, clearedNoteIds };
}

export function cleanupPercussionMapsForRemovedInstrument(input: {
  maps: readonly PercussionMap[];
  removedInstrumentId: string;
}): { nextMaps: PercussionMap[]; removedMapIds: string[] } {
  const removedMapIds: string[] = [];
  const nextMaps: PercussionMap[] = [];
  for (const map of input.maps) {
    if (String(map.instrumentId) === String(input.removedInstrumentId)) {
      removedMapIds.push(String(map.id));
      continue;
    }
    nextMaps.push(clonePercussionMap(map));
  }
  return { nextMaps, removedMapIds };
}
