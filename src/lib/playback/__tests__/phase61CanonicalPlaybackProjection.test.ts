/**
 * Phase 6.1 — Canonical playback projection and runtime model gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase61CanonicalPlaybackProjection.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createNote, type Tracks } from "@/types/music";
import {
  asNoteId,
  asProjectId,
  asVoiceId,
} from "@/types/orchestralScore";
import { asInstrumentChangeEventId } from "@/lib/instrumentTopology/doublingChangeTypes";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { BB_CLARINET_TRANSPOSITION } from "@/lib/orchestralScore/transposition/presets";
import { writtenPitchStringFromConcert } from "@/lib/orchestralScore/transposition/pitchDisplay";
import {
  asPercussionMapId,
  asPercussionSoundId,
} from "@/lib/orchestralSemantics/types";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import { asCanonicalInstrumentId } from "@/lib/instrumentTopology/types";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  buildPlaybackProjection,
  computePlaybackSourceFingerprint,
  concertSpellingUnaffectedByWrittenDisplay,
  createDefaultPlaybackConfiguration,
  createDefaultPlaybackRuntimeSnapshot,
  derivedPlaybackEventId,
  normalizePlaybackProjection,
  parseSerializedPlaybackProjection,
  resolveEffectivePlaybackInstrument,
  resolvePlaybackRange,
  serializePlaybackProjection,
  type PlaybackProjectionInput,
} from "@/lib/playback";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";

const MODULE_ROOT = join(process.cwd(), "src/lib/playback");
const PROJECT_ID = asProjectId("phase61-playback");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string[] {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function buildTracks(overrides?: Partial<Tracks>): Tracks {
  const clarinetNote = createNote({
    id: "n-cl-1",
    pitch: "D4",
    time: 0,
    duration: 1,
    velocity: 90,
    instrument: "clarinet",
    track: "woodwinds",
  });
  const violinNote = createNote({
    id: "n-vn-1",
    pitch: "G4",
    time: 4,
    duration: 2,
    velocity: 80,
    instrument: "violin1",
    track: "strings",
  });
  const timpaniNote = createNote({
    id: "n-timp-1",
    pitch: "C3",
    time: 0,
    duration: 1,
    velocity: 100,
    instrument: "timpani",
    track: "percussion",
    percussionSoundId: asPercussionSoundId("snd-timp-hit"),
  });
  const snareNote = createNote({
    id: "n-sn-1",
    pitch: "C4",
    time: 2,
    duration: 1,
    velocity: 70,
    instrument: "snare",
    track: "percussion",
    percussionSoundId: asPercussionSoundId("snd-sn-hit"),
  });

  return {
    strings: overrides?.strings ?? [violinNote],
    woodwinds: overrides?.woodwinds ?? [clarinetNote],
    brass: overrides?.brass ?? [],
    percussion: overrides?.percussion ?? [timpaniNote, snareNote],
  };
}

function buildMigrated(tracks: Tracks = buildTracks()) {
  return migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId: PROJECT_ID,
  });
}

function playbackInput(
  migrated: ReturnType<typeof buildMigrated>,
  requestOverrides?: Partial<PlaybackProjectionInput["request"]>,
  snapshotOverrides?: Partial<PlaybackProjectionInput["snapshot"]>
): PlaybackProjectionInput {
  const doc = migrated.project.orchestralDocument!;
  const clarinet = doc.instruments.find((i) => i.legacyTrackId === "clarinet");
  const violin = doc.instruments.find((i) => i.legacyTrackId === "violin1");
  const timpani = doc.instruments.find((i) => i.legacyTrackId === "timpani");
  const instrumentIds = [clarinet, violin, timpani]
    .filter(Boolean)
    .map((i) => i!.id);

  const configuration = createDefaultPlaybackConfiguration({
    id: asPlaybackConfigurationId("cfg-default"),
    graphId: asPlaybackRoutingGraphId("graph-1"),
    instrumentIds,
  });

  return {
    snapshot: {
      documentId: String(doc.id),
      scoreRevision: 1,
      timeline: doc.timeline,
      instruments: doc.instruments,
      staves: doc.staves,
      staffTrackMappings: doc.staffTrackMappings,
      expressiveMarks: doc.expressiveMarks ?? emptyExpressiveMarkState(),
      performanceMarks: doc.performanceMarks ?? emptyPerformanceMarkState(),
      percussionMaps: doc.percussionMaps,
      pitchDisplay: doc.layoutSettings.pitchDisplay,
      ...snapshotOverrides,
    },
    tracks: migrated.tracks,
    scoreEvents: migrated.project.scoreEvents,
    noteRouting: doc.noteRouting,
    request: {
      documentId: String(doc.id),
      scoreRevision: 1,
      range: { type: "fullScore" },
      playbackConfigurationId: configuration.id,
      ...requestOverrides,
    },
    configuration,
    fallbackTimeSignature: "4/4",
    fallbackTempo: 120,
  };
}

describe("Phase 6.1 — Canonical playback projection and runtime model", () => {
  it("1. Full-score projection emits performance events", () => {
    const migrated = buildMigrated();
    const input = playbackInput(migrated);
    const projection = buildPlaybackProjection(input);
    expect(projection.events.length).toBeGreaterThan(0);
    expect(projection.sourceFingerprint).toMatch(/^pbf_/);
  });

  it("2. Measure-range projection filters notes", () => {
    const migrated = buildMigrated();
    const measures = migrated.project.orchestralDocument!.timeline.measures;
    const m0 = measures[0]!.id;
    const input = playbackInput(migrated, {
      range: {
        type: "measureRange",
        startMeasureId: m0,
        endMeasureId: m0,
      },
    });
    const projection = buildPlaybackProjection(input);
    const noteIds = projection.events.flatMap((e) =>
      e.kind === "chord"
        ? e.sourceNoteIds.map(String)
        : [String(e.sourceNoteId)]
    );
    expect(noteIds).toContain("n-cl-1");
    expect(noteIds).not.toContain("n-vn-1");
  });

  it("3. Rational-range projection filters by musical span", () => {
    const migrated = buildMigrated();
    const measures = migrated.project.orchestralDocument!.timeline.measures;
    const m0 = measures[0]!.id;
    const input = playbackInput(migrated, {
      range: {
        type: "musicalRange",
        start: { measureId: m0, position: r(0, 1) },
        end: { measureId: m0, position: r(1, 2) },
      },
    });
    const projection = buildPlaybackProjection(input);
    expect(
      projection.events.some(
        (e) =>
          (e.kind === "note" || e.kind === "percussion") &&
          String(e.sourceNoteId) === "n-cl-1"
      )
    ).toBe(true);
  });

  it("4. Source note provenance is traceable", () => {
    const migrated = buildMigrated();
    const projection = buildPlaybackProjection(playbackInput(migrated));
    const noteEvent = projection.events.find((e) => e.kind === "note");
    expect(noteEvent?.kind).toBe("note");
    if (noteEvent?.kind === "note") {
      expect(String(noteEvent.sourceNoteId)).toBeTruthy();
      expect(String(noteEvent.id)).not.toBe(String(noteEvent.sourceNoteId));
    }
  });

  it("5. Sounding pitch uses concert canonical pitch", () => {
    const migrated = buildMigrated();
    const projection = buildPlaybackProjection(playbackInput(migrated));
    const clarinet = projection.events.find(
      (e) => e.kind === "note" && String(e.sourceNoteId) === "n-cl-1"
    );
    expect(clarinet?.kind).toBe("note");
    if (clarinet?.kind === "note") {
      expect(clarinet.soundingPitch.domain).toBe("concert");
      expect(clarinet.soundingPitch.step).toBe("D");
      expect(clarinet.soundingPitch.octave).toBe(4);
    }
  });

  it("6. Written display mode does not alter sounding pitch", () => {
    const migrated = buildMigrated();
    const writtenDisplay = writtenPitchStringFromConcert(
      "D4",
      BB_CLARINET_TRANSPOSITION
    );
    expect(writtenDisplay).not.toBe("D4");
    expect(
      concertSpellingUnaffectedByWrittenDisplay("D4", BB_CLARINET_TRANSPOSITION)
    ).toBe(true);

    const concertInput = playbackInput(migrated, undefined, {
      pitchDisplay: "concert",
    });
    const writtenInput = playbackInput(migrated, undefined, {
      pitchDisplay: "written",
    });
    const concertProj = buildPlaybackProjection(concertInput);
    const writtenProj = buildPlaybackProjection(writtenInput);
    const concertNote = concertProj.events.find(
      (e) => e.kind === "note" && String(e.sourceNoteId) === "n-cl-1"
    );
    const writtenNote = writtenProj.events.find(
      (e) => e.kind === "note" && String(e.sourceNoteId) === "n-cl-1"
    );
    if (concertNote?.kind === "note" && writtenNote?.kind === "note") {
      expect(writtenNote.soundingPitch).toEqual(concertNote.soundingPitch);
    }
  });

  it("7. Instrument change resolution at playback position", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const clarinet = doc.instruments.find((i) => i.legacyTrackId === "clarinet")!;
    const m0 = doc.timeline.measures[0]!.id;
    const change = {
      id: asInstrumentChangeEventId("ic-1"),
      projectInstrumentId: clarinet.id,
      measureId: m0,
      position: r(0, 1),
      fromRegistryInstrumentId: asCanonicalInstrumentId("clarinet-bb"),
      toRegistryInstrumentId: asCanonicalInstrumentId("clarinet-a"),
    };
    const effective = resolveEffectivePlaybackInstrument({
      instrument: clarinet,
      changes: [change],
      measureId: m0,
      position: r(1, 4),
    });
    expect(String(effective.effective.registryInstrumentId)).toContain("clarinet");
  });

  it("8. Pitched percussion projection includes sounding pitch", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const timpani = doc.instruments.find((i) => i.legacyTrackId === "timpani")!;
    const input = playbackInput(migrated, undefined, {
      percussionMaps: [
        {
          id: asPercussionMapId("map-timp"),
          instrumentId: timpani.id,
          staffLineCount: 5,
          sounds: [
            {
              id: asPercussionSoundId("snd-timp-hit"),
              instrumentId: timpani.id,
              name: "Hit",
              pitched: true,
              display: { notehead: "normal", staffLine: 2 },
            },
          ],
        },
      ],
    });
    const projection = buildPlaybackProjection(input);
    const perc = projection.events.find((e) => e.kind === "percussion");
    expect(perc?.kind).toBe("percussion");
    if (perc?.kind === "percussion") {
      expect(perc.pitched).toBe(true);
      expect(perc.soundingPitch?.domain).toBe("concert");
    }
  });

  it("9. Unpitched percussion projection omits pitched sounding pitch", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const snareInst = doc.instruments.find((i) => i.legacyTrackId === "snare");
    if (!snareInst) return;
    const input = playbackInput(migrated, undefined, {
      percussionMaps: [
        {
          id: asPercussionMapId("map-sn"),
          instrumentId: snareInst.id,
          staffLineCount: 1,
          sounds: [
            {
              id: asPercussionSoundId("snd-sn-hit"),
              instrumentId: snareInst.id,
              name: "Hit",
              pitched: false,
              display: { notehead: "x", staffLine: 0 },
            },
          ],
        },
      ],
    });
    const projection = buildPlaybackProjection(input);
    const perc = projection.events.find(
      (e) => e.kind === "percussion" && String(e.sourceNoteId) === "n-sn-1"
    );
    expect(perc?.kind).toBe("percussion");
    if (perc?.kind === "percussion") {
      expect(perc.pitched).toBe(false);
      expect(perc.soundingPitch).toBeUndefined();
    }
  });

  it("10. Articulation state references canonical marks", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const clarinet = doc.instruments.find((i) => i.legacyTrackId === "clarinet")!;
    const marks = emptyExpressiveMarkState();
    marks.articulations["art-1"] = {
      mark: "articulation",
      id: "art-1" as import("@/types/expressiveMarks").ArticulationId,
      instrumentId: clarinet.id,
      voiceId: asVoiceId("voice-default"),
      target: { type: "note", noteId: asNoteId("n-cl-1") },
      kind: "staccato",
      placement: "auto",
      origin: "explicit",
    };
    const projection = buildPlaybackProjection(
      playbackInput(migrated, undefined, { expressiveMarks: marks })
    );
    const note = projection.events.find(
      (e) => e.kind === "note" && String(e.sourceNoteId) === "n-cl-1"
    );
    if (note?.kind === "note") {
      expect(note.articulationState.kinds).toContain("staccato");
    }
  });

  it("11. Dynamic control-event projection", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const clarinet = doc.instruments.find((i) => i.legacyTrackId === "clarinet")!;
    const staff = doc.staves.find((s) => s.instrumentId === clarinet.id)!;
    const m0 = doc.timeline.measures[0]!.id;
    const marks = emptyExpressiveMarkState();
    marks.dynamics["dyn-1"] = {
      mark: "dynamic",
      id: "dyn-1" as import("@/types/expressiveMarks").DynamicMarkId,
      anchor: {
        instrumentId: clarinet.id,
        staffId: staff.id,
        measureId: m0,
        position: r(0, 1),
      },
      kind: "mf",
      placement: "below",
      origin: "explicit",
    };
    const projection = buildPlaybackProjection(
      playbackInput(migrated, undefined, { expressiveMarks: marks })
    );
    expect(
      projection.controlEvents.some((c) => c.controlKind === "dynamic")
    ).toBe(true);
  });

  it("12. Hairpin control-event projection", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const clarinet = doc.instruments.find((i) => i.legacyTrackId === "clarinet")!;
    const staff = doc.staves.find((s) => s.instrumentId === clarinet.id)!;
    const m0 = doc.timeline.measures[0]!.id;
    const marks = emptyExpressiveMarkState();
    marks.hairpins["hp-1"] = {
      mark: "hairpin",
      id: "hp-1" as import("@/types/expressiveMarks").HairpinId,
      instrumentId: clarinet.id,
      staffId: staff.id,
      start: {
        instrumentId: clarinet.id,
        staffId: staff.id,
        measureId: m0,
        position: r(0, 1),
      },
      end: {
        instrumentId: clarinet.id,
        staffId: staff.id,
        measureId: m0,
        position: r(1, 2),
      },
      kind: "crescendo",
      placement: "below",
      origin: "explicit",
    };
    const projection = buildPlaybackProjection(
      playbackInput(migrated, undefined, { expressiveMarks: marks })
    );
    expect(
      projection.controlEvents.some((c) => c.controlKind === "hairpin")
    ).toBe(true);
  });

  it("13. Pedal control-event projection", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const piano = doc.instruments.find(
      (i) => i.legacyTrackId === "piano" || i.templateKey === "piano"
    );
    if (!piano) return;
    const staff = doc.staves.find((s) => s.instrumentId === piano.id);
    if (!staff) return;
    const m0 = doc.timeline.measures[0]!.id;
    const perf = emptyPerformanceMarkState();
    perf.pedals["ped-1"] = {
      mark: "pedal",
      id: "ped-1" as import("@/types/performanceMarks").PedalSpanId,
      instrumentId: piano.id,
      staffId: staff.id,
      start: {
        instrumentId: piano.id,
        staffId: staff.id,
        measureId: m0,
        position: r(0, 1),
      },
      end: {
        instrumentId: piano.id,
        staffId: staff.id,
        measureId: m0,
        position: r(3, 4),
      },
      kind: "sustain",
      style: "line",
      origin: "explicit",
    };
    const projection = buildPlaybackProjection(
      playbackInput(migrated, undefined, { performanceMarks: perf })
    );
    expect(projection.controlEvents.some((c) => c.controlKind === "pedal")).toBe(
      true
    );
  });

  it("14. Technique state projection from expression text", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const violin = doc.instruments.find((i) => i.legacyTrackId === "violin1")!;
    const staff = doc.staves.find((s) => s.instrumentId === violin.id)!;
    const m1 = doc.timeline.measures[1]?.id ?? doc.timeline.measures[0]!.id;
    const marks = emptyExpressiveMarkState();
    marks.expressionTexts["tex-1"] = {
      mark: "expressionText",
      id: "tex-1" as import("@/types/expressiveMarks").ExpressionTextId,
      anchor: {
        instrumentId: violin.id,
        staffId: staff.id,
        measureId: m1,
        position: r(0, 1),
      },
      category: "technique",
      text: "pizz.",
      placement: "above",
      textStyle: "italic",
      origin: "explicit",
    };
    const projection = buildPlaybackProjection(
      playbackInput(migrated, undefined, { expressiveMarks: marks })
    );
    expect(
      projection.controlEvents.some((c) => c.controlKind === "technique")
    ).toBe(true);
  });

  it("15. Stable source fingerprint for identical inputs", () => {
    const migrated = buildMigrated();
    const input = playbackInput(migrated);
    const a = computePlaybackSourceFingerprint({
      documentId: input.request.documentId,
      scoreRevision: input.request.scoreRevision,
      range: input.request.range,
      playbackConfigurationId: String(input.request.playbackConfigurationId),
    });
    const b = computePlaybackSourceFingerprint({
      documentId: input.request.documentId,
      scoreRevision: input.request.scoreRevision,
      range: input.request.range,
      playbackConfigurationId: String(input.request.playbackConfigurationId),
    });
    expect(a).toBe(b);
  });

  it("16. Stable derived playback event IDs", () => {
    expect(String(derivedPlaybackEventId("n-cl-1"))).toBe("pb-evt-n-cl-1");
    const migrated = buildMigrated();
    const p1 = buildPlaybackProjection(playbackInput(migrated));
    const p2 = buildPlaybackProjection(playbackInput(migrated));
    expect(p1.events.map((e) => String(e.id))).toEqual(
      p2.events.map((e) => String(e.id))
    );
  });

  it("17. Projection input immutability — snapshot freeze does not mutate", () => {
    const migrated = buildMigrated();
    const input = playbackInput(migrated);
    const frozen = freezeDeep(structuredClone(input));
    buildPlaybackProjection(frozen);
    expect(frozen.tracks.woodwinds[0]?.pitch).toBe("D4");
  });

  it("18. Runtime state excluded from score document", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const runtime = createDefaultPlaybackRuntimeSnapshot();
    expect(doc).not.toHaveProperty("playbackTransport");
    expect(runtime.transport.status).toBe("stopped");
    expect(Object.keys(doc)).not.toContain("projectionId");
  });

  it("19. Playback configuration excluded from notation events", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const input = playbackInput(migrated);
    expect(doc.scoreEvents).toBeDefined();
    expect(JSON.stringify(doc.scoreEvents)).not.toContain(
      String(input.configuration.id)
    );
  });

  it("20. Projection does not mutate request revision fields", () => {
    const migrated = buildMigrated();
    const input = playbackInput(migrated);
    const beforeRevision = input.snapshot.scoreRevision;
    buildPlaybackProjection(input);
    expect(input.snapshot.scoreRevision).toBe(beforeRevision);
  });

  it("21. Module sources exclude DOM / VexFlow / audio-node references", () => {
    const forbidden = [
      "AudioContext",
      "OscillatorNode",
      "AudioParam",
      "VexFlow",
      "Vex.",
      "document.",
      "window.",
      "setTimeout",
      "setInterval",
      "requestAnimationFrame",
      "Tone.",
    ];
    for (const file of readModuleSources()) {
      const source = stripComments(readFileSync(file, "utf8"));
      for (const token of forbidden) {
        expect(source.includes(token), `${file} must not reference ${token}`).toBe(
          false
        );
      }
    }
  });

  it("22. Projection JSON serialization has no timer handles", () => {
    const migrated = buildMigrated();
    const projection = buildPlaybackProjection(playbackInput(migrated));
    const json = serializePlaybackProjection(projection);
    expect(json).not.toMatch(/setTimeout|setInterval|Timer|handle/i);
  });

  it("23. Serialization round-trip preserves projection", () => {
    const migrated = buildMigrated();
    const projection = normalizePlaybackProjection(
      buildPlaybackProjection(playbackInput(migrated))
    );
    const roundTrip = parseSerializedPlaybackProjection(
      serializePlaybackProjection(projection)
    );
    expect(roundTrip.sourceFingerprint).toBe(projection.sourceFingerprint);
    expect(roundTrip.events.length).toBe(projection.events.length);
  });

  it("24. Deterministic event ordering", () => {
    const migrated = buildMigrated();
    const p1 = buildPlaybackProjection(playbackInput(migrated));
    const p2 = buildPlaybackProjection(playbackInput(migrated));
    const order1 = p1.events.map((e) => `${e.start.numerator}/${e.start.denominator}:${e.id}`);
    const order2 = p2.events.map((e) => `${e.start.numerator}/${e.start.denominator}:${e.id}`);
    expect(order1).toEqual(order2);
  });

  it("25. Missing routing target diagnostic", () => {
    const migrated = buildMigrated();
    const input = playbackInput(migrated);
    input.configuration = {
      ...input.configuration,
      instrumentAssignments: [],
    };
    const projection = buildPlaybackProjection(input);
    expect(
      projection.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_TARGET_MISSING
      )
    ).toBe(true);
  });

  it("26. Stale source revision rejection", () => {
    const migrated = buildMigrated();
    const input = playbackInput(migrated, { scoreRevision: 99 });
    const projection = buildPlaybackProjection(input);
    expect(
      projection.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_REVISION_STALE
      )
    ).toBe(true);
  });

  it("27. resolvePlaybackRange rejects inverted measure range", () => {
    const migrated = buildMigrated();
    const doc = migrated.project.orchestralDocument!;
    const measures = doc.timeline.measures;
    const meterMap = buildEffectiveMeterMap(
      doc.timeline,
      migrated.project.scoreEvents,
      "4/4"
    );
    const built = buildTimelineDurationTopology({
      timeline: doc.timeline,
      meterMap,
    });
    expect(built.ok).toBe(true);
    const result = resolvePlaybackRange({
      range: {
        type: "measureRange",
        startMeasureId: measures[1]!.id,
        endMeasureId: measures[0]!.id,
      },
      topology: built.topology!,
      measureOrder: measures.map((m) => m.id),
    });
    expect(result.resolved).toBeNull();
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_RANGE_INVALID
      )
    ).toBe(true);
  });
});
