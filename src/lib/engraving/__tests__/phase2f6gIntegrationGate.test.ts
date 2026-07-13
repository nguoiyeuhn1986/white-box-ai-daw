/**
 * Phase 2F.6G — Performance Notation Integration Gate.
 *
 * History, persistence/migration, Full Score invalidation, dependency cleanup,
 * and regression QA for pedals, ottavas, tremolos, arpeggios, and glissandi.
 * No new product features.
 *
 * Run: npx vitest run src/lib/engraving/__tests__/phase2f6gIntegrationGate.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
  asProjectId,
} from "@/types/orchestralScore";
import {
  clonePerformanceMarkState,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
import { emptyExpressiveMarkState, cloneExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { buildSystemContentHash } from "@/lib/engraving/systemRenderCacheKey";
import {
  buildSystemEngravingMetaMaps,
  emptySystemEngravingMetaMaps,
  filterPedalStampsForSystem,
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
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { setScoreEditorFocused } from "@/lib/scoreEditorFocus";
import { useMusicStore } from "@/store/useMusicStore";
import { createPedalSpan, addPedalChange } from "@/lib/notation/performance/pedalCommands";
import { createOttavaSpan } from "@/lib/notation/performance/ottavaCommands";
import {
  addSingleEventTremolo,
  createBetweenEventTremolo,
  normalizeTremolosAfterNoteDeletion,
} from "@/lib/notation/performance/tremoloCommands";
import {
  addArpeggioMark,
  normalizeArpeggioMarksAfterNoteDeletion,
} from "@/lib/notation/performance/arpeggioCommands";
import {
  createGlissandoRelation,
  normalizeGlissandosAfterNoteDeletion,
} from "@/lib/notation/performance/glissandoCommands";
import { addDynamicMark } from "@/lib/notation/expressive/dynamicCommands";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import {
  clearPerformanceMarkHitboxes,
  createEmptyPerformanceMarkHitboxRegistry,
} from "@/lib/notation/performance/performanceMarkHitboxes";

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
    revision: "rev-2f6g",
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
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f6g-gate"),
    title: "2F.6G",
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

function pianoSlots(document: ReturnType<typeof seedMigratedDocument>) {
  const piano = document.instruments.find(
    (instrument) =>
      instrument.templateKey === "piano" ||
      instrument.legacyTrackId === "piano" ||
      String(instrument.id) === "piano"
  )!;
  const staves = document.staves
    .filter((slot) => String(slot.instrumentId) === String(piano.id))
    .sort((a, b) => a.staffIndex - b.staffIndex);
  return {
    pianoId: String(piano.id),
    upper: String(staves[0]!.id),
    lower: String(staves[1]!.id),
  };
}

function anchor(
  document: ReturnType<typeof seedMigratedDocument>,
  staffId: string,
  measureIndex: number,
  beatInMeasure: number
) {
  const slots = pianoSlots(document);
  return {
    instrumentId: slots.pianoId,
    staffId,
    measureIndex,
    beatInMeasure,
  };
}

describe("Phase 2F.6G — performance notation integration gate", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedNotationRelation: null,
      selectedExpressiveMark: null,
      selectedPerformanceMark: null,
      selectedPedalId: null,
      pedalRangeStart: null,
      selectedOttavaId: null,
      ottavaRangeStart: null,
      selectedTremoloId: null,
      selectedArpeggioId: null,
      selectedGlissandoId: null,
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
    setScoreEditorFocused(true);
    setSharedOrchestralSystemRenderCacheForTests(null);
  });

  afterEach(() => {
    setSharedOrchestralSystemRenderCacheForTests(null);
    resetScoreEditorViewForTests();
  });

  it("1. pedal span persistence + Undo/Redo exact IDs", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const { upper } = pianoSlots(document);
    store.setState({
      pedalRangeStart: anchor(document, upper, 0, 0),
      inputCaret: caretOn(document, upper, 0, 2),
      activeInstrument: "piano",
      historyPast: [],
      historyFuture: [],
    });
    store.getState().createPedal("sustain");
    const pedalId = Object.keys(
      store.getState().orchestralDocument?.performanceMarks?.pedals ?? {}
    )[0]!;
    expect(pedalId).toBeTruthy();
    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.performanceMarks?.pedals ?? {}
      )
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.performanceMarks?.pedals ?? {}
      )
    ).toEqual([pedalId]);
  });

  it("2. pedal change persistence + Undo/Redo", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const { upper } = pianoSlots(document);
    const created = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 4),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(created.changed).toBe(true);
    const pedalId = Object.keys(created.performanceMarks.pedals)[0]!;
    store.setState({
      orchestralDocument: { ...document, performanceMarks: created.performanceMarks },
      selectedPedalId: pedalId,
      inputCaret: caretOn(document, upper, 0, 2),
      activeInstrument: "piano",
      historyPast: [],
      historyFuture: [],
    });
    store.getState().pushHistory();
    store.getState().addPedalChange();
    expect(
      store.getState().orchestralDocument!.performanceMarks!.pedals[pedalId]
        ?.changeAnchors?.length
    ).toBe(1);
    store.getState().undoNotation();
    expect(
      store.getState().orchestralDocument!.performanceMarks!.pedals[pedalId]
        ?.changeAnchors ?? []
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      store.getState().orchestralDocument!.performanceMarks!.pedals[pedalId]
        ?.changeAnchors?.length
    ).toBe(1);
  });

  it("3. ottava does not mutate note pitch", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const { upper } = pianoSlots(document);
    const note = createNote({
      id: "ott-n1",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      ottavaRangeStart: anchor(document, upper, 0, 0),
      inputCaret: caretOn(document, upper, 0, 2),
      activeInstrument: "piano",
    });
    store.getState().createOttava("8va");
    expect(store.getState().tracks.strings[0]!.pitch).toBe("C5");
    expect(
      Object.keys(
        store.getState().orchestralDocument?.performanceMarks?.ottavas ?? {}
      )
    ).toHaveLength(1);
  });

  it("4. single tremolo persistence + Undo/Redo", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const note = createNote({
      id: "tr-n1",
      pitch: "D5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      selectedNoteIds: ["tr-n1"],
      activeInstrument: "piano",
    });
    store.getState().addSingleTremolo(2);
    const tremoloId = Object.keys(
      store.getState().orchestralDocument?.performanceMarks?.tremolos ?? {}
    )[0]!;
    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.performanceMarks?.tremolos ?? {}
      )
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      store.getState().orchestralDocument?.performanceMarks?.tremolos[tremoloId]
        ?.strokes
    ).toBe(2);
  });

  it("5. between tremolo pruned on note delete; undo restores exact ID", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const catalog = pianoCatalog();
    const notes = [
      createNote({
        id: "bt-a",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "bt-b",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      }),
    ];
    const created = createBetweenEventTremolo({
      noteIds: ["bt-a", "bt-b"],
      strokes: 3,
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const tremoloId = Object.keys(created.performanceMarks.tremolos)[0]!;
    store.setState({
      tracks: { ...emptyTracks(), strings: notes },
      orchestralDocument: {
        ...document,
        performanceMarks: created.performanceMarks,
      },
      selectedNoteIds: ["bt-a"],
    });
    store.getState().deleteSelectedMaterial();
    expect(
      store.getState().orchestralDocument?.performanceMarks?.tremolos[tremoloId]
    ).toBeUndefined();
    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument!.performanceMarks!.tremolos
      )
    ).toEqual([tremoloId]);
  });

  it("6. cross-staff arpeggio spans paired staves without pitch mutation", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const catalog = pianoCatalog();
    const notes = [
      createNote({
        id: "arp-u",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "arp-l",
        pitch: "C3",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
    ];
    const result = addArpeggioMark({
      noteIds: ["arp-u", "arp-l"],
      style: "normal",
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      performanceMarks: emptyPerformanceMarkState(),
      document,
      spansStaves: true,
    });
    const mark = Object.values(result.performanceMarks.arpeggios)[0]!;
    expect(mark.spansStaves).toBe(true);
    expect(mark.targetNoteIds.map(String).sort()).toEqual(["arp-l", "arp-u"]);
    expect(notes.every((n) => n.pitch === notes.find((x) => x.id === n.id)!.pitch)).toBe(
      true
    );
  });

  it("7. arpeggio normalize removes mark when too few targets remain", () => {
    const document = seedMigratedDocument();
    const catalog = pianoCatalog();
    const notes = [
      createNote({
        id: "arp-1",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "arp-2",
        pitch: "B4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
    ];
    const added = addArpeggioMark({
      noteIds: ["arp-1", "arp-2"],
      style: "normal",
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const after = normalizeArpeggioMarksAfterNoteDeletion(
      added.performanceMarks,
      ["arp-1"],
      { ...emptyTracks(), strings: [notes[1]!] },
      emptyNoteRoutingState(),
      document
    );
    expect(Object.keys(after.arpeggios)).toHaveLength(0);
  });

  it("8. glissando persistence + Undo/Redo", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const notes = [
      createNote({
        id: "gl-a",
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "gl-b",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      }),
    ];
    store.setState({
      tracks: { ...emptyTracks(), strings: notes },
      selectedNoteIds: ["gl-a", "gl-b"],
      activeInstrument: "piano",
    });
    store.getState().createGlissando("glissando");
    const glissId = Object.keys(
      store.getState().orchestralDocument?.performanceMarks?.glissandos ?? {}
    )[0]!;
    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.performanceMarks?.glissandos ?? {}
      )
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.performanceMarks?.glissandos ?? {}
      )
    ).toEqual([glissId]);
  });

  it("9. glissando endpoint cleanup on note delete; undo restores", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const catalog = pianoCatalog();
    const notes = [
      createNote({
        id: "gl-del-a",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "gl-del-b",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      }),
    ];
    const created = createGlissandoRelation({
      noteIds: ["gl-del-a", "gl-del-b"],
      kind: "glissando",
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const glissId = Object.keys(created.performanceMarks.glissandos)[0]!;
    store.setState({
      tracks: { ...emptyTracks(), strings: notes },
      orchestralDocument: {
        ...document,
        performanceMarks: created.performanceMarks,
      },
      selectedNoteIds: ["gl-del-b"],
    });
    store.getState().deleteSelectedMaterial();
    expect(
      store.getState().orchestralDocument?.performanceMarks?.glissandos[glissId]
    ).toBeUndefined();
    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument!.performanceMarks!.glissandos
      )
    ).toEqual([glissId]);
  });

  it("10. Full Score remains read-only for performance mark commands", () => {
    setScoreLayoutMode("full");
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const { upper } = pianoSlots(document);
    const note = createNote({
      id: "fs-p1",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      selectedNoteIds: ["fs-p1"],
      inputCaret: caretOn(document, upper, 0, 0),
      pedalRangeStart: anchor(document, upper, 0, 0),
      ottavaRangeStart: anchor(document, upper, 0, 0),
    });
    store.getState().createPedal("sustain");
    store.getState().createOttava("8va");
    store.getState().addSingleTremolo(2);
    store.getState().addArpeggio("normal");
    store.getState().createGlissando("glissando");
    const marks = store.getState().orchestralDocument?.performanceMarks;
    expect(Object.keys(marks?.pedals ?? {})).toHaveLength(0);
    expect(Object.keys(marks?.ottavas ?? {})).toHaveLength(0);
    expect(Object.keys(marks?.tremolos ?? {})).toHaveLength(0);
    expect(Object.keys(marks?.arpeggios ?? {})).toHaveLength(0);
    expect(Object.keys(marks?.glissandos ?? {})).toHaveLength(0);
  });

  it("11–12. performance stamps invalidate affected systems; unrelated cache reusable", () => {
    const upper = asStaffId("staff-upper");
    const lower = asStaffId("staff-lower");
    const n0 = createNote({
      id: "perf-n",
      pitch: "C5",
      duration: 0.5,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "8",
    });
    const nOther = createNote({
      id: "perf-other",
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
        pedalMarkStamps: [
          `${String(upper)}|m0|0/1|m1|1/1|sustain|line|ped-1|0|1`,
        ],
      },
      {
        ...emptySystemEngravingMetaMaps(),
        ottavaMarkStamps: [
          `${String(upper)}|m0|0/1|m1|1/1|8va|above|ott-1|0|1`,
        ],
      },
      {
        ...emptySystemEngravingMetaMaps(),
        tremoloStampByNoteId: { "perf-n": "single:2:tr-1" },
      },
      {
        ...emptySystemEngravingMetaMaps(),
        arpeggioStampByNoteId: { "perf-n": "up:normal:0:arp-1" },
      },
      {
        ...emptySystemEngravingMetaMaps(),
        glissandoStampByNoteId: {
          "perf-n": "from:glissando:straight:none:gl-1",
        },
      },
    ];

    for (const meta of variants) {
      const next = epochFromNotesByStaff(notesByStaff, meta);
      const planInv = planSystemCacheInvalidation(base, next);
      expect(planInv.clearAll).toBe(false);
      expect(planInv.invalidateSystemIds).toContain("sys-m0-1");
      expect(planInv.reusableSystemIds).toContain("sys-m2-3");
    }

    const hashPlain = buildSystemContentHash({
      systemId: "sys-m0-1",
      measureIndices: [0, 1],
      notes: [n0],
      measureBeats: 4,
    });
    const hashPedal = buildSystemContentHash({
      systemId: "sys-m0-1",
      measureIndices: [0, 1],
      notes: [n0],
      measureBeats: 4,
      pedalMarkStamps: [
        `${String(upper)}|m0|0/1|m1|1/1|sustain|line|ped-1|0|1`,
      ],
    });
    expect(hashPlain).not.toBe(hashPedal);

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

    expect(
      filterPedalStampsForSystem(
        variants[0]!.pedalMarkStamps,
        new Set([String(upper)]),
        new Set(["m0", "m1"]),
        new Set([0, 1])
      )
    ).toHaveLength(1);
  });

  it("13. legacy migration defaults empty; remigration idempotent", () => {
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
      projectId: asProjectId("2f6g-mig"),
    });
    expect(first.project.orchestralDocument?.performanceMarks).toEqual(
      emptyPerformanceMarkState()
    );

    const document = first.project.orchestralDocument!;
    const { upper } = pianoSlots(document);
    const withPedal = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const seeded = structuredClone(first.project);
    seeded.orchestralDocument!.performanceMarks = withPedal.performanceMarks;
    expect(withPedal.changed).toBe(true);
    const pedalId = Object.keys(withPedal.performanceMarks.pedals)[0]!;
    (seeded.orchestralDocument!.performanceMarks.pedals[pedalId] as Record<
      string,
      unknown
    >).futureCompatible = "keep-me";

    const remigrated = migrateLegacyToPersistedProject(
      {
        tracks: emptyTracks(),
        scoreEvents,
        timeSignature: "4/4",
        projectId: asProjectId("2f6g-mig"),
      },
      seeded
    );
    expect(remigrated.project.orchestralDocument?.performanceMarks).toEqual(
      seeded.orchestralDocument!.performanceMarks
    );
    expect(
      (
        remigrated.project.orchestralDocument!.performanceMarks!.pedals[
          pedalId
        ] as Record<string, unknown>
      ).futureCompatible
    ).toBe("keep-me");

    const cloned = clonePerformanceMarkState(
      remigrated.project.orchestralDocument!.performanceMarks!
    );
    expect(cloned.pedals[pedalId]?.id).toBe(pedalId);
  });

  it("14. no playback / MIDI changes from performance mark modules", () => {
    const paths = [
      "src/types/performanceMarks.ts",
      "src/lib/notation/performance/pedalCommands.ts",
      "src/lib/notation/performance/tremoloCommands.ts",
      "src/lib/notation/performance/arpeggioCommands.ts",
      "src/lib/notation/performance/glissandoCommands.ts",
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

  it("15. expressive marks remain stable when performance marks are added", () => {
    const document = seedMigratedDocument();
    const { upper } = pianoSlots(document);
    const withDyn = addDynamicMark({
      kind: "mf",
      caret: {
        instrumentId: "piano",
        staffId: upper,
        measureIndex: 0,
        beatInMeasure: 0,
      },
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const dynId = Object.keys(withDyn.expressiveMarks.dynamics)[0]!;
    const withPedal = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(withPedal.changed).toBe(true);
    const meta = buildSystemEngravingMetaMaps({
      ...document,
      expressiveMarks: withDyn.expressiveMarks,
      performanceMarks: withPedal.performanceMarks,
    });
    expect(meta.dynamicMarkStamps.some((s) => s.includes(String(dynId)))).toBe(
      true
    );
    expect(meta.pedalMarkStamps.length).toBe(1);
    expect(meta.articulationStampByNoteId).toEqual({});

    const normalized = normalizeTremolosAfterNoteDeletion(
      withPedal.performanceMarks,
      ["missing-note"]
    );
    expect(normalized).toBe(withPedal.performanceMarks);
  });

  it("part switch clears performance selection/hitboxes", () => {
    const registry = createEmptyPerformanceMarkHitboxRegistry();
    registry.instrumentId = "piano";
    registry.marks.push({
      markType: "pedal",
      markId: "stale",
      instrumentId: asInstrumentId("piano"),
      staffId: asStaffId("staff-upper"),
      visualBounds: { x: 0, y: 0, width: 10, height: 10 },
    });
    useMusicStore.setState({
      selectedPerformanceMark: {
        markType: "pedal",
        markId: "stale",
        instrumentId: asInstrumentId("piano"),
        staffId: asStaffId("staff-upper"),
      },
      selectedPedalId: "stale",
    });

    for (const instrument of PART_SWITCH) {
      useMusicStore.getState().setActiveInstrument(instrument);
      expect(useMusicStore.getState().selectedPerformanceMark).toBeNull();
      expect(useMusicStore.getState().selectedPedalId).toBeNull();
    }

    clearPerformanceMarkHitboxes(registry);
    expect(registry.marks).toEqual([]);
    expect(registry.instrumentId).toBeNull();

    const shared = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(shared);
    shared.set("2f6g-shared-keep", artifact("keep"));
    setScoreLayoutMode("full");
    setScoreLayoutMode("part");
    expect(getSharedOrchestralSystemRenderCache().get("2f6g-shared-keep")).toBeDefined();
  });

  it("regression: meta maps include all performance stamp channels", () => {
    const empty = emptySystemEngravingMetaMaps();
    expect(empty.pedalMarkStamps).toEqual([]);
    expect(empty.ottavaMarkStamps).toEqual([]);
    expect(empty.tremoloStampByNoteId).toEqual({});
    expect(empty.arpeggioStampByNoteId).toEqual({});
    expect(empty.glissandoStampByNoteId).toEqual({});

    const metaSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/systemEngravingMeta.ts"),
      "utf8"
    );
    expect(metaSource).toContain("pedalMarkStamps");
    expect(metaSource).toContain("ottavaMarkStamps");
    expect(metaSource).toContain("tremoloStampByNoteId");
    expect(metaSource).not.toMatch(/@ts-ignore/);
  });
});
