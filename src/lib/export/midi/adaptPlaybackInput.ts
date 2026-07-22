/**
 * Phase 7.3 — Adapt export snapshots for Phase 6 interpretation (no transport).
 */

import { emptyTracks, type Note, type Tracks } from "@/types/music";
import type { CanonicalExportSnapshot } from "@/lib/export/types";
import type {
  PlaybackConfiguration,
  PlaybackDocumentSnapshot,
  PlaybackProjectionInput,
  PlaybackProjectionRequest,
} from "@/lib/playback/types";
import {
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
} from "@/lib/playback/identity";
import { createDefaultPlaybackConfiguration } from "@/lib/playback/routingProjection";

export function tracksFromExportNotation(
  snapshot: CanonicalExportSnapshot
): Tracks {
  const tracks = emptyTracks();
  for (const note of snapshot.notation.notes) {
    const legacyInstrument =
      snapshot.instruments.find((inst) => String(inst.id) === String(note.instrumentId))
        ?.legacyTrackId ?? String(note.instrumentId);
    const reconstructed: Note = {
      id: String(note.id),
      pitch: note.pitch,
      time: note.time,
      duration: note.duration,
      velocity: note.velocity,
      instrument: legacyInstrument,
      track: note.trackFamily,
      percussionSoundId: note.percussionSoundId as never,
    };
    tracks[note.trackFamily].push(reconstructed);
  }
  return tracks;
}

export function playbackDocumentFromExportSnapshot(
  snapshot: CanonicalExportSnapshot
): PlaybackDocumentSnapshot {
  const documentInstruments = snapshot.instruments.map((inst) => ({
    id: inst.id,
    templateKey: inst.templateKey,
    displayName: inst.displayName,
    shortName: inst.shortName,
    family: inst.family,
    scoreOrder: inst.scoreOrder,
    staffTemplates: [],
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible: inst.visible,
    legacyTrackId: inst.legacyTrackId,
  }));
  return {
    documentId: snapshot.documentId,
    scoreRevision: snapshot.sourceRevision,
    timeline: {
      measures: snapshot.measures.map((measure) => ({
        id: measure.id,
        order: measure.order,
        implicit: measure.implicit,
        timeSignature: measure.timeSignature,
      })),
    },
    instruments: documentInstruments as PlaybackDocumentSnapshot["instruments"],
    staves: [...snapshot.orchestralSemantics.staves],
    staffTrackMappings: [...snapshot.orchestralSemantics.staffTrackMappings],
    instrumentChanges: snapshot.orchestralSemantics.instrumentChanges,
    expressiveMarks: snapshot.notation.expressiveMarks,
    performanceMarks: snapshot.notation.performanceMarks,
    percussionMaps: snapshot.orchestralSemantics.percussionMaps,
    pitchDisplay: "concert",
  };
}

export function defaultMidiPlaybackConfiguration(
  snapshot: CanonicalExportSnapshot
): PlaybackConfiguration {
  return createDefaultPlaybackConfiguration({
    id: asPlaybackConfigurationId("midi-export"),
    graphId: asPlaybackRoutingGraphId("midi-export-graph"),
    instrumentIds: snapshot.instruments.map((inst) => inst.id),
  });
}

export function buildPlaybackInputFromExportSnapshot(
  snapshot: CanonicalExportSnapshot
): PlaybackProjectionInput {
  const request: PlaybackProjectionRequest = {
    documentId: snapshot.documentId,
    scoreRevision: snapshot.sourceRevision,
    range: { type: "fullScore" },
    playbackConfigurationId: asPlaybackConfigurationId("midi-export"),
  };
  return {
    snapshot: playbackDocumentFromExportSnapshot(snapshot),
    tracks: tracksFromExportNotation(snapshot),
    scoreEvents: snapshot.scoreEvents,
    noteRouting: snapshot.notation.noteRouting,
    request,
    configuration: defaultMidiPlaybackConfiguration(snapshot),
    fallbackTimeSignature: snapshot.metadata.timeSignature,
    fallbackTempo: snapshot.metadata.globalTempo,
  };
}
