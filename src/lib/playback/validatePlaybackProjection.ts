/**
 * Phase 6.1 — Validate playback projection integrity.
 */

import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { PlaybackProjection } from "./types";

export function validatePlaybackProjection(
  projection: PlaybackProjection
): readonly PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];
  const eventIds = new Set<string>();
  const sourceNoteIds = new Set<string>();

  for (const event of projection.events) {
    const id = String(event.id);
    if (eventIds.has(id)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_PROJECTION_EVENT_DUPLICATE,
          "error",
          `Duplicate playback event id "${id}"`,
          [id]
        )
      );
    }
    eventIds.add(id);

    if (event.kind === "note" || event.kind === "percussion") {
      sourceNoteIds.add(String(event.sourceNoteId));
      if (event.soundingPitch && event.soundingPitch.domain !== "concert") {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOUNDING_PITCH_INVALID,
            "error",
            `Event "${id}" sounding pitch must be concert domain`,
            [id]
          )
        );
      }
      if (!event.routingTargetId) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_TARGET_MISSING,
            "warning",
            `Event "${id}" missing routing target`,
            [id]
          )
        );
      }
    }

    if (event.kind === "chord") {
      for (const n of event.notes) {
        sourceNoteIds.add(String(n.sourceNoteId));
      }
    }
  }

  for (const ctrl of projection.controlEvents) {
    if (!ctrl.id) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CONTROL_EVENT_INVALID,
          "error",
          "Control event missing id",
          []
        )
      );
    }
  }

  if (!projection.sourceFingerprint) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIMELINE_INVALID,
        "warning",
        "Projection missing source fingerprint",
        []
      )
    );
  }

  return sortPlaybackDiagnostics(diagnostics);
}

export function projectionHasBlockingErrors(
  diagnostics: readonly PlaybackDiagnostic[]
): boolean {
  return diagnostics.some((d) => d.severity === "error");
}
