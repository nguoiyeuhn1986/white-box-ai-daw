/**
 * Phase 6.1 — Playback routing projection from project configuration.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import {
  asPlaybackRoutingTargetId,
  type PlaybackRoutingGraphId,
  type PlaybackRoutingTargetId,
} from "./identity";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type {
  PlaybackConfiguration,
  PlaybackInstrumentAssignment,
  PlaybackRoutingProjection,
} from "./types";

export function defaultRoutingTargetForInstrument(
  instrumentId: InstrumentId
): PlaybackRoutingTargetId {
  return asPlaybackRoutingTargetId(`rt-${String(instrumentId)}`);
}

export function buildPlaybackRoutingProjection(input: {
  configuration: PlaybackConfiguration;
  noteInstrumentIds: readonly InstrumentId[];
}): {
  routing: PlaybackRoutingProjection;
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const assignmentByInstrument = new Map<string, PlaybackRoutingTargetId>();

  const sortedAssignments = [...input.configuration.instrumentAssignments].sort(
    (a, b) => String(a.instrumentId).localeCompare(String(b.instrumentId))
  );

  for (const assignment of sortedAssignments) {
    assignmentByInstrument.set(
      String(assignment.instrumentId),
      assignment.routingTargetId
    );
  }

  const noteTargets: Record<string, PlaybackRoutingTargetId> = {};
  const uniqueInstruments = [
    ...new Set(input.noteInstrumentIds.map(String)),
  ].sort();

  for (const instrumentKey of uniqueInstruments) {
    const target = assignmentByInstrument.get(instrumentKey);
    if (!target) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_TARGET_MISSING,
          "warning",
          `No routing target configured for instrument "${instrumentKey}"`,
          [instrumentKey]
        )
      );
    }
  }

  for (const noteInstrument of input.noteInstrumentIds) {
    const key = String(noteInstrument);
    const target =
      assignmentByInstrument.get(key) ?? defaultRoutingTargetForInstrument(noteInstrument);
    noteTargets[key] = target;
  }

  const routing: PlaybackRoutingProjection = Object.freeze({
    graphId: input.configuration.routingGraphId,
    assignments: Object.freeze(sortedAssignments),
    noteTargets: Object.freeze(noteTargets),
  });

  return { routing, diagnostics };
}

export function resolveNoteRoutingTarget(
  routing: PlaybackRoutingProjection,
  instrumentId: InstrumentId
): PlaybackRoutingTargetId {
  return (
    routing.noteTargets[String(instrumentId)] ??
    defaultRoutingTargetForInstrument(instrumentId)
  );
}

export function validatePlaybackConfiguration(
  configuration: PlaybackConfiguration
): readonly PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];
  if (!configuration.id || !configuration.name) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CONFIGURATION_INVALID,
        "error",
        "Playback configuration requires id and name",
        [String(configuration.id)]
      )
    );
  }
  if (!configuration.routingGraphId) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CONFIGURATION_INVALID,
        "error",
        "Playback configuration requires routingGraphId",
        [String(configuration.id)]
      )
    );
  }
  const seen = new Set<string>();
  for (const assignment of configuration.instrumentAssignments) {
    const key = String(assignment.instrumentId);
    if (seen.has(key)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CONFIGURATION_INVALID,
          "warning",
          `Duplicate instrument assignment "${key}"`,
          [key]
        )
      );
    }
    seen.add(key);
  }
  return diagnostics;
}

export function createDefaultPlaybackConfiguration(input: {
  id: import("./identity").PlaybackConfigurationId;
  graphId: PlaybackRoutingGraphId;
  instrumentIds: readonly InstrumentId[];
}): PlaybackConfiguration {
  const instrumentAssignments: PlaybackInstrumentAssignment[] = [
    ...input.instrumentIds,
  ]
    .map(String)
    .sort()
    .map((id) => ({
      instrumentId: id as InstrumentId,
      routingTargetId: defaultRoutingTargetForInstrument(id as InstrumentId),
    }));

  return Object.freeze({
    id: input.id,
    name: "Default",
    routingGraphId: input.graphId,
    masterGainDb: 0,
    instrumentAssignments: Object.freeze(instrumentAssignments),
  });
}
