/**
 * Phase 4.8 — Validate percussion maps and note associations (pure).
 */

import type { InstrumentDefinition } from "@/types/orchestralScore";
import type { Note } from "@/types/music";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  isPercussionNoteheadKind,
  type PercussionMap,
  type PercussionNoteheadKind,
  type PercussionSoundDefinition,
} from "./percussionMapTypes";

export function validatePercussionMap(input: {
  map: PercussionMap;
  instruments: readonly InstrumentDefinition[];
  existingMaps?: readonly PercussionMap[];
  excludeMapId?: string;
}): { ok: boolean; diagnostics: TopologyDiagnostic[] } {
  const diagnostics: TopologyDiagnostic[] = [];
  const map = input.map;

  if (!String(map.id ?? "").trim()) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_INVALID,
        "error",
        "PercussionMap id is required"
      )
    );
  }

  const instrument = input.instruments.find(
    (i) => String(i.id) === String(map.instrumentId)
  );
  if (!instrument) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Percussion map instrument not found: ${String(map.instrumentId)}`,
        [String(map.instrumentId)]
      )
    );
  } else if (instrument.family !== "percussion") {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_INVALID,
        "error",
        "Percussion maps require a percussion-family instrument",
        [String(map.instrumentId)]
      )
    );
  }

  if (
    !Number.isInteger(map.staffLineCount) ||
    map.staffLineCount < 1 ||
    map.staffLineCount > 12
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_INVALID,
        "error",
        `Invalid staffLineCount: ${String(map.staffLineCount)}`,
        [String(map.id)]
      )
    );
  }

  const seen = new Set<string>();
  for (const sound of map.sounds) {
    const soundDiag = validatePercussionSoundDefinition({
      sound,
      map,
    });
    diagnostics.push(...soundDiag.diagnostics);
    const key = String(sound.id);
    if (seen.has(key)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_DUPLICATE_SOUND,
          "error",
          `Duplicate percussion sound id: ${key}`,
          [key]
        )
      );
    }
    seen.add(key);
    if (String(sound.instrumentId) !== String(map.instrumentId)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_INVALID,
          "error",
          "Sound instrumentId must match map instrumentId",
          [key, String(sound.instrumentId)]
        )
      );
    }
  }

  const unpitched = map.sounds.filter((s) => !s.pitched);
  const pitched = map.sounds.filter((s) => s.pitched);
  if (unpitched.length > 0 && pitched.length > 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_SEMANTICS_CONFLICT,
        "error",
        "Percussion map cannot mix pitched and unpitched sounds",
        [String(map.id)]
      )
    );
  }

  const dupMap = (input.existingMaps ?? []).find(
    (m) =>
      String(m.id) === String(map.id) &&
      String(m.id) !== String(input.excludeMapId ?? "")
  );
  if (dupMap) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_INVALID,
        "error",
        `Duplicate PercussionMapId: ${String(map.id)}`,
        [String(map.id)]
      )
    );
  }

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics,
  };
}

export function validatePercussionSoundDefinition(input: {
  sound: PercussionSoundDefinition;
  map: Pick<PercussionMap, "staffLineCount" | "id">;
}): { ok: boolean; diagnostics: TopologyDiagnostic[] } {
  const diagnostics: TopologyDiagnostic[] = [];
  const sound = input.sound;

  if (!String(sound.id ?? "").trim()) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_INVALID,
        "error",
        "PercussionSound id is required"
      )
    );
  }
  if (!String(sound.name ?? "").trim()) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_MAP_INVALID,
        "error",
        "PercussionSound name is required",
        [String(sound.id)]
      )
    );
  }
  if (!isPercussionNoteheadKind(sound.display.notehead)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_NOTEHEAD_INVALID,
        "error",
        `Unsupported notehead: ${String(sound.display.notehead)}`,
        [String(sound.id)]
      )
    );
  }

  if (!sound.pitched) {
    if (sound.display.staffLine === undefined) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_STAFF_LINE_INVALID,
          "error",
          "Unpitched sounds require staffLine",
          [String(sound.id)]
        )
      );
    } else if (
      !Number.isInteger(sound.display.staffLine) ||
      sound.display.staffLine < 0 ||
      sound.display.staffLine >= input.map.staffLineCount
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_STAFF_LINE_INVALID,
          "error",
          `Staff line ${String(sound.display.staffLine)} out of range for ${input.map.staffLineCount}-line staff`,
          [String(sound.id)]
        )
      );
    }
  } else if (
    sound.display.staffLine !== undefined &&
    (sound.display.staffLine < 0 ||
      sound.display.staffLine >= input.map.staffLineCount)
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_STAFF_LINE_INVALID,
        "error",
        `Staff line ${String(sound.display.staffLine)} out of range`,
        [String(sound.id)]
      )
    );
  }

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics,
  };
}

export function validateNotePercussionAssociation(input: {
  note: Pick<Note, "id" | "pitch" | "percussionSoundId" | "percussionNotehead">;
  map: PercussionMap | null;
  instrumentFamily?: string;
}): { ok: boolean; diagnostics: TopologyDiagnostic[] } {
  const diagnostics: TopologyDiagnostic[] = [];
  const soundId = input.note.percussionSoundId;
  if (!soundId) {
    return { ok: true, diagnostics };
  }
  if (!input.map) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_SOUND_NOT_FOUND,
        "error",
        "Note references percussionSoundId without an active percussion map",
        [String(input.note.id), String(soundId)]
      )
    );
    return { ok: false, diagnostics };
  }
  const sound = input.map.sounds.find((s) => String(s.id) === String(soundId));
  if (!sound) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_SOUND_NOT_FOUND,
        "error",
        `Percussion sound not in map: ${String(soundId)}`,
        [String(soundId)]
      )
    );
  } else if (
    sound.pitched === false &&
    input.note.pitch &&
    !/^perc:/i.test(input.note.pitch) &&
    // Unpitched notes may retain a placeholder pitch string for storage
    // compatibility; do not treat ordinary tonal pitch as semantic for unpitched.
    false
  ) {
    // reserved — pitched/unpitched conflict checked at map level
  }

  if (
    input.note.percussionNotehead &&
    !isPercussionNoteheadKind(input.note.percussionNotehead)
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_NOTEHEAD_INVALID,
        "error",
        `Unsupported notehead override: ${String(input.note.percussionNotehead)}`,
        [String(input.note.id)]
      )
    );
  }

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics,
  };
}

export function assertNoForbiddenPercussionPersistence(
  value: unknown
): boolean {
  const serialized = JSON.stringify(value);
  const forbidden = [
    '"glyphId"',
    '"svgPath"',
    '"renderedY"',
    '"yCoordinate"',
    '"sampleName"',
    '"midiNote"',
    '"midiNumber"',
  ];
  return !forbidden.some((token) => serialized.includes(token));
}

export type { PercussionNoteheadKind };
