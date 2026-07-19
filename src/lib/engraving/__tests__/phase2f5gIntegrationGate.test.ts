/**
 * Phase 2F.5G — Expressive Notation Integration Gate.
 *
 * History, persistence/migration, Full Score invalidation, dependency cleanup,
 * and regression QA for articulations, dynamics, hairpins, and expression text.
 * No new product features.
 *
 * Run: npx vitest run src/lib/engraving/__tests__/phase2f5gIntegrationGate.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import {
  emptyExpressiveMarkState,
  cloneExpressiveMarkState,
} from "@/types/expressiveMarks";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { buildSystemContentHash } from "@/lib/engraving/systemRenderCacheKey";
import {
  buildSystemEngravingMetaMaps,
  emptySystemEngravingMetaMaps,
  filterHairpinStampsForSystem,
} from "@/lib/engraving/systemEngravingMeta";
import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import {
  applySystemCacheInvalidationPlan,
  buildScoreRenderEpoch,
  planSystemCacheInvalidation,
} from "@/lib/engraving/systemRenderInvalidation";
import {
  getSharedOrchestralSystemRenderCache,
  setSharedOrchestralSystemRenderCacheForTests,
} from "@/lib/engraving/sharedSystemRenderCache";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import {
  resolveScoreEditorRendererDecision,
  scoreScopeFromLayoutMode,
} from "@/components/notation/scoreEditorRendererDecision";
import { resolveOrchestralViewState } from "@/lib/engraving/orchestralViewResolver";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
  setScorePitchMode,
  getScoreEditorViewSnapshot,
} from "@/lib/scoreEditorViewStore";
import { useMusicStore } from "@/store/useMusicStore";
import { addArticulation } from "@/lib/notation/expressive/articulationCommands";
import { addDynamicMark } from "@/lib/notation/expressive/dynamicCommands";
import { createHairpin } from "@/lib/notation/expressive/hairpinCommands";
import { addExpressionText } from "@/lib/notation/expressive/expressionTextCommands";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { createTieRelation } from "@/lib/notation/tieCommands";
import {
  clearExpressiveMarkHitboxes,
  createEmptyExpressiveMarkHitboxRegistry,
} from "@/lib/notation/expressive/expressiveMarkHitboxes";
import { tiesAndSlursAreDistinctModels } from "@/lib/notation/relations/validateNotationRelations";

const PART_SWITCH = ["piano", "violin1", "harp", "cello", "piano"] as const;

function pianoCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: asInstrumentId("piano"),
    staves: [
      { staffId: asStaffId("staff-piano-upper"), role: "upper" },
      { staffId: asStaffId("staff-piano-lower"), role: "lower" },
    ],
  });
}

function plan(systemId: string, measures: number[]): EngravedSystemPlan {
  return {
    systemId,
    systemIndex: measures[0] ?? 0,
    startMeasureIndex: measures[0] ?? 0,
    endMeasureIndex: measures[measures.length - 1] ?? 0,
    measureIds: measures.map((index) => asMeasureId(`m${index}`)),
    measureIndices: measures,
    staffLayout: {
      systemIndex: 0,
      nameKind: "full",
      staves: [
        {
          staffId: asStaffId("staff-upper"),
          instrumentId: asInstrumentId("piano"),
          staffIndex: 0,
          scoreOrder: 0,
          systemStaffIndex: 0,
          clef: "treble",
          label: "Piano",
          labelKind: "full",
          family: "strings",
          role: "main",
          isFirstStaffOfInstrument: true,
          isLastStaffOfInstrument: false,
          isPairedStaff: true,
        },
        {
          staffId: asStaffId("staff-lower"),
          instrumentId: asInstrumentId("piano"),
          staffIndex: 1,
          scoreOrder: 1,
          systemStaffIndex: 1,
          clef: "bass",
          label: "Piano",
          labelKind: "full",
          family: "strings",
          role: "lower",
          isFirstStaffOfInstrument: false,
          isLastStaffOfInstrument: true,
          isPairedStaff: true,
        },
      ],
      connectors: [],
      groupBarlineSpans: [],
      validation: { valid: true, warnings: [] },
    },
    contentHeight: 200,
    topPadding: 8,
    bottomPadding: 8,
    eventDensity: 0,
    isExplicitPageBreakBefore: false,
    isFirstSystemInScore: measures[0] === 0,
  };
}

function model(): OrchestralRenderModel {
  return {
    mode: "fullScore",
    pitchDisplay: "concert",
    timeline: { measures: [] },
    staves: [],
    groups: [],
    scoreEvents: [],
    revision: "rev-2f5g",
    warnings: [],
    systemEngravingMeta: emptySystemEngravingMetaMaps(),
  };
}

function epochFromNotesByStaff(
  notesByStaff: Map<ReturnType<typeof asStaffId>, Note[]>,
  engravingMeta?: OrchestralRenderModel["systemEngravingMeta"]
) {
  const systems = [plan("sys-m0-1", [0, 1]), plan("sys-m2-3", [2, 3])];
  return buildScoreRenderEpoch({
    systemPlans: systems,
    model: model(),
    notesByStaff,
    documentMeasures: systems.flatMap((system) =>
      system.measureIndices.map((order) => ({
        id: asMeasureId(`m${order}`),
        order,
        implicit: false,
      }))
    ),
    layoutWidth: 1100,
    zoom: 1,
    timeSignature: "4/4",
    measureBeats: 4,
    engravingMeta,
  });
}

function artifact(systemId: string): OrchestralSystemArtifact {
  return {
    systemId,
    svgMarkup: `<svg data-system="${systemId}"></svg>`,
    width: 100,
    height: 80,
    noteCount: 0,
    diagnostics: null,
  };
}

function seedMigratedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
      tempoText: "Allegro",
    }),
    timeSignature: "4/4",
    projectId: asProjectId("2f5g-gate"),
    title: "2F.5G",
  }).project.orchestralDocument!;
}

function caretOn(
  document: NonNullable<ReturnType<typeof seedMigratedDocument>>,
  staffId: string,
  measureIndex: number,
  beatInMeasure: number
) {
  return {
    measure: measureIndex,
    beatInMeasure,
    clef: "treble" as const,
    pitch: "B4",
    voice: 1 as const,
    staffId: staffId as never,
    staffIndex: 0,
    instrumentId: "piano" as const,
  };
}

describe("Phase 2F.5G — expressive notation integration gate", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedNotationRelation: null,
      selectedExpressiveMark: null,
      selectedDynamicMarkId: null,
      selectedHairpinId: null,
      selectedExpressionTextId: null,
      hairpinRangeStart: null,
      historyPast: [],
      historyFuture: [],
      orchestralDocument: seedMigratedDocument(),
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
      scoreEditMode: "select",
    });
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setSharedOrchestralSystemRenderCacheForTests(null);
  });

  afterEach(() => {
    setSharedOrchestralSystemRenderCacheForTests(null);
    resetScoreEditorViewForTests();
  });

  it("1–5. articulation / dynamic / hairpin / expression persistence + Undo/Redo exact IDs", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const note = createNote({
      id: "art-n1",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      selectedNoteIds: ["art-n1"],
      inputCaret: caretOn(document, upper, 0, 0),
      activeInstrument: "piano",
    });

    // Articulation
    store.getState().addArticulation("staccato");
    const artId = Object.keys(
      store.getState().orchestralDocument?.expressiveMarks?.articulations ?? {}
    )[0]!;
    expect(artId).toBeTruthy();
    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.expressiveMarks?.articulations ?? {}
      )
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.expressiveMarks?.articulations ?? {}
      )
    ).toEqual([artId]);
    expect(
      store.getState().orchestralDocument?.expressiveMarks?.articulations[artId]
        ?.kind
    ).toBe("staccato");

    // Dynamic
    store.getState().addDynamicMark("mf");
    const dynId = Object.keys(
      store.getState().orchestralDocument?.expressiveMarks?.dynamics ?? {}
    )[0]!;
    expect(dynId).toBeTruthy();
    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.expressiveMarks?.dynamics ?? {}
      )
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.expressiveMarks?.dynamics ?? {}
      )
    ).toEqual([dynId]);
    expect(
      store.getState().orchestralDocument?.expressiveMarks?.dynamics[dynId]?.kind
    ).toBe("mf");

    // Hairpin
    store.setState({
      hairpinRangeStart: {
        instrumentId: asInstrumentId("piano"),
        staffId: asStaffId(upper),
        measureId: document.timeline.measures[0]!.id,
        position: { numerator: 0, denominator: 1 },
      },
      inputCaret: caretOn(document, upper, 0, 2),
    });
    store.getState().createHairpin("crescendo");
    const hpId = Object.keys(
      store.getState().orchestralDocument?.expressiveMarks?.hairpins ?? {}
    )[0]!;
    expect(hpId).toBeTruthy();
    const hpSnap = structuredClone(
      store.getState().orchestralDocument!.expressiveMarks!.hairpins[hpId]!
    );
    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.expressiveMarks?.hairpins ?? {}
      )
    ).toHaveLength(0);
    store.getState().redoNotation();
    const restoredHp =
      store.getState().orchestralDocument!.expressiveMarks!.hairpins[hpId]!;
    expect(restoredHp).toEqual(hpSnap);

    // Expression text
    store.getState().addExpressionText("expression", "dolce");
    const txtId = Object.keys(
      store.getState().orchestralDocument?.expressiveMarks?.expressionTexts ??
        {}
    )[0]!;
    expect(txtId).toBeTruthy();
    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.expressiveMarks
          ?.expressionTexts ?? {}
      )
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.expressiveMarks
          ?.expressionTexts ?? {}
      )
    ).toEqual([txtId]);
    expect(
      store.getState().orchestralDocument?.expressiveMarks?.expressionTexts[
        txtId
      ]?.text
    ).toBe("dolce");

    // Persist clone preserves exact metadata (no re-heuristic)
    const cloned = cloneExpressiveMarkState(
      store.getState().orchestralDocument!.expressiveMarks!
    );
    expect(cloned.articulations[artId]?.id).toBe(
      store.getState().orchestralDocument!.expressiveMarks!.articulations[artId]!
        .id
    );
    expect(cloned.dynamics[dynId]?.placement).toBe(
      store.getState().orchestralDocument!.expressiveMarks!.dynamics[dynId]!
        .placement
    );
  });

  it("6. note deletion prunes articulations only; staff marks survive; undo restores exact articulation IDs", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const n1 = createNote({
      id: "del-1",
      pitch: "D4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    const n2 = createNote({
      id: "del-2",
      pitch: "F4",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      writtenDuration: "q",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [n1, n2] },
      selectedNoteIds: ["del-1"],
      inputCaret: caretOn(document, upper, 0, 0),
    });
    store.getState().addArticulation("accent");
    const artId = Object.keys(
      store.getState().orchestralDocument!.expressiveMarks!.articulations
    )[0]!;
    store.getState().addDynamicMark("p");
    const dynId = Object.keys(
      store.getState().orchestralDocument!.expressiveMarks!.dynamics
    )[0]!;
    store.setState({
      hairpinRangeStart: {
        instrumentId: asInstrumentId("piano"),
        staffId: asStaffId(upper),
        measureId: document.timeline.measures[0]!.id,
        position: { numerator: 0, denominator: 1 },
      },
      inputCaret: caretOn(document, upper, 0, 3),
    });
    store.getState().createHairpin("diminuendo");
    const hpId = Object.keys(
      store.getState().orchestralDocument!.expressiveMarks!.hairpins
    )[0]!;
    store.getState().addExpressionText("technique", "pizz.");
    const txtId = Object.keys(
      store.getState().orchestralDocument!.expressiveMarks!.expressionTexts
    )[0]!;

    store.setState({ selectedNoteIds: ["del-1"], selectedExpressiveMark: null });
    store.getState().deleteSelectedMaterial();

    const marks = store.getState().orchestralDocument!.expressiveMarks!;
    expect(marks.articulations[artId]).toBeUndefined();
    expect(marks.dynamics[dynId]).toBeDefined();
    expect(marks.hairpins[hpId]).toBeDefined();
    expect(marks.expressionTexts[txtId]).toBeDefined();
    expect(store.getState().tracks.strings.map((n) => n.id)).toEqual(["del-2"]);

    store.getState().undoNotation();
    expect(
      store.getState().orchestralDocument!.expressiveMarks!.articulations[artId]
        ?.kind
    ).toBe("accent");
    expect(
      Object.keys(
        store.getState().orchestralDocument!.expressiveMarks!.articulations
      )
    ).toEqual([artId]);
  });

  it("7. Full Score remains read-only for expressive mark commands", () => {
    setScoreLayoutMode("full");
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const note = createNote({
      id: "fs-1",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      selectedNoteIds: ["fs-1"],
      inputCaret: caretOn(document, upper, 0, 0),
      hairpinRangeStart: {
        instrumentId: asInstrumentId("piano"),
        staffId: asStaffId(upper),
        measureId: document.timeline.measures[0]!.id,
        position: { numerator: 0, denominator: 1 },
      },
    });
    store.getState().addArticulation("fermata");
    store.getState().addDynamicMark("ff");
    store.getState().createHairpin("crescendo");
    store.getState().addExpressionText("expression", "dolce");
    const marks = store.getState().orchestralDocument?.expressiveMarks;
    expect(Object.keys(marks?.articulations ?? {})).toHaveLength(0);
    expect(Object.keys(marks?.dynamics ?? {})).toHaveLength(0);
    expect(Object.keys(marks?.hairpins ?? {})).toHaveLength(0);
    expect(Object.keys(marks?.expressionTexts ?? {})).toHaveLength(0);
  });

  it("8–9. Full Score content hash invalidates affected systems; unrelated cache reusable; cross-system hairpin spans", () => {
    const upper = asStaffId("staff-upper");
    const lower = asStaffId("staff-lower");
    const n0 = createNote({
      id: "expr-n",
      pitch: "C5",
      duration: 0.5,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "8",
    });
    const nOther = createNote({
      id: "expr-other",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 8,
      instrument: "piano",
    });
    const notesByStaff = new Map([
      [upper, [n0]],
      [lower, [nOther]],
    ]);

    const base = epochFromNotesByStaff(notesByStaff);
    const variants = [
      {
        ...emptySystemEngravingMetaMaps(),
        articulationStampByNoteId: {
          "expr-n": "staccato:auto:art-1",
        },
      },
      {
        ...emptySystemEngravingMetaMaps(),
        dynamicMarkStamps: [
          `${String(upper)}|m0|0/1|mf|auto|dyn-1`,
        ],
      },
      {
        ...emptySystemEngravingMetaMaps(),
        expressionTextStamps: [
          `${String(upper)}|m0|0/1|expression|italic|auto|dolce|txt-1`,
        ],
      },
      {
        ...emptySystemEngravingMetaMaps(),
        hairpinMarkStamps: [
          `${String(upper)}|m0|0/1|m1|1/1|crescendo|auto|hp-1|0|1`,
        ],
      },
    ];

    for (const meta of variants) {
      const next = epochFromNotesByStaff(notesByStaff, meta);
      const planInv = planSystemCacheInvalidation(base, next);
      expect(planInv.clearAll).toBe(false);
      expect(planInv.invalidateSystemIds).toContain("sys-m0-1");
      expect(planInv.reusableSystemIds).toContain("sys-m2-3");
    }

    // Cross-system hairpin (m0→m3) invalidates every overlapping fragment
    const crossHairpin = epochFromNotesByStaff(notesByStaff, {
      ...emptySystemEngravingMetaMaps(),
      hairpinMarkStamps: [
        `${String(upper)}|m0|0/1|m3|0/1|diminuendo|below|hp-cross|0|3`,
      ],
    });
    const crossPlan = planSystemCacheInvalidation(base, crossHairpin);
    expect(crossPlan.invalidateSystemIds).toEqual(
      expect.arrayContaining(["sys-m0-1", "sys-m2-3"])
    );
    expect(
      filterHairpinStampsForSystem(
        crossHairpin.systems[0]
          ? [
              `${String(upper)}|m0|0/1|m3|0/1|diminuendo|below|hp-cross|0|3`,
            ]
          : [],
        new Set([String(upper)]),
        new Set(["m2", "m3"]),
        new Set([2, 3])
      )
    ).toHaveLength(1);

    const hashPlain = buildSystemContentHash({
      systemId: "sys-m0-1",
      measureIndices: [0, 1],
      notes: [n0],
      measureBeats: 4,
    });
    const hashArt = buildSystemContentHash({
      systemId: "sys-m0-1",
      measureIndices: [0, 1],
      notes: [n0],
      measureBeats: 4,
      articulationStampByNoteId: { "expr-n": "accent:above:a1" },
    });
    expect(hashPlain).not.toBe(hashArt);

    const cache = new SystemRenderCache();
    const sys0 = base.systems.find((s) => s.systemId === "sys-m0-1")!;
    const sys1 = base.systems.find((s) => s.systemId === "sys-m2-3")!;
    cache.set(sys0.cacheKey, artifact("sys-m0-1"));
    cache.set(sys1.cacheKey, artifact("sys-m2-3"));
    applySystemCacheInvalidationPlan(
      cache,
      planSystemCacheInvalidation(
        base,
        epochFromNotesByStaff(notesByStaff, variants[0]!)
      )
    );
    expect(cache.get(sys0.cacheKey)).toBeUndefined();
    expect(cache.get(sys1.cacheKey)).toBeDefined();
  });

  it("10. no playback / MIDI changes from expressive mark modules", () => {
    const paths = [
      "src/types/expressiveMarks.ts",
      "src/lib/notation/expressive/articulationCommands.ts",
      "src/lib/notation/expressive/dynamicCommands.ts",
      "src/lib/notation/expressive/hairpinCommands.ts",
      "src/lib/notation/expressive/expressionTextCommands.ts",
      "src/lib/engraving/systemEngravingMeta.ts",
    ];
    for (const relative of paths) {
      const source = readFileSync(join(process.cwd(), relative), "utf8");
      expect(source).not.toMatch(
        /Tone\.|MidiWriter|midi-writer|playbackCurve|cc11|velocityRamp|automationLane/i
      );
      expect(source).not.toMatch(/@ts-ignore/);
    }
  });

  it("11. no regression to Phase 2F.4 relations; ties/slurs remain independent", () => {
    const document = seedMigratedDocument();
    const catalog = pianoCatalog();
    const notes = [
      createNote({
        id: "rel-a",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "rel-b",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      }),
    ];
    const withArt = addArticulation({
      kind: "tenuto",
      noteIds: ["rel-a"],
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const withTie = createTieRelation({
      noteIds: ["rel-a", "rel-b"],
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    expect(Object.keys(withArt.expressiveMarks.articulations)).toHaveLength(1);
    expect(Object.keys(withTie.ties.ties)).toHaveLength(1);
    const tie = Object.values(withTie.ties.ties)[0]!;
    expect(tie.relation).toBe("tie");
    expect(
      tiesAndSlursAreDistinctModels(tie, {
        relation: "slur",
        id: "s-demo" as never,
        instrumentId: asInstrumentId("piano"),
        voiceId: "v1" as never,
        startNoteId: asNoteId("rel-a"),
        endNoteId: asNoteId("rel-b"),
        placement: "auto",
        origin: "explicit",
      })
    ).toBe(true);

    const meta = buildSystemEngravingMetaMaps({
      ...document,
      ties: withTie.ties,
      expressiveMarks: withArt.expressiveMarks,
    });
    expect(meta.tieIdByNoteId["rel-a"]).toBeTruthy();
    expect(meta.articulationStampByNoteId["rel-a"]).toMatch(/tenuto:/);
  });

  it("12. legacy migration defaults empty; remigration idempotent; unknown fields survive", () => {
    const scoreEvents = migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
      tempoText: "Allegro",
    });
    const first = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents,
      timeSignature: "4/4",
      projectId: asProjectId("2f5g-mig"),
    });
    expect(first.project.orchestralDocument?.expressiveMarks).toEqual(
      emptyExpressiveMarkState()
    );

    const document = first.project.orchestralDocument!;
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const withDyn = addDynamicMark({
      kind: "pp",
      caret: {
        instrumentId: "piano",
        staffId: upper,
        measureIndex: 0,
        beatInMeasure: 0,
      },
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const withHp = createHairpin({
      kind: "crescendo",
      start: {
        instrumentId: asInstrumentId("piano"),
        staffId: asStaffId(upper),
        measureId: document.timeline.measures[0]!.id,
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        instrumentId: asInstrumentId("piano"),
        staffId: asStaffId(upper),
        measureId: document.timeline.measures[0]!.id,
        position: { numerator: 1, denominator: 2 },
      },
      expressiveMarks: withDyn.expressiveMarks,
      document,
    });
    const withTxt = addExpressionText({
      category: "expression",
      text: "cantabile",
      caret: {
        instrumentId: "piano",
        staffId: upper,
        measureIndex: 0,
        beatInMeasure: 1,
      },
      expressiveMarks: withHp.expressiveMarks,
      document,
    });

    const seeded = structuredClone(first.project);
    seeded.orchestralDocument!.expressiveMarks = withTxt.expressiveMarks;
    // Unknown compatible fields on mark records must survive clone/remigration.
    const dynId = Object.keys(withTxt.expressiveMarks.dynamics)[0]!;
    (seeded.orchestralDocument!.expressiveMarks.dynamics[dynId] as Record<
      string,
      unknown
    >).futureCompatible = "keep-me";

    const remigrated = migrateLegacyToPersistedProject(
      {
        tracks: {
          ...emptyTracks(),
          strings: [
            createNote({
              id: "mig-change",
              pitch: "C4",
              duration: 1,
              velocity: 80,
              time: 0,
              instrument: "piano",
            }),
          ],
        },
        scoreEvents,
        timeSignature: "4/4",
        projectId: asProjectId("2f5g-mig"),
      },
      seeded
    );
    expect(remigrated.project.orchestralDocument?.expressiveMarks).toEqual(
      seeded.orchestralDocument!.expressiveMarks
    );
    expect(
      (
        remigrated.project.orchestralDocument!.expressiveMarks!.dynamics[
          dynId
        ] as Record<string, unknown>
      ).futureCompatible
    ).toBe("keep-me");

    const again = migrateLegacyToPersistedProject(
      {
        tracks: {
          ...emptyTracks(),
          strings: [
            createNote({
              id: "mig-change",
              pitch: "C4",
              duration: 1,
              velocity: 80,
              time: 0,
              instrument: "piano",
            }),
          ],
        },
        scoreEvents,
        timeSignature: "4/4",
        projectId: asProjectId("2f5g-mig"),
      },
      remigrated.project
    );
    expect(again.project.orchestralDocument?.expressiveMarks).toEqual(
      remigrated.project.orchestralDocument?.expressiveMarks
    );

    const serialized = JSON.stringify(remigrated.project.orchestralDocument);
    expect(serialized).not.toMatch(/vexflow|getTicks|svgMarkup|visualBounds/i);
    expect(serialized).not.toMatch(/@ts-ignore/);
  });

  it("part switch clears expressive selection/hitboxes; shared cache survives Current Part; written Full Score keeps orchestral", () => {
    const registry = createEmptyExpressiveMarkHitboxRegistry();
    registry.instrumentId = "piano";
    registry.marks.push({
      markType: "dynamic",
      markId: "stale",
      instrumentId: asInstrumentId("piano"),
      staffId: asStaffId("staff-upper"),
      visualBounds: { x: 0, y: 0, width: 10, height: 10 },
    });
    useMusicStore.setState({
      selectedExpressiveMark: {
        markType: "dynamic",
        markId: "stale",
        instrumentId: asInstrumentId("piano"),
        staffId: asStaffId("staff-upper"),
      },
      selectedDynamicMarkId: "stale",
      selectedNoteIds: ["n1"],
    });

    for (const instrument of PART_SWITCH) {
      useMusicStore.getState().setActiveInstrument(instrument);
      expect(useMusicStore.getState().selectedExpressiveMark).toBeNull();
      expect(useMusicStore.getState().selectedDynamicMarkId).toBeNull();
      expect(useMusicStore.getState().selectedNoteIds).toEqual([]);
      expect(useMusicStore.getState().activeInstrument).toBe(instrument);
    }

    clearExpressiveMarkHitboxes(registry);
    expect(registry.marks).toEqual([]);
    expect(registry.instrumentId).toBeNull();

    const shared = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(shared);
    const key = "2f5g-shared-keep";
    shared.set(key, artifact("keep"));
    setScoreLayoutMode("full");
    setScorePitchMode("concert");
    setScoreLayoutMode("part");
    expect(getScoreEditorViewSnapshot().layoutMode).toBe("part");
    expect(getSharedOrchestralSystemRenderCache().get(key)).toBeDefined();

    expect(scoreScopeFromLayoutMode("full")).toBe("fullScore");
    const fullWritten = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "written",
      layoutMode: "fullScore",
    });
    expect(fullWritten.renderer).toBe("orchestral");
    expect(fullWritten.readOnly).toBe(true);

    const store = useMusicStore.getState();
    const doc = store.orchestralDocument!;
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "written",
      project: {
        tracks: store.tracks,
        orchestralDocument: {
          ...doc,
          layoutSettings: {
            ...doc.layoutSettings,
            hideEmptyStaves: false,
            useOrchestralScoreRenderer: true,
          },
        },
      },
      devOrchestralRendererOverride: true,
    });
    expect(decision.useOrchestral).toBe(true);

    const page = resolveOrchestralViewState({
      requestedViewMode: "page",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
    });
    const continuous = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
    });
    expect(page.renderer).toBe("orchestral");
    expect(continuous.renderer).toBe("orchestral");
  });

  it("regression: meta maps include all expressive stamp channels; empty maps remain safe", () => {
    const empty = emptySystemEngravingMetaMaps();
    expect(empty.articulationStampByNoteId).toEqual({});
    expect(empty.dynamicMarkStamps).toEqual([]);
    expect(empty.hairpinMarkStamps).toEqual([]);
    expect(empty.expressionTextStamps).toEqual([]);

    const metaSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/systemEngravingMeta.ts"),
      "utf8"
    );
    expect(metaSource).toContain("articulationStampByNoteId");
    expect(metaSource).toContain("dynamicMarkStamps");
    expect(metaSource).toContain("hairpinMarkStamps");
    expect(metaSource).toContain("expressionTextStamps");
    expect(metaSource).not.toMatch(/@ts-ignore/);

    const maps = buildSystemEngravingMetaMaps({
      voiceRouting: emptyVoiceRoutingState(),
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      ties: emptyTieRelationState(),
      slurs: emptySlurRelationState(),
      tuplets: emptyTupletGroupState(),
      beamOverrides: emptyBeamOverrideState(),
      expressiveMarks: emptyExpressiveMarkState(),
      timeline: { measures: [] },
    });
    expect(maps.articulationStampByNoteId).toEqual({});
  });
});
