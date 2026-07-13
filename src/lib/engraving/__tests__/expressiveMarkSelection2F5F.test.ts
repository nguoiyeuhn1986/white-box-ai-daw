/**
 * Phase 2F.5F — Expressive mark selection, hit testing, and inspector gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { addArticulation } from "@/lib/notation/expressive/articulationCommands";
import { addDynamicMark } from "@/lib/notation/expressive/dynamicCommands";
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
  buildExpressiveMarkHit,
  clearExpressiveMarkHitboxes,
  createEmptyExpressiveMarkHitboxRegistry,
  findExpressiveMarkAtPoint,
  registerExpressiveMarkHitbox,
  resolvePartPointerHit,
  toSelectedExpressiveMark,
} from "@/lib/notation/expressive/expressiveMarkHitboxes";
import { rebuildExpressiveMarkHitboxesAfterPaint } from "@/lib/notation/expressive/rebuildExpressiveMarkHitboxes";
import {
  createEmptyRelationHitboxRegistry,
  findNoteheadAtPoint,
  findRelationAtPoint,
  registerNoteheadHitbox,
  registerRelationHitbox,
  buildRelationHitFromNoteBounds,
} from "@/lib/notation/relations/relationHitboxes";
import { asVoiceId } from "@/types/orchestralScore";

const PIANO = asInstrumentId("piano");
const UPPER = asStaffId("staff-piano-upper");
const LOWER = asStaffId("staff-piano-lower");

function pianoCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: PIANO,
    staves: [
      { staffId: UPPER, role: "upper" },
      { staffId: LOWER, role: "lower" },
    ],
  });
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f5f-expressive-select"),
    title: "2F.5F",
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

describe("Phase 2F.5F — expressive mark selection and inspector", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedNotationRelation: null,
      selectedExpressiveMark: null,
      selectedDynamicMarkId: null,
      selectedHairpinId: null,
      selectedExpressionTextId: null,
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

  it("1. articulation selection", () => {
    const hit = buildExpressiveMarkHit({
      markType: "articulation",
      markId: "art-1",
      instrumentId: "piano",
      staffId: String(UPPER),
      bounds: { x: 20, y: 10, width: 10, height: 10 },
    });
    const registry = createEmptyExpressiveMarkHitboxRegistry();
    registerExpressiveMarkHitbox(registry, hit);
    const found = findExpressiveMarkAtPoint(registry, 25, 15);
    expect(found?.markId).toBe("art-1");
    useMusicStore.getState().setSelectedExpressiveMark(toSelectedExpressiveMark(found!));
    expect(useMusicStore.getState().selectedExpressiveMark?.markType).toBe(
      "articulation"
    );
    expect(useMusicStore.getState().selectedNoteIds).toEqual([]);
  });

  it("2. dynamic selection", () => {
    const registry = createEmptyExpressiveMarkHitboxRegistry();
    registerExpressiveMarkHitbox(
      registry,
      buildExpressiveMarkHit({
        markType: "dynamic",
        markId: "dyn-1",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 40, y: 60, width: 14, height: 12 },
      })
    );
    const found = findExpressiveMarkAtPoint(registry, 45, 65);
    expect(found?.markType).toBe("dynamic");
    useMusicStore.getState().setSelectedExpressiveMark(toSelectedExpressiveMark(found!));
    expect(useMusicStore.getState().selectedDynamicMarkId).toBe("dyn-1");
  });

  it("3. hairpin selection", () => {
    const registry = createEmptyExpressiveMarkHitboxRegistry();
    registerExpressiveMarkHitbox(
      registry,
      buildExpressiveMarkHit({
        markType: "hairpin",
        markId: "hp-1",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 10, y: 70, width: 80, height: 12 },
      })
    );
    expect(findExpressiveMarkAtPoint(registry, 50, 75)?.markId).toBe("hp-1");
  });

  it("4. expression text selection", () => {
    const registry = createEmptyExpressiveMarkHitboxRegistry();
    registerExpressiveMarkHitbox(
      registry,
      buildExpressiveMarkHit({
        markType: "expressionText",
        markId: "txt-1",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 30, y: 5, width: 40, height: 12 },
      })
    );
    const found = findExpressiveMarkAtPoint(registry, 40, 10);
    expect(found?.markType).toBe("expressionText");
    useMusicStore.getState().setSelectedExpressiveMark(toSelectedExpressiveMark(found!));
    expect(useMusicStore.getState().selectedExpressionTextId).toBe("txt-1");
  });

  it("5. notehead priority", () => {
    const relationRegistry = createEmptyRelationHitboxRegistry();
    registerNoteheadHitbox(relationRegistry, "n1", {
      x: 20,
      y: 20,
      width: 12,
      height: 12,
    });
    const expressiveRegistry = createEmptyExpressiveMarkHitboxRegistry();
    registerExpressiveMarkHitbox(
      expressiveRegistry,
      buildExpressiveMarkHit({
        markType: "dynamic",
        markId: "dyn-overlap",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 18, y: 18, width: 20, height: 20 },
      })
    );
    const pointer = resolvePartPointerHit({
      notehead: findNoteheadAtPoint(relationRegistry, 24, 24),
      expressive: findExpressiveMarkAtPoint(expressiveRegistry, 24, 24),
      relation: null,
    });
    expect(pointer.kind).toBe("notehead");
  });

  it("6. existing tie/slur relation remains selectable", () => {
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
    const expressiveRegistry = createEmptyExpressiveMarkHitboxRegistry();
    registerExpressiveMarkHitbox(
      expressiveRegistry,
      buildExpressiveMarkHit({
        markType: "dynamic",
        markId: "dyn-away",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 200, y: 200, width: 10, height: 10 },
      })
    );
    const pointer = resolvePartPointerHit({
      notehead: findNoteheadAtPoint(relationRegistry, 30, 12),
      expressive: findExpressiveMarkAtPoint(expressiveRegistry, 30, 12),
      relation: findRelationAtPoint(relationRegistry, 30, 12),
    });
    expect(pointer.kind).toBe("relation");
  });

  it("7. Delete removes only selected mark", () => {
    const document = seedDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const notes = [
      createNote({
        id: "keep-1",
        pitch: "C4",
        time: 0,
        duration: 1,
        velocity: 80,
        instrument: "piano",
        writtenDuration: "q",
      }),
    ];
    const withArt = addArticulation({
      kind: "staccato",
      noteIds: ["keep-1"],
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: pianoCatalog().voices,
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const artId = Object.keys(withArt.expressiveMarks.articulations)[0]!;
    useMusicStore.setState({
      tracks: { ...emptyTracks(), strings: notes },
      orchestralDocument: {
        ...document,
        expressiveMarks: withArt.expressiveMarks,
      },
      selectedExpressiveMark: {
        markType: "articulation",
        markId: artId,
        instrumentId: PIANO,
        staffId: asStaffId(upper),
      },
    });
    useMusicStore.getState().deleteSelectedExpressiveMark();
    expect(
      useMusicStore.getState().orchestralDocument?.expressiveMarks?.articulations[
        artId
      ]
    ).toBeUndefined();
    expect(useMusicStore.getState().tracks.strings).toHaveLength(1);
    expect(useMusicStore.getState().tracks.strings[0]!.pitch).toBe("C4");
  });

  it("8. Escape clears selection", () => {
    useMusicStore.setState({
      selectedExpressiveMark: {
        markType: "dynamic",
        markId: "dyn-x",
        instrumentId: PIANO,
        staffId: UPPER,
      },
      selectedDynamicMarkId: "dyn-x",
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
    useMusicStore.getState().clearSelectedExpressiveMark();
    expect(useMusicStore.getState().selectedExpressiveMark).toBeNull();
    expect(useMusicStore.getState().selectedDynamicMarkId).toBeNull();
  });

  it("9. inspector edits correct canonical ID", () => {
    const document = seedDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = addDynamicMark({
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
    const id = Object.keys(created.expressiveMarks.dynamics)[0]!;
    const snapshot = buildCompositionInspector(
      inspectorInput({
        selectedExpressiveMark: {
          markType: "dynamic",
          markId: id,
          instrumentId: PIANO,
          staffId: asStaffId(upper),
        },
        expressiveMarks: created.expressiveMarks,
      })
    );
    expect(snapshot.contextKind).toBe("dynamicMark");
    expect(snapshot.fields.some((f) => f.id === "dyn-kind")).toBe(true);
    expect(snapshot.fields.find((f) => f.id === "dyn-kind")?.value).toBe("mf");
  });

  it("10. part switch clears stale selection", () => {
    useMusicStore.setState({
      orchestralDocument: seedDocument(),
      selectedExpressiveMark: {
        markType: "hairpin",
        markId: "hp",
        instrumentId: PIANO,
        staffId: UPPER,
      },
      selectedHairpinId: "hp",
      activeInstrument: "piano",
    });
    useMusicStore.getState().setActiveInstrument("violin1");
    expect(useMusicStore.getState().selectedExpressiveMark).toBeNull();
    expect(useMusicStore.getState().selectedHairpinId).toBeNull();
  });

  it("11. zoom/layout refreshes hitboxes", () => {
    const registry = createEmptyExpressiveMarkHitboxRegistry();
    registerExpressiveMarkHitbox(
      registry,
      buildExpressiveMarkHit({
        markType: "dynamic",
        markId: "old",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 0, y: 0, width: 10, height: 10 },
      })
    );
    clearExpressiveMarkHitboxes(registry);
    expect(registry.marks).toHaveLength(0);
    rebuildExpressiveMarkHitboxesAfterPaint({
      registry,
      instrumentId: "piano",
      noteIdToStaveNote: new Map(),
      articulations: [],
      dynamics: [
        {
          id: "new-dyn",
          kind: "f",
          placement: "auto",
          instrumentId: "piano",
          staffId: String(UPPER),
          measureId: "m0",
          measureIndex: 0,
          position: { numerator: 0, denominator: 1 },
          beatInMeasure: 0,
        },
      ],
      hairpins: [],
      expressionTexts: [],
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
    expect(registry.marks.some((m) => m.markId === "new-dyn")).toBe(true);
  });

  it("12. transparent bounds do not intercept canvas", () => {
    const registry = createEmptyExpressiveMarkHitboxRegistry();
    registerExpressiveMarkHitbox(
      registry,
      buildExpressiveMarkHit({
        markType: "dynamic",
        markId: "tiny",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 10, y: 10, width: 0, height: 10 },
      })
    );
    expect(registry.marks).toHaveLength(0);
    registerExpressiveMarkHitbox(
      registry,
      buildExpressiveMarkHit({
        markType: "dynamic",
        markId: "ok",
        instrumentId: "piano",
        staffId: String(UPPER),
        bounds: { x: 10, y: 10, width: 12, height: 12 },
        padX: 2,
        padY: 2,
      })
    );
    expect(findExpressiveMarkAtPoint(registry, 100, 100)).toBeNull();
    expect(findExpressiveMarkAtPoint(registry, 16, 16)?.markId).toBe("ok");
  });

  it("13. Full Score remains read-only", () => {
    setScoreLayoutMode("full");
    const document = seedDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = addDynamicMark({
      kind: "p",
      caret: {
        instrumentId: "piano",
        staffId: upper,
        measureIndex: 0,
        beatInMeasure: 0,
      },
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const id = Object.keys(created.expressiveMarks.dynamics)[0]!;
    useMusicStore.setState({
      orchestralDocument: {
        ...document,
        expressiveMarks: created.expressiveMarks,
      },
      selectedExpressiveMark: {
        markType: "dynamic",
        markId: id,
        instrumentId: PIANO,
        staffId: asStaffId(upper),
      },
      selectedDynamicMarkId: id,
    });
    useMusicStore.getState().deleteSelectedExpressiveMark();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.expressiveMarks
          ?.dynamics ?? {}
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
    useMusicStore.getState().setSelectedExpressiveMark({
      markType: "expressionText",
      markId: "txt",
      instrumentId: PIANO,
      staffId: UPPER,
    });
    expect(useMusicStore.getState().selectedNoteIds).toEqual([]);
    expect(useMusicStore.getState().tracks.strings[0]!.pitch).toBe("E4");
    expect(useMusicStore.getState().tracks.strings[0]!.velocity).toBe(90);
  });
});
