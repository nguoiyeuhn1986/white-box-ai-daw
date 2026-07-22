/**
 * Phase 7.3 — Semantic validation for Standard MIDI projections.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { StandardMidiExportProjection } from "./types";

export function validateStandardMidiProjection(
  projection: StandardMidiExportProjection
): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  if (projection.format !== 1) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MIDI_SERIALIZATION_FAILED,
        "error",
        `Unsupported MIDI format ${projection.format}`,
        []
      )
    );
  }
  if (projection.ticksPerQuarter <= 0) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MIDI_PPQ_NOT_REPRESENTABLE,
        "error",
        "ticksPerQuarter must be positive",
        []
      )
    );
  }
  for (const track of projection.tracks) {
    let previousTick = -1;
    for (const event of track.events) {
      if (event.tick < previousTick) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.MIDI_EVENT_ORDER_INVALID,
            "error",
            `Track ${track.id} has out-of-order events`,
            [track.id]
          )
        );
      }
      previousTick = event.tick;
    }
    if (!track.events.some((event) => event.kind === "endOfTrack")) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MIDI_SERIALIZATION_FAILED,
          "error",
          `Track ${track.id} is missing end-of-track`,
          [track.id]
        )
      );
    }
  }
  return diagnostics;
}
