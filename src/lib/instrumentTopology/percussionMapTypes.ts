/**
 * Phase 4.8 — Canonical pitched / unpitched percussion mapping.
 * Semantic sound identity + notation display policy only.
 * Never persist glyph IDs, SVG paths, y-coordinates, sample names, or MIDI numbers.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import {
  asPercussionMapId,
  asPercussionSoundId,
  type PercussionMapId,
  type PercussionSoundId,
} from "@/lib/orchestralSemantics/types";

export type { PercussionMapId, PercussionSoundId };
export { asPercussionMapId, asPercussionSoundId };

export type PercussionNoteheadKind =
  | "normal"
  | "x"
  | "diamond"
  | "triangle"
  | "slash"
  | "circleX"
  | "invertedTriangle";

export const PERCUSSION_NOTEHEAD_KINDS: readonly PercussionNoteheadKind[] =
  Object.freeze([
    "normal",
    "x",
    "diamond",
    "triangle",
    "slash",
    "circleX",
    "invertedTriangle",
  ]);

export type PercussionStemDirection = "auto" | "up" | "down";

export type PercussionSoundDisplay = {
  /** Staff line index (0 = bottom). Required for unpitched; optional for pitched. */
  staffLine?: number;
  notehead: PercussionNoteheadKind;
  stemDirection?: PercussionStemDirection;
  label?: string;
};

/**
 * Semantic percussion sound — not a MIDI pitch and not a rendered coordinate.
 */
export type PercussionSoundDefinition = {
  id: PercussionSoundId;
  instrumentId: InstrumentId;
  name: string;
  shortName?: string;
  pitched: boolean;
  display: PercussionSoundDisplay;
};

/**
 * Notation map for one project percussion instrument.
 * Owns sound definitions; never stores rendered geometry or playback data.
 */
export type PercussionMap = {
  id: PercussionMapId;
  instrumentId: InstrumentId;
  /** Number of staff lines (1 = single-line, 5 = standard, etc.). */
  staffLineCount: number;
  sounds: PercussionSoundDefinition[];
};

export type PercussionSoundRemovalPolicy =
  | "clearReferences"
  | "rejectIfReferenced";

export function clonePercussionSoundDisplay(
  display: PercussionSoundDisplay
): PercussionSoundDisplay {
  return {
    staffLine: display.staffLine,
    notehead: display.notehead,
    stemDirection: display.stemDirection,
    label: display.label,
  };
}

export function clonePercussionSoundDefinition(
  sound: PercussionSoundDefinition
): PercussionSoundDefinition {
  return {
    id: sound.id,
    instrumentId: sound.instrumentId,
    name: sound.name,
    shortName: sound.shortName,
    pitched: sound.pitched,
    display: clonePercussionSoundDisplay(sound.display),
  };
}

export function clonePercussionMap(map: PercussionMap): PercussionMap {
  return {
    id: map.id,
    instrumentId: map.instrumentId,
    staffLineCount: map.staffLineCount,
    sounds: map.sounds.map(clonePercussionSoundDefinition),
  };
}

/** Derived notation view — never persisted as geometry. */
export type PercussionNotationProjection = {
  percussionSoundId: PercussionSoundId;
  pitched: boolean;
  staffLine: number | null;
  notehead: PercussionNoteheadKind;
  stemDirection: PercussionStemDirection;
  label: string | null;
  /** Canonical pitch retained for pitched percussion; null for unpitched. */
  canonicalPitch: string | null;
  noRenderedY: true;
  noMidiMapping: true;
};

export function isPercussionNoteheadKind(
  value: string
): value is PercussionNoteheadKind {
  return (PERCUSSION_NOTEHEAD_KINDS as readonly string[]).includes(value);
}
