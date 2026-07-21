/**
 * Phase 6.10 — Shared fixtures and helpers for the integration gate.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks, type Note, type TrackFamily, type Tracks } from "@/types/music";
import {
  asProjectId,
  type InstrumentDefinition,
} from "@/types/orchestralScore";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { countVisibleStaves } from "@/lib/orchestralScore/templates/symphonyStandard";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  buildPlaybackInterpretation,
  buildPlaybackProjection,
  buildPlaybackTempoMap,
  createDefaultInterpretationProfile,
  createDefaultPlaybackConfiguration,
  createBuiltinMockSampleLibraryRegistry,
  createFakeMonotonicClock,
  createMockPlaybackAudioBackend,
  createRealtimeSchedulerState,
  createTransportSession,
  defaultRoutingTargetForInstrument,
  resolveSampleLibraryAssignment,
  resolveSampleArticulation,
  type PlaybackProjectionInput,
  type PlaybackTempoMap,
} from "@/lib/playback";

export const PLAYBACK_MODULE_ROOT = join(process.cwd(), "src/lib/playback");
export const PLUGIN_HOST_MODULE_ROOT = join(process.cwd(), "src/lib/pluginHost");
export const PLAYBACK_UI_ROOT = join(process.cwd(), "src/components/playback");

export function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

export function readModuleSources(root: string, excludeTests = true): string {
  return readdirSync(root)
    .filter((f) => f.endsWith(".ts") && (!excludeTests || !f.includes("test")))
    .map((f) => stripComments(readFileSync(join(root, f), "utf8")))
    .join("\n");
}

export function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

export function buildMigratedFixture(options?: {
  notes?: Note[];
  projectId?: string;
}) {
  const notes =
    options?.notes ??
    [
      createNote({
        id: "n-cl-1",
        pitch: "D4",
        time: 0,
        duration: 1,
        velocity: 90,
        instrument: "clarinet",
        track: "woodwinds",
      }),
      createNote({
        id: "n-vn-1",
        pitch: "G4",
        time: 1,
        duration: 1,
        velocity: 80,
        instrument: "violin1",
        track: "strings",
      }),
    ];
  const tracks: Tracks = { ...emptyTracks(), woodwinds: [notes[0]!], strings: notes.slice(1) };
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId: asProjectId(options?.projectId ?? "phase610"),
  });
  return { migrated, tracks, notes };
}

export function playbackInput(
  migrated: ReturnType<typeof buildMigratedFixture>["migrated"],
  tracks: Tracks,
  overrides?: Partial<PlaybackProjectionInput["request"]>,
  snapshotOverrides?: Partial<PlaybackProjectionInput["snapshot"]>
): PlaybackProjectionInput {
  const doc = migrated.project.orchestralDocument!;
  const config = createDefaultPlaybackConfiguration({
    id: asPlaybackConfigurationId("cfg-610"),
    graphId: asPlaybackRoutingGraphId("rg-610"),
    instrumentIds: doc.instruments.map((i) => i.id),
  });
  return {
    snapshot: {
      documentId: "phase610",
      scoreRevision: 1,
      timeline: doc.timeline,
      instruments: doc.instruments,
      staves: doc.staves,
      staffTrackMappings: doc.staffTrackMappings,
      ...snapshotOverrides,
    },
    tracks,
    scoreEvents: migrated.project.scoreEvents,
    noteRouting: { assignments: {}, contentFingerprint: "", staleHeuristicNoteIds: [] },
    request: {
      documentId: "phase610",
      scoreRevision: 1,
      range: { type: "fullScore" },
      playbackConfigurationId: config.id,
      ...overrides,
    },
    configuration: config,
  };
}

export function buildInterpretationStack(input: PlaybackProjectionInput) {
  const meterMap = buildEffectiveMeterMap(
    input.snapshot.timeline,
    input.scoreEvents,
    "4/4"
  );
  const topologyBuilt = buildTimelineDurationTopology({
    timeline: input.snapshot.timeline,
    meterMap,
  });
  if (!topologyBuilt.ok || !topologyBuilt.topology) {
    throw new Error("topology build failed");
  }
  const measureOrder = input.snapshot.timeline.measures.map((m) => m.id);
  const projection = buildPlaybackProjection(input);
  const interpretation = buildPlaybackInterpretation({
    projection,
    profile: createDefaultInterpretationProfile(),
    topology: topologyBuilt.topology,
    measureOrder,
  });
  const tempoMap = buildPlaybackTempoMap({
    scoreEvents: input.scoreEvents,
    topology: topologyBuilt.topology,
    measureOrder,
    fallbackTempo: 120,
  }).tempoMap;
  const routingTargets: Record<string, import("@/lib/playback").PlaybackRoutingTargetId> =
    {};
  for (const inst of input.snapshot.instruments) {
    routingTargets[String(inst.id)] = defaultRoutingTargetForInstrument(inst.id);
  }
  const registry = createBuiltinMockSampleLibraryRegistry();
  const sampleResolutions: Record<string, ReturnType<typeof resolveSampleArticulation>> =
    {};
  for (const event of interpretation.events) {
    const definition = input.snapshot.instruments.find(
      (inst) => String(inst.id) === String(event.instrumentId)
    );
    const registryInstrumentId =
      definition?.legacyTrackId ?? definition?.templateKey ?? "violin1";
    const assignment = resolveSampleLibraryAssignment({
      registry,
      instrumentId: event.instrumentId as import("@/types/orchestralScore").InstrumentId,
      registryInstrumentId,
    });
    sampleResolutions[String(event.sourceNoteId)] = resolveSampleArticulation({
      registry,
      note: event,
      registryInstrumentId,
      articulationMap: assignment.assignment
        ? registry.articulationMaps[String(assignment.assignment.articulationMapId)]
        : undefined,
    });
  }
  return {
    projection,
    interpretation,
    tempoMap,
    topology: topologyBuilt.topology,
    measureOrder,
    routingTargets,
    sampleResolutions,
    registry,
    configuration: input.configuration,
  };
}

export function symphonyOrchestraDocument(projectId = "phase610-soak"): {
  instruments: InstrumentDefinition[];
  staffCount: number;
} {
  const built = buildSymphonyStandardTemplate(projectId);
  return {
    instruments: built.instruments,
    staffCount: countVisibleStaves(projectId),
  };
}

export function buildSoakTracks(
  instruments: readonly InstrumentDefinition[],
  options?: { notesPerInstrument?: number; beatsPerNote?: number }
): Tracks {
  const notesPerInstrument = options?.notesPerInstrument ?? 200;
  const beatsPerNote = options?.beatsPerNote ?? 0.25;
  const tracks = emptyTracks();
  for (const inst of instruments) {
    if (!inst.visible) continue;
    const legacy = inst.legacyTrackId ?? inst.templateKey;
    const family = inst.family;
    const trackKey: TrackFamily =
      family === "woodwinds"
        ? "woodwinds"
        : family === "brass"
          ? "brass"
          : family === "percussion"
            ? "percussion"
            : "strings";
    const bucket = tracks[trackKey];
    for (let i = 0; i < notesPerInstrument; i++) {
      bucket.push(
        createNote({
          id: `soak-${String(inst.id)}-${i}`,
          pitch: "C4",
          time: i * beatsPerNote,
          duration: beatsPerNote,
          velocity: 70 + (i % 20),
          instrument: legacy as never,
          track: trackKey,
        })
      );
    }
  }
  return tracks;
}

export function virtualClockSession(tempoMap: PlaybackTempoMap, topology: import("@/lib/structuralEditing/timelineTypes").TimelineDurationTopology, measureOrder: readonly import("@/types/orchestralScore").MeasureId[]) {
  const clock = createFakeMonotonicClock(0);
  const backend = createMockPlaybackAudioBackend({ clock });
  const session = createTransportSession({
    measureId: measureOrder[0],
  });
  const scheduler = createRealtimeSchedulerState();
  return { clock, backend, session, scheduler, tempoMap, topology, measureOrder };
}
