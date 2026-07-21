/**
 * Phase 7.2 — Percussion display mapping for MusicXML.
 */

import type { PercussionMap } from "@/lib/instrumentTopology/percussionMapTypes";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { MusicXmlPitchProjection } from "./types";

const NOTEHEAD_MAP: Readonly<Record<string, string>> = Object.freeze({
  normal: "normal",
  x: "x",
  diamond: "diamond",
  triangle: "triangle",
  slash: "slash",
  circleX: "circle-x",
  invertedTriangle: "inverted triangle",
});

const DISPLAY_STEP_CYCLE = ["F", "C", "G", "D", "A", "E", "B"] as const;

export function noteheadKindToMusicXml(kind: string): string | undefined {
  return NOTEHEAD_MAP[kind];
}

export function unpitchedDisplayFromStaffLine(
  staffLine: number
): { displayStep: string; displayOctave: number } {
  const step = DISPLAY_STEP_CYCLE[staffLine % DISPLAY_STEP_CYCLE.length]!;
  const octave = 3 + Math.floor(staffLine / DISPLAY_STEP_CYCLE.length);
  return { displayStep: step, displayOctave: Math.min(6, Math.max(1, octave)) };
}

export function percussionPitchProjection(
  percussionSoundId: string | undefined,
  percussionMaps: readonly PercussionMap[] | undefined,
  instrumentId: string
): { pitch: MusicXmlPitchProjection; notehead?: string; diagnostics: ExportDiagnostic[] } {
  const diagnostics: ExportDiagnostic[] = [];
  if (!percussionSoundId || !percussionMaps?.length) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MUSICXML_PERCUSSION_MAPPING_INVALID,
        "warning",
        "Missing percussion sound mapping; using default unpitched display",
        [instrumentId]
      )
    );
    const fallback = unpitchedDisplayFromStaffLine(2);
    return {
      pitch: {
        kind: "unpitched",
        displayStep: fallback.displayStep,
        displayOctave: fallback.displayOctave,
      },
      diagnostics,
    };
  }

  for (const map of percussionMaps) {
    if (String(map.instrumentId) !== String(instrumentId)) continue;
    const sound = map.sounds.find((s) => String(s.id) === percussionSoundId);
    if (!sound) continue;
    if (sound.pitched) {
      return {
        pitch: {
          kind: "pitched",
          step: "C",
          octave: 4,
        },
        notehead: noteheadKindToMusicXml(sound.display.notehead),
        diagnostics,
      };
    }
    const line = sound.display.staffLine ?? 2;
    const display = unpitchedDisplayFromStaffLine(line);
    return {
      pitch: {
        kind: "unpitched",
        displayStep: display.displayStep,
        displayOctave: display.displayOctave,
        instrumentId: `P${String(sound.id).replace(/[^a-zA-Z0-9_-]/g, "-")}`,
      },
      notehead: noteheadKindToMusicXml(sound.display.notehead),
      diagnostics,
    };
  }

  diagnostics.push(
    exportDiagnostic(
      EXPORT_DIAGNOSTIC_CODES.MUSICXML_PERCUSSION_MAPPING_INVALID,
      "error",
      `Percussion sound ${percussionSoundId} not found for instrument ${instrumentId}`,
      [percussionSoundId, instrumentId]
    )
  );
  const fallback = unpitchedDisplayFromStaffLine(2, 5);
  return {
    pitch: {
      kind: "unpitched",
      displayStep: fallback.displayStep,
      displayOctave: fallback.displayOctave,
    },
    diagnostics,
  };
}
