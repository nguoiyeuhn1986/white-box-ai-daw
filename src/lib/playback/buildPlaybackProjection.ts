/**
 * Phase 6.1 — Build canonical playback projection (pure, deterministic).
 */

import type { MeasureId } from "@/types/orchestralScore";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing/timelineRemap";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
} from "./diagnostics";
import { computePlaybackSourceFingerprint } from "./fingerprint";
import { derivedPlaybackProjectionId } from "./identity";
import { normalizePlaybackProjection } from "./normalizePlaybackProjection";
import { projectCanonicalNotes } from "./projectCanonicalNotes";
import { projectPlaybackControlEvents } from "./projectPlaybackControlEvents";
import { resolvePlaybackRange } from "./resolvePlaybackRange";
import {
  buildPlaybackRoutingProjection,
  validatePlaybackConfiguration,
} from "./routingProjection";
import { projectPlaybackTempoMap } from "./tempoProjection";
import { validatePlaybackProjection } from "./validatePlaybackProjection";
import type { PlaybackProjection, PlaybackProjectionInput } from "./types";

export function buildPlaybackProjection(
  input: PlaybackProjectionInput
): PlaybackProjection {
  const diagnostics: PlaybackDiagnostic[] = [];
  const { snapshot, request, configuration } = input;

  if (request.documentId !== snapshot.documentId) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CONFIGURATION_INVALID,
        "error",
        "Request documentId does not match snapshot",
        [request.documentId, snapshot.documentId]
      )
    );
  }

  if (request.scoreRevision !== snapshot.scoreRevision) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_REVISION_STALE,
        "error",
        `Expected revision ${request.scoreRevision}, snapshot is ${snapshot.scoreRevision}`,
        [String(request.scoreRevision), String(snapshot.scoreRevision)]
      )
    );
  }

  diagnostics.push(...validatePlaybackConfiguration(configuration));

  const fallbackTs = input.fallbackTimeSignature ?? "4/4";
  const meterMap = buildEffectiveMeterMap(
    snapshot.timeline,
    input.scoreEvents,
    fallbackTs
  );
  const topologyBuilt = buildTimelineDurationTopology({
    timeline: snapshot.timeline,
    meterMap,
    defaultTimeSignature: {
      numerator: 4,
      denominator: 4,
    },
  });

  if (!topologyBuilt.ok || !topologyBuilt.topology) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIMELINE_INVALID,
        "error",
        "Failed to build timeline topology",
        []
      )
    );
    diagnostics.push(...topologyBuilt.diagnostics.map((d) =>
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIMELINE_INVALID,
        d.severity === "error" ? "error" : "warning",
        d.message,
        d.entityIds
      )
    ));
    const fingerprint = computePlaybackSourceFingerprint({
      documentId: request.documentId,
      scoreRevision: request.scoreRevision,
      range: request.range,
      instrumentIds: request.instrumentIds?.map(String),
      playbackConfigurationId: String(request.playbackConfigurationId),
    });
    return normalizePlaybackProjection(
      Object.freeze({
        id: derivedPlaybackProjectionId(
          request.documentId,
          request.scoreRevision,
          fingerprint
        ),
        documentId: request.documentId,
        sourceRevision: request.scoreRevision,
        sourceFingerprint: fingerprint,
        range: Object.freeze({
          type: request.range.type,
          start: Object.freeze({
            measureId: "" as MeasureId,
            position: Object.freeze({ numerator: 0, denominator: 1 }),
          }),
          end: Object.freeze({
            measureId: "" as MeasureId,
            position: Object.freeze({ numerator: 0, denominator: 1 }),
          }),
          startOffset: Object.freeze({ numerator: 0, denominator: 1 }),
          endOffset: Object.freeze({ numerator: 0, denominator: 1 }),
        }),
        tempoIndex: Object.freeze([]),
        events: Object.freeze([]),
        controlEvents: Object.freeze([]),
        routing: Object.freeze({
          graphId: configuration.routingGraphId,
          assignments: Object.freeze([]),
          noteTargets: Object.freeze({}),
        }),
        diagnostics: sortPlaybackDiagnostics(diagnostics),
      })
    );
  }

  const topology = topologyBuilt.topology;
  const measureOrder = [...topology.measures]
    .sort((a, b) => a.order - b.order)
    .map((m) => m.measureId);

  const rangeResult = resolvePlaybackRange({
    range: request.range,
    topology,
    measureOrder,
  });
  diagnostics.push(...rangeResult.diagnostics);

  const resolvedRange =
    rangeResult.resolved ??
    Object.freeze({
      type: request.range.type,
      start: Object.freeze({
        measureId: measureOrder[0]!,
        position: Object.freeze({ numerator: 0, denominator: 1 }),
      }),
      end: Object.freeze({
        measureId: measureOrder[measureOrder.length - 1]!,
        position: Object.freeze({ numerator: 1, denominator: 1 }),
      }),
      startOffset: Object.freeze({ numerator: 0, denominator: 1 }),
      endOffset: Object.freeze({ numerator: 1, denominator: 1 }),
    });

  const tempoIndex = projectPlaybackTempoMap({
    scoreEvents: input.scoreEvents,
    topology,
    measureOrder,
    fallbackTempo: input.fallbackTempo,
  });

  const routingResult = buildPlaybackRoutingProjection({
    configuration,
    noteInstrumentIds: snapshot.instruments.map((i) => i.id),
  });
  diagnostics.push(...routingResult.diagnostics);

  const noteProjection = projectCanonicalNotes({
    projectionInput: input,
    topology,
    resolvedRange,
    routing: routingResult.routing,
    measureOrder,
  });
  diagnostics.push(...noteProjection.diagnostics);

  const controlProjection = projectPlaybackControlEvents({
    snapshot,
    topology,
    resolvedRange,
    measureOrder,
  });
  diagnostics.push(...controlProjection.diagnostics);

  const fingerprint = computePlaybackSourceFingerprint({
    documentId: request.documentId,
    scoreRevision: request.scoreRevision,
    range: request.range,
    instrumentIds: request.instrumentIds?.map(String),
    playbackConfigurationId: String(request.playbackConfigurationId),
  });

  const projection: PlaybackProjection = Object.freeze({
    id: derivedPlaybackProjectionId(
      request.documentId,
      request.scoreRevision,
      fingerprint
    ),
    documentId: request.documentId,
    sourceRevision: request.scoreRevision,
    sourceFingerprint: fingerprint,
    range: resolvedRange,
    tempoIndex,
    events: noteProjection.events,
    controlEvents: controlProjection.controlEvents,
    routing: routingResult.routing,
    diagnostics: sortPlaybackDiagnostics(diagnostics),
  });

  const validated = normalizePlaybackProjection(projection);
  const validationDiagnostics = validatePlaybackProjection(validated);
  if (validationDiagnostics.length > 0) {
    return normalizePlaybackProjection({
      ...validated,
      diagnostics: sortPlaybackDiagnostics([
        ...validated.diagnostics,
        ...validationDiagnostics,
      ]),
    });
  }

  return validated;
}
