/**
 * Phase 2F.6G — Performance mark selection, hit testing, and inspector gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { createPedalSpan } from "@/lib/notation/performance/pedalCommands";
import { createOttavaSpan } from "@/lib/notation/performance/ottavaCommands";
import { addSingleEventTremolo } from "@/lib/notation/performance/tremoloCommands";
import { addArpeggioMark } from "@/lib/notation/performance/arpeggioCommands";
import { createGlissandoRelation } from "@/lib/notation/performance/glissandoCommands";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { setScoreEditorFocused } from "@/lib/scoreEditorFocus";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import { buildCompositionInspector } from "@/lib/compositionInspector";
import {
  buildPerformanceMarkHit,
  clearPerformanceMarkHitboxes,
  createEmptyPerformanceMarkHitboxRegistry,
  findPerformanceMarkAtPoint,
  registerPerformanceMarkHitbox,
  toSelectedPerformanceMark,
} from "@/lib/notation/performance/performanceMarkHitboxes";
import { rebuildPerformanceMarkHitboxesAfterPaint } from "@/lib/notation/performance/rebuildPerformanceMarkHitboxes";
import {
  createEmptyRelationHitboxRegistry,
  findNoteheadAtPoint,
  findRelationAtPoint,
  registerNoteheadHitbox,
  registerRelationHitbox,
  buildRelationHitFromNoteBounds,
} from "@/lib/notation/relations/relationHitboxes";
import { resolvePartPointerHit } from "@/lib/notation/expressive/expressiveMarkHitboxes";
import { asVoiceId } from "@/types/orchestralScore";

const PIANO = asInstrumentId("piano");
const UPPER = asStaffId("staff-piano-upper");

function pianoCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: PIANO,
    staves: [
      { staffId: UPPER, role: "upper" },
      { staffId: asStaffId("staff-piano-lower"), role: "lower" },
    ],
  });
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f6g-perf-select"),
    title: "2F.6G",
  }).project.orchestralDocument!;
}

function inspectorInput(
  overrides: Partial<Parameters<typeof buildCompositionInspector>[0]> = {}
) {
  return {
    projectTree: createDefaultProjectTree(),
    selectedProjectNodeId: null,
    selectedNoteIds: [] as string[],
    selectedNotationRelation: null,
    selectedExpressiveMark: null,
    selectedPerformanceMark: null,
    activeTrack: "strings" as const,
    activeMeasure: 0,
    tracks: emptyTracks(),
    globalSettings: {
      tempo: 120,
      key: "C",
      density: 80,
      year: 2024,
      style: "symphonic",
    },
    measureChords: {},
    timeSignature: "4/4",
    aiPrompt: "",
    leitmotif: null,
    step: "MOTIF" as const,
    themeLibrary: [],
    tempoWord: "Allegro" as const,
    validationIssues: [],
    layoutMode: "part" as const,
    ...overrides,
  };
}

function pianoSlots(document: ReturnType<typeof seedDocument>) {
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

function pedalAnchor(
  document: ReturnType<typeof seedDocument>,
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

describe("Phase 2F.6G — performance mark selection and inspector", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedNotationRelation: null,
      selectedExpressiveMark: null,
      selectedPerformanceMark: null,
      historyPast: [],
      historyFuture: [],
      orchestralDocument: null,
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
    });
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setScoreEditorFocused(true);
  });

  it("1. pedal selection", () => {
    const registry = createEmptyPerformanceMarkHitboxRegistry();
    registerPerformanceMarkHitbox(
      registry,
      buildPerformanceMarkHit({
        markType: "pedal",
        markId: "ped-1",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 10, y: 90, width: 80, height: 10 },
      })
    );
    const found = findPerformanceMarkAtPoint(registry, 50, 95);
    expect(found?.markId).toBe("ped-1");
    useMusicStore.getState().setSelectedPerformanceMark(toSelectedPerformanceMark(found!));
    expect(useMusicStore.getState().selectedPerformanceMark?.markType).toBe("pedal");
    expect(useMusicStore.getState().selectedPedalId).toBe("ped-1");
  });

  it("2. ottava selection", () => {
    const registry = createEmptyPerformanceMarkHitboxRegistry();
    registerPerformanceMarkHitbox(
      registry,
      buildPerformanceMarkHit({
        markType: "ottava",
        markId: "ott-1",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 20, y: 5, width: 60, height: 12 },
      })
    );
    expect(findPerformanceMarkAtPoint(registry, 40, 10)?.markType).toBe("ottava");
  });

  it("3. tremolo selection", () => {
    const registry = createEmptyPerformanceMarkHitboxRegistry();
    registerPerformanceMarkHitbox(
      registry,
      buildPerformanceMarkHit({
        markType: "tremolo",
        markId: "tr-1",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 30, y: 40, width: 12, height: 14 },
      })
    );
    expect(findPerformanceMarkAtPoint(registry, 35, 45)?.markId).toBe("tr-1");
  });

  it("4. notehead priority over performance mark", () => {
    const relationRegistry = createEmptyRelationHitboxRegistry();
    registerNoteheadHitbox(relationRegistry, "n1", {
      x: 20,
      y: 20,
      width: 12,
      height: 12,
    });
    const performanceRegistry = createEmptyPerformanceMarkHitboxRegistry();
    registerPerformanceMarkHitbox(
      performanceRegistry,
      buildPerformanceMarkHit({
        markType: "tremolo",
        markId: "tr-overlap",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 18, y: 18, width: 20, height: 20 },
      })
    );
    const pointer = resolvePartPointerHit({
      notehead: findNoteheadAtPoint(relationRegistry, 24, 24),
      expressive: null,
      performance: findPerformanceMarkAtPoint(performanceRegistry, 24, 24),
      relation: null,
    });
    expect(pointer.kind).toBe("notehead");
  });

  it("5. expressive mark priority over performance mark", () => {
    const expressiveRegistry = createEmptyPerformanceMarkHitboxRegistry();
    registerPerformanceMarkHitbox(
      expressiveRegistry,
      buildPerformanceMarkHit({
        markType: "pedal",
        markId: "ped-away",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 200, y: 200, width: 10, height: 10 },
      })
    );
    const pointer = resolvePartPointerHit({
      notehead: null,
      expressive: {
        markType: "dynamic",
        markId: "dyn-1",
        instrumentId: PIANO,
        staffId: UPPER,
        visualBounds: { x: 30, y: 10, width: 14, height: 12 },
      },
      performance: findPerformanceMarkAtPoint(expressiveRegistry, 30, 12),
      relation: null,
    });
    expect(pointer.kind).toBe("expressiveMark");
  });

  it("6. performance mark before relation", () => {
    const relationRegistry = createEmptyRelationHitboxRegistry();
    const tie = buildRelationHitFromNoteBounds({
      relationType: "tie",
      relationId: "tie-1",
      instrumentId: "piano",
      voiceId: String(asVoiceId("v1")),
      memberBounds: [
        { x: 10, y: 20, width: 10, height: 10 },
        { x: 40, y: 20, width: 10, height: 10 },
      ],
    })!;
    registerRelationHitbox(relationRegistry, tie);
    const performanceRegistry = createEmptyPerformanceMarkHitboxRegistry();
    registerPerformanceMarkHitbox(
      performanceRegistry,
      buildPerformanceMarkHit({
        markType: "glissando",
        markId: "gl-1",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 12, y: 8, width: 30, height: 20 },
      })
    );
    const pointer = resolvePartPointerHit({
      notehead: null,
      expressive: null,
      performance: findPerformanceMarkAtPoint(performanceRegistry, 20, 12),
      relation: findRelationAtPoint(relationRegistry, 20, 12),
    });
    expect(pointer.kind).toBe("performanceMark");
  });

  it("7. Delete removes only selected performance mark", () => {
    const document = seedDocument();
    const { upper } = pianoSlots(document);
    const created = createPedalSpan({
      kind: "sustain",
      start: pedalAnchor(document, upper, 0, 0),
      end: pedalAnchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(created.changed).toBe(true);
    const pedalId = Object.keys(created.performanceMarks.pedals)[0]!;
    useMusicStore.setState({
      orchestralDocument: {
        ...document,
        performanceMarks: created.performanceMarks,
      },
      selectedPerformanceMark: {
        markType: "pedal",
        markId: pedalId,
        instrumentId: PIANO,
        staffId: asStaffId(upper),
      },
    });
    useMusicStore.getState().deleteSelectedPerformanceMark();
    expect(
      useMusicStore.getState().orchestralDocument?.performanceMarks?.pedals[pedalId]
    ).toBeUndefined();
  });

  it("8. Escape clears performance selection", () => {
    useMusicStore.setState({
      selectedPerformanceMark: {
        markType: "tremolo",
        markId: "tr-x",
        instrumentId: PIANO,
        staffId: UPPER,
      },
      selectedTremoloId: "tr-x",
    });
    const action = matchScoreShortcut(
      {
        key: "Escape",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      } as KeyboardEvent,
      "select"
    );
    expect(action?.action).toBe("selectMode");
    useMusicStore.getState().clearSelectedPerformanceMark();
    expect(useMusicStore.getState().selectedPerformanceMark).toBeNull();
    expect(useMusicStore.getState().selectedTremoloId).toBeNull();
  });

  it("9. inspector edits correct canonical pedal ID", () => {
    const document = seedDocument();
    const { upper } = pianoSlots(document);
    const created = createPedalSpan({
      kind: "sustain",
      start: pedalAnchor(document, upper, 0, 0),
      end: pedalAnchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(created.changed).toBe(true);
    const id = Object.keys(created.performanceMarks.pedals)[0]!;
    const snapshot = buildCompositionInspector(
      inspectorInput({
        selectedPerformanceMark: {
          markType: "pedal",
          markId: id,
          instrumentId: PIANO,
          staffId: asStaffId(upper),
        },
        performanceMarks: created.performanceMarks,
      })
    );
    expect(snapshot.contextKind).toBe("pedalMark");
    expect(snapshot.fields.some((f) => f.id === "pedal-kind")).toBe(true);
    expect(snapshot.fields.find((f) => f.id === "pedal-kind")?.value).toBe(
      "sustain"
    );
  });

  it("10. part switch clears stale performance selection", () => {
    useMusicStore.setState({
      orchestralDocument: seedDocument(),
      selectedPerformanceMark: {
        markType: "arpeggio",
        markId: "arp",
        instrumentId: PIANO,
        staffId: UPPER,
      },
      selectedArpeggioId: "arp",
      activeInstrument: "piano",
    });
    useMusicStore.getState().setActiveInstrument("violin1");
    expect(useMusicStore.getState().selectedPerformanceMark).toBeNull();
    expect(useMusicStore.getState().selectedArpeggioId).toBeNull();
  });

  it("11. zoom/layout refreshes performance hitboxes", () => {
    const registry = createEmptyPerformanceMarkHitboxRegistry();
    registerPerformanceMarkHitbox(
      registry,
      buildPerformanceMarkHit({
        markType: "ottava",
        markId: "old",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 0, y: 0, width: 10, height: 10 },
      })
    );
    clearPerformanceMarkHitboxes(registry);
    rebuildPerformanceMarkHitboxesAfterPaint({
      registry,
      instrumentId: "piano",
      noteIdToStaveNote: new Map(),
      pedals: [
        {
          id: "new-ped",
          kind: "sustain",
          style: "line",
          instrumentId: "piano",
          staffId: String(UPPER),
          startMeasureId: "m0",
          endMeasureId: "m0",
          startMeasureIndex: 0,
          endMeasureIndex: 0,
          startPosition: { numerator: 0, denominator: 1 },
          endPosition: { numerator: 2, denominator: 1 },
          startBeatInMeasure: 0,
          endBeatInMeasure: 2,
          startText: "Ped.",
          endText: "*",
          changeBeatsByMeasure: new Map(),
        },
      ],
      ottavas: [],
      singleTremolos: [],
      betweenTremolos: [],
      arpeggios: [],
      glissandos: [],
      measureGeometries: [
        {
          measureIndex: 0,
          staffId: String(UPPER),
          noteStartX: 40,
          formatWidth: 100,
          measureBeats: 4,
          aboveY: 20,
          belowY: 80,
        },
      ],
    });
    expect(registry.marks.some((m) => m.markId === "new-ped")).toBe(true);
  });

  it("12. transparent bounds do not intercept canvas", () => {
    const registry = createEmptyPerformanceMarkHitboxRegistry();
    registerPerformanceMarkHitbox(
      registry,
      buildPerformanceMarkHit({
        markType: "arpeggio",
        markId: "tiny",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 10, y: 10, width: 0, height: 10 },
      })
    );
    expect(registry.marks).toHaveLength(0);
  });

  it("13. Full Score delete is read-only for performance marks", () => {
    setScoreLayoutMode("full");
    const document = seedDocument();
    const { upper } = pianoSlots(document);
    const created = createOttavaSpan({
      kind: "8va",
      start: pedalAnchor(document, upper, 0, 0),
      end: pedalAnchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(created.changed).toBe(true);
    const id = Object.keys(created.performanceMarks.ottavas)[0]!;
    useMusicStore.setState({
      orchestralDocument: {
        ...document,
        performanceMarks: created.performanceMarks,
      },
      selectedPerformanceMark: {
        markType: "ottava",
        markId: id,
        instrumentId: PIANO,
        staffId: asStaffId(upper),
      },
    });
    useMusicStore.getState().deleteSelectedPerformanceMark();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.performanceMarks?.ottavas ??
          {}
      )
    ).toHaveLength(1);
  });

  it("14. selection does not mutate notes", () => {
    const notes = [
      createNote({
        id: "n1",
        pitch: "E4",
        time: 0,
        duration: 1,
        velocity: 90,
        instrument: "piano",
        writtenDuration: "q",
      }),
    ];
    useMusicStore.setState({
      tracks: { ...emptyTracks(), strings: notes },
      selectedNoteIds: ["n1"],
    });
    useMusicStore.getState().setSelectedPerformanceMark({
      markType: "glissando",
      markId: "gl",
      instrumentId: PIANO,
      staffId: UPPER,
    });
    expect(useMusicStore.getState().selectedNoteIds).toEqual([]);
    expect(useMusicStore.getState().tracks.strings[0]!.pitch).toBe("E4");
  });

  it("15. mutual exclusion with expressive mark selection", () => {
    useMusicStore.setState({
      selectedExpressiveMark: {
        markType: "dynamic",
        markId: "dyn-1",
        instrumentId: PIANO,
        staffId: UPPER,
      },
      selectedDynamicMarkId: "dyn-1",
    });
    useMusicStore.getState().setSelectedPerformanceMark({
      markType: "pedal",
      markId: "ped-1",
      instrumentId: PIANO,
      staffId: UPPER,
    });
    expect(useMusicStore.getState().selectedExpressiveMark).toBeNull();
    expect(useMusicStore.getState().selectedDynamicMarkId).toBeNull();
    expect(useMusicStore.getState().selectedPerformanceMark?.markType).toBe(
      "pedal"
    );
  });
});
