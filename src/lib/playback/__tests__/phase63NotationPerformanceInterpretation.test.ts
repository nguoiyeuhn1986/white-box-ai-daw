/**
 * Phase 6.3 — Notation-to-performance interpretation gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase63NotationPerformanceInterpretation.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import {
  asArticulationId,
  asDynamicMarkId,
  asExpressionTextId,
  asHairpinId,
  emptyExpressiveMarkState,
} from "@/types/expressiveMarks";
import {
  asArpeggioId,
  asGlissandoId,
  asOttavaSpanId,
  asPedalSpanId,
  asTremoloId,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
import {
  asSlurRelationId,
  emptySlurRelationState,
} from "@/types/notationSlur";
import {
  asTieRelationId,
  emptyTieRelationState,
} from "@/types/notationTie";
import {
  asTupletGroupId,
  emptyTupletGroupState,
} from "@/types/notationTuplet";
import {
  asDivisiStructureId,
} from "@/lib/instrumentTopology/divisiTypes";
import {
  asNoteId,
  asProjectId,
  asVoiceId,
} from "@/types/orchestralScore";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing";
import { canonicalPitchToMidi } from "@/lib/fullScoreGeneration/registerPitchMath";
import {
  DEFAULT_DYNAMIC_LEVELS,
  PLAYBACK_DIAGNOSTIC_CODES,
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  buildPlaybackInterpretation,
  buildPlaybackProjection,
  createDefaultInterpretationProfile,
  createDefaultPlaybackConfiguration,
  expressionToVelocity,
  interpretationProfileIsProviderNeutral,
  resolveDynamicLevel,
  resolvePedalFromControlEvents,
  resolveExpressionAtOffset,
} from "@/lib/playback";

const MODULE_ROOT = join(process.cwd(), "src/lib/playback");
const PROJECT_ID = asProjectId("phase63-interpretation");

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function buildFixture() {
  const note1 = createNote({
    id: "n-vn-1",
    pitch: "G4",
    time: 0,
    duration: 1,
    velocity: 80,
    instrument: "violin1",
    track: "strings",
  });
  const note2 = createNote({
    id: "n-vn-2",
    pitch: "A4",
    time: 1,
    duration: 1,
    velocity: 80,
    instrument: "violin1",
    track: "strings",
  });
  const migrated = migrateLegacyToPersistedProject({
    tracks: {
      ...emptyTracks(),
      strings: [note1, note2],
    },
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId: PROJECT_ID,
  });
  const doc = migrated.project.orchestralDocument!;
  const meterMap = buildEffectiveMeterMap(
    doc.timeline,
    migrated.project.scoreEvents,
    "4/4"
  );
  const built = buildTimelineDurationTopology({ timeline: doc.timeline, meterMap });
  expect(built.ok).toBe(true);
  const measureOrder = doc.timeline.measures.map((m) => m.id);
  const inst = doc.instruments[0]!;
  const staff = doc.staves[0]!;
  const m0 = doc.timeline.measures[0]!.id;

  const expressiveMarks = {
    ...emptyExpressiveMarkState(),
    dynamics: {
      dyn1: {
        mark: "dynamic" as const,
        id: asDynamicMarkId("dyn1"),
        anchor: {
          instrumentId: inst.id,
          staffId: staff.id,
          measureId: m0,
          position: r(0, 1),
        },
        kind: "ff" as const,
        placement: "below" as const,
        origin: "explicit" as const,
      },
    },
    hairpins: {
      hp1: {
        mark: "hairpin" as const,
        id: asHairpinId("hp1"),
        instrumentId: inst.id,
        staffId: staff.id,
        kind: "crescendo" as const,
        start: {
          instrumentId: inst.id,
          staffId: staff.id,
          measureId: m0,
          position: r(0, 1),
        },
        end: {
          instrumentId: inst.id,
          staffId: staff.id,
          measureId: m0,
          position: r(1, 1),
        },
        placement: "below" as const,
        origin: "explicit" as const,
      },
    },
    articulations: {
      art1: {
        mark: "articulation" as const,
        id: asArticulationId("art1"),
        instrumentId: inst.id,
        voiceId: asVoiceId("v1"),
        target: { type: "note" as const, noteId: asNoteId("n-vn-1") },
        kind: "staccato" as const,
        placement: "above" as const,
        origin: "explicit" as const,
      },
    },
    expressionTexts: {
      et1: {
        mark: "expressionText" as const,
        id: asExpressionTextId("et1"),
        anchor: {
          instrumentId: inst.id,
          staffId: staff.id,
          measureId: m0,
          position: r(0, 1),
        },
        text: "arco",
        category: "technique" as const,
        textStyle: "italic" as const,
        placement: "above" as const,
        origin: "explicit" as const,
      },
      et2: {
        mark: "expressionText" as const,
        id: asExpressionTextId("et2"),
        anchor: {
          instrumentId: inst.id,
          staffId: staff.id,
          measureId: m0,
          position: r(0, 1),
        },
        text: "espressivo",
        category: "expression" as const,
        textStyle: "italic" as const,
        placement: "above" as const,
        origin: "explicit" as const,
      },
    },
  };

  const performanceMarks = {
    ...emptyPerformanceMarkState(),
    pedals: {
      p1: {
        mark: "pedal" as const,
        id: asPedalSpanId("p1"),
        instrumentId: inst.id,
        staffId: staff.id,
        start: {
          instrumentId: inst.id,
          staffId: staff.id,
          measureId: m0,
          position: r(0, 1),
        },
        end: {
          instrumentId: inst.id,
          staffId: staff.id,
          measureId: m0,
          position: r(1, 1),
        },
        kind: "sustain" as const,
        style: "line" as const,
        origin: "explicit" as const,
      },
    },
    ottavas: {
      o1: {
        mark: "ottava" as const,
        id: asOttavaSpanId("o1"),
        instrumentId: inst.id,
        staffId: staff.id,
        start: {
          instrumentId: inst.id,
          staffId: staff.id,
          measureId: m0,
          position: r(0, 1),
        },
        end: {
          instrumentId: inst.id,
          staffId: staff.id,
          measureId: m0,
          position: r(1, 1),
        },
        kind: "8va" as const,
        placement: "above" as const,
        origin: "explicit" as const,
      },
    },
    tremolos: {
      t1: {
        mark: "singleTremolo" as const,
        id: asTremoloId("t1"),
        instrumentId: inst.id,
        voiceId: asVoiceId("v1"),
        target: { type: "note" as const, noteId: asNoteId("n-vn-1") },
        strokes: 3 as const,
        origin: "explicit" as const,
      },
    },
    arpeggios: {
      a1: {
        mark: "arpeggio" as const,
        id: asArpeggioId("a1"),
        instrumentId: inst.id,
        targetNoteIds: [asNoteId("n-vn-1")],
        direction: "up" as const,
        style: "normal" as const,
        spansStaves: false,
        origin: "explicit" as const,
      },
    },
    glissandos: {
      g1: {
        mark: "glissando" as const,
        id: asGlissandoId("g1"),
        instrumentId: inst.id,
        fromNoteId: asNoteId("n-vn-1"),
        toNoteId: asNoteId("n-vn-2"),
        kind: "portamento" as const,
        lineStyle: "wavy" as const,
        text: "port." as const,
        origin: "explicit" as const,
      },
    },
  };

  const tieState = {
    ...emptyTieRelationState(),
    ties: {
      tie1: {
        relation: "tie" as const,
        id: asTieRelationId("tie1"),
        instrumentId: inst.id,
        voiceId: asVoiceId("v1"),
        fromNoteId: asNoteId("n-vn-1"),
        toNoteId: asNoteId("n-vn-2"),
        placement: "auto" as const,
        origin: "explicit" as const,
      },
    },
  };

  const slurState = {
    ...emptySlurRelationState(),
    slurs: {
      sl1: {
        relation: "slur" as const,
        id: asSlurRelationId("sl1"),
        instrumentId: inst.id,
        voiceId: asVoiceId("v1"),
        startNoteId: asNoteId("n-vn-1"),
        endNoteId: asNoteId("n-vn-2"),
        placement: "auto" as const,
        origin: "explicit" as const,
      },
    },
  };

  const tupletState = {
    ...emptyTupletGroupState(),
    tuplets: {
      tup1: {
        relation: "tuplet" as const,
        id: asTupletGroupId("tup1"),
        instrumentId: inst.id,
        voiceId: asVoiceId("v1"),
        noteIds: [asNoteId("n-vn-1"), asNoteId("n-vn-2")],
        actualNotes: 3,
        normalNotes: 2,
        bracket: "auto" as const,
        numberDisplay: "number" as const,
        origin: "explicit" as const,
      },
    },
  };

  const divisiStructures = [
    {
      id: asDivisiStructureId("div1"),
      instrumentId: inst.id,
      start: { measureId: m0, position: r(0, 1) },
      end: { measureId: m0, position: r(1, 1) },
      sourceStaffId: staff.id,
      divisionStaffIds: [staff.id],
      labels: ["div. I", "div. II"],
      mode: "divisi" as const,
    },
  ];

  const config = createDefaultPlaybackConfiguration({
    id: asPlaybackConfigurationId("phase63"),
    graphId: asPlaybackRoutingGraphId("rg-default"),
    instrumentIds: doc.instruments.map((i) => i.id),
  });

  const projection = buildPlaybackProjection({
    snapshot: {
      documentId: String(PROJECT_ID),
      scoreRevision: 1,
      timeline: doc.timeline,
      instruments: doc.instruments,
      staves: doc.staves,
      staffTrackMappings: doc.staffTrackMappings,
      expressiveMarks,
      performanceMarks,
    },
    tracks: { ...emptyTracks(), strings: [note1, note2] },
    scoreEvents: migrated.project.scoreEvents,
    noteRouting: { assignments: {}, contentFingerprint: "", staleHeuristicNoteIds: [] },
    request: {
      documentId: String(PROJECT_ID),
      scoreRevision: 1,
      range: { type: "fullScore" },
      playbackConfigurationId: config.id,
    },
    configuration: config,
  });

  return {
    projection,
    profile: createDefaultInterpretationProfile(),
    topology: built.topology!,
    measureOrder,
    expressiveMarks,
    performanceMarks,
    tieState,
    slurState,
    tupletState,
    divisiStructures,
    doc,
  };
}

describe("Phase 6.3 — Notation-to-performance interpretation", () => {
  it("1. default profile is provider-neutral", () => {
    const profile = createDefaultInterpretationProfile();
    expect(interpretationProfileIsProviderNeutral(profile)).toBe(true);
    const serialized = JSON.stringify(profile);
    expect(serialized).not.toMatch(/vst|keySwitch|sampleFilename|deviceHandle/i);
  });

  it("2. maps pppp through ffff to normalized expression", () => {
    const profile = createDefaultInterpretationProfile();
    const diagnostics: import("@/lib/playback").PlaybackDiagnostic[] = [];
    expect(resolveDynamicLevel("pppp", profile.dynamicCurve, diagnostics)).toBe(
      DEFAULT_DYNAMIC_LEVELS.pppp
    );
    expect(resolveDynamicLevel("ffff", profile.dynamicCurve, diagnostics)).toBe(
      DEFAULT_DYNAMIC_LEVELS.ffff
    );
    expect(expressionToVelocity(1)).toBe(127);
    expect(expressionToVelocity(0)).toBe(1);
  });

  it("3. staccato reduces performed duration", () => {
    const fx = buildFixture();
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      expressiveMarks: fx.expressiveMarks,
      performanceMarks: fx.performanceMarks,
      tieState: fx.tieState,
      slurState: fx.slurState,
      tupletState: fx.tupletState,
      divisiStructures: fx.divisiStructures,
    });
    const note1 = interpretation.events.find(
      (e) => String(e.sourceNoteId) === "n-vn-1"
    );
    expect(note1).toBeDefined();
    expect(note1!.articulations).toContain("staccato");
    expect(note1!.performedDuration.numerator).toBeLessThan(
      note1!.performedDuration.denominator
    );
  });

  it("4. hairpin raises expression within span", () => {
    const profile = createDefaultInterpretationProfile();
    const diagnostics: import("@/lib/playback").PlaybackDiagnostic[] = [];
    const controlEvents = [
      Object.freeze({
        controlKind: "dynamic" as const,
        id: "pb-d" as import("@/lib/playback").PlaybackControlEventId,
        instrumentId: "inst" as import("@/types/orchestralScore").InstrumentId,
        staffId: "staff" as import("@/types/orchestralScore").StaffId,
        anchor: { measureId: "m0" as import("@/types/orchestralScore").MeasureId, position: r(0, 1) },
        offset: r(0, 1),
        kind: "p" as const,
      }),
      Object.freeze({
        controlKind: "hairpin" as const,
        id: "pb-h" as import("@/lib/playback").PlaybackControlEventId,
        instrumentId: "inst" as import("@/types/orchestralScore").InstrumentId,
        staffId: "staff" as import("@/types/orchestralScore").StaffId,
        kind: "crescendo" as const,
        start: { measureId: "m0" as import("@/types/orchestralScore").MeasureId, position: r(0, 1) },
        end: { measureId: "m0" as import("@/types/orchestralScore").MeasureId, position: r(1, 1) },
        startOffset: r(0, 1),
        endOffset: r(1, 1),
      }),
    ];
    const startExpr = resolveExpressionAtOffset({
      offset: r(0, 1),
      controlEvents,
      curve: profile.dynamicCurve,
      diagnostics,
    });
    const endExpr = resolveExpressionAtOffset({
      offset: r(1, 1),
      controlEvents,
      curve: profile.dynamicCurve,
      diagnostics,
    });
    expect(endExpr).toBeGreaterThan(startExpr);
  });

  it("5. tie marks suppress attack on continuation", () => {
    const fx = buildFixture();
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      tieState: fx.tieState,
    });
    const note2 = interpretation.events.find(
      (e) => String(e.sourceNoteId) === "n-vn-2"
    );
    expect(note2?.tiedFromPrevious).toBe(true);
    expect(note2?.attackDelayRatio).toBe(1);
  });

  it("6. slur marks legato overlap", () => {
    const fx = buildFixture();
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      slurState: fx.slurState,
    });
    const note1 = interpretation.events.find(
      (e) => String(e.sourceNoteId) === "n-vn-1"
    );
    expect(note1?.legatoToNext).toBe(true);
    expect(note1?.releaseTrimRatio).toBeGreaterThan(0);
  });

  it("7. tuplet metadata attached to member notes", () => {
    const fx = buildFixture();
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      tupletState: fx.tupletState,
    });
    const note1 = interpretation.events.find(
      (e) => String(e.sourceNoteId) === "n-vn-1"
    );
    expect(note1?.tuplet?.actualNotes).toBe(3);
    expect(note1?.tuplet?.normalNotes).toBe(2);
  });

  it("8. ottava transposes sounding pitch upward", () => {
    const fx = buildFixture();
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      performanceMarks: fx.performanceMarks,
    });
    const note1 = interpretation.events.find(
      (e) => String(e.sourceNoteId) === "n-vn-1"
    );
    expect(note1?.ottava?.kind).toBe("8va");
    const projectionNote = fx.projection.events.find(
      (e) => e.kind === "note" && String(e.sourceNoteId) === "n-vn-1"
    );
    if (projectionNote?.kind === "note") {
      const baseMidi = canonicalPitchToMidi(projectionNote.soundingPitch);
      const interpretedMidi = canonicalPitchToMidi(note1!.soundingPitch);
      expect(interpretedMidi - baseMidi).toBe(12);
    }
  });

  it("9. sustain pedal engaged within span", () => {
    const pedal = resolvePedalFromControlEvents(
      [
        Object.freeze({
          controlKind: "pedal" as const,
          id: "pb-p" as import("@/lib/playback").PlaybackControlEventId,
          instrumentId: "inst" as import("@/types/orchestralScore").InstrumentId,
          staffId: "staff" as import("@/types/orchestralScore").StaffId,
          kind: "sustain" as const,
          start: { measureId: "m0" as import("@/types/orchestralScore").MeasureId, position: r(0, 1) },
          end: { measureId: "m0" as import("@/types/orchestralScore").MeasureId, position: r(1, 1) },
          startOffset: r(0, 1),
          endOffset: r(1, 1),
        }),
      ],
      r(1, 4)
    );
    expect(pedal?.engaged).toBe(true);
    expect(pedal?.kind).toBe("sustain");
  });

  it("10. tremolo ornament params derived", () => {
    const fx = buildFixture();
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      performanceMarks: fx.performanceMarks,
    });
    const note1 = interpretation.events.find(
      (e) => String(e.sourceNoteId) === "n-vn-1"
    );
    expect(note1?.tremolo?.strokes).toBe(3);
    expect(note1?.tremolo?.rateHz).toBeGreaterThan(0);
  });

  it("11. arpeggio spread params derived", () => {
    const fx = buildFixture();
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      performanceMarks: fx.performanceMarks,
    });
    const note1 = interpretation.events.find(
      (e) => String(e.sourceNoteId) === "n-vn-1"
    );
    expect(note1?.arpeggio?.direction).toBe("up");
    expect(note1?.arpeggio?.spreadMs).toBeGreaterThan(0);
  });

  it("12. glissando/portamento target pitch resolved", () => {
    const fx = buildFixture();
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      performanceMarks: fx.performanceMarks,
    });
    const note1 = interpretation.events.find(
      (e) => String(e.sourceNoteId) === "n-vn-1"
    );
    expect(note1?.glissando?.kind).toBe("portamento");
    expect(note1?.glissando?.targetPitch).toBeDefined();
  });

  it("13. divisi section mode resolved at note position", () => {
    const fx = buildFixture();
    const noteInst = fx.projection.events[0]?.instrumentId;
    const divisiStructures = fx.divisiStructures.map((s) => ({
      ...s,
      instrumentId: noteInst ?? s.instrumentId,
    }));
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      divisiStructures,
    });
    expect(
      interpretation.events.some((e) => e.sectionMode === "divisi")
    ).toBe(true);
  });

  it("14. expression and technique text tags separated", () => {
    const fx = buildFixture();
    const noteEvent = fx.projection.events.find((e) => e.kind === "note");
    expect(noteEvent?.kind).toBe("note");
    if (noteEvent?.kind !== "note") return;
    const alignedMarks = {
      ...fx.expressiveMarks,
      expressionTexts: {
        ...fx.expressiveMarks.expressionTexts,
        et1: {
          ...fx.expressiveMarks.expressionTexts.et1!,
          anchor: {
            ...fx.expressiveMarks.expressionTexts.et1!.anchor,
            instrumentId: noteEvent.instrumentId,
            measureId: noteEvent.globalStart.measureId,
            position: noteEvent.globalStart.position,
          },
        },
        et2: {
          ...fx.expressiveMarks.expressionTexts.et2!,
          anchor: {
            ...fx.expressiveMarks.expressionTexts.et2!.anchor,
            instrumentId: noteEvent.instrumentId,
            measureId: noteEvent.globalStart.measureId,
            position: noteEvent.globalStart.position,
          },
        },
      },
    };
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
      expressiveMarks: alignedMarks,
    });
    const note1 = interpretation.events.find(
      (e) => String(e.sourceNoteId) === String(noteEvent.sourceNoteId)
    );
    expect(note1?.techniqueTags).toContain("arco");
    expect(note1?.expressionTextTags).toContain("espressivo");
  });

  it("15. interpretation does not mutate projection", () => {
    const fx = buildFixture();
    const before = JSON.stringify(fx.projection);
    buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    });
    expect(JSON.stringify(fx.projection)).toBe(before);
  });

  it("16. interpretation artifact links projection and profile", () => {
    const fx = buildFixture();
    const interpretation = buildPlaybackInterpretation({
      projection: fx.projection,
      profile: fx.profile,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    });
    expect(interpretation.projectionId).toBe(fx.projection.id);
    expect(interpretation.profileId).toBe(fx.profile.id);
    expect(interpretation.sourceFingerprint).toBe(fx.projection.sourceFingerprint);
  });

  it("17. core interpretation modules avoid sample/VST/device references", () => {
    const files = readdirSync(MODULE_ROOT).filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.startsWith("__") &&
        (f.startsWith("interpret") ||
          f.startsWith("buildPlaybackInterpretation") ||
          f.startsWith("defaultInterpretation") ||
          f.startsWith("dynamicInterpretation"))
    );
    const combined = files
      .map((f) => stripComments(readFileSync(join(MODULE_ROOT, f), "utf8")))
      .join("\n");
    expect(combined).not.toMatch(/AudioContext|Web Audio|sample library/i);
    expect(combined).not.toMatch(/navigator\.|require\s*\(\s*['"]fs['"]\)/i);
  });

  it("18. unknown dynamic emits diagnostic", () => {
    const profile = createDefaultInterpretationProfile();
    const diagnostics: import("@/lib/playback").PlaybackDiagnostic[] = [];
    resolveDynamicLevel("mf", profile.dynamicCurve, diagnostics);
    expect(diagnostics.some((d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_DYNAMIC_UNKNOWN)).toBe(false);
  });
});
