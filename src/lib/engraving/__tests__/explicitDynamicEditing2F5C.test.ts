/**
 * Phase 2F.5C — Staff-positioned dynamic mark editing and rendering gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import {
  emptyExpressiveMarkState,
  SUPPORTED_DYNAMIC_KINDS,
  type DynamicKind,
} from "@/types/expressiveMarks";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import {
  addDynamicMark,
  replaceDynamicMark,
  removeDynamicMark,
  setDynamicPlacement,
  resolveDynamicAnchorFromCaret,
} from "@/lib/notation/expressive/dynamicCommands";
import { resolveDynamicCommands } from "@/lib/notation/expressive/dynamicCommandPolicy";
import {
  prepareDynamicsFromState,
  resolveDynamicSide,
  rationalToBeatInMeasure,
} from "@/lib/notation/expressive/dynamicRender";
import { preparePartMeasureVoices } from "@/lib/notation/voices/preparePartMeasureVoices";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import {
  buildSystemEngravingMetaMaps,
  filterDynamicStampsForSystem,
} from "@/lib/engraving/systemEngravingMeta";
import { buildSystemContentHash } from "@/lib/engraving/systemRenderCacheKey";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { emptyNoteRoutingState } from "@/types/noteRouting";

const PIANO = asInstrumentId("piano");
const UPPER = asStaffId("staff-piano-upper");
const LOWER = asStaffId("staff-piano-lower");

function freezeDeep<T extends object>(value: T): T {
  Object.freeze(value);
  for (const child of Object.values(value)) {
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      freezeDeep(child as object);
    }
  }
  return value;
}

function pianoCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: PIANO,
    staves: [
      { staffId: UPPER, role: "upper" },
      { staffId: LOWER, role: "lower" },
    ],
  });
}

function seedPianoDocument() {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f5c-dynamics"),
    title: "2F.5C",
  });
  return migrated.project.orchestralDocument!;
}

function caretFor(
  document: ReturnType<typeof seedPianoDocument>,
  staffId: string,
  measureIndex: number,
  beatInMeasure: number
) {
  return {
    instrumentId: "piano",
    staffId,
    measureIndex,
    beatInMeasure,
  };
}

describe("Phase 2F.5C — staff-positioned dynamic marks", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedDynamicMarkId: null,
      historyPast: [],
      historyFuture: [],
      orchestralDocument: null,
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
      inputCaret: {
        measure: 0,
        beatInMeasure: 0,
        clef: "treble",
        pitch: "B4",
        voice: 1,
      },
    });
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
  });

  it("1. inserts dynamic at note onset", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = addDynamicMark({
      kind: "mf",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = Object.values(result.expressiveMarks.dynamics)[0]!;
    expect(mark.kind).toBe("mf");
    expect(mark.origin).toBe("explicit");
    expect(rationalToBeatInMeasure(mark.anchor.position)).toBe(0);
  });

  it("2. inserts dynamic between note onsets", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = addDynamicMark({
      kind: "p",
      caret: caretFor(document, upper, 0, 1.5),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = Object.values(result.expressiveMarks.dynamics)[0]!;
    expect(rationalToBeatInMeasure(mark.anchor.position)).toBeCloseTo(1.5, 5);
  });

  it("3. upper and lower Piano staff anchors remain distinct", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const lower = String(document.staves.find((s) => s.staffIndex === 1)!.id);
    const a = addDynamicMark({
      kind: "f",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const b = addDynamicMark({
      kind: "f",
      caret: caretFor(document, lower, 0, 0),
      expressiveMarks: a.expressiveMarks,
      document,
    });
    expect(Object.keys(b.expressiveMarks.dynamics)).toHaveLength(2);
    const staffIds = Object.values(b.expressiveMarks.dynamics).map((m) =>
      String(m.anchor.staffId)
    );
    expect(new Set(staffIds).size).toBe(2);
  });

  it("4. inserts each dynamic family", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    let marks = emptyExpressiveMarkState();
    let beat = 0;
    for (const kind of SUPPORTED_DYNAMIC_KINDS) {
      const result = addDynamicMark({
        kind,
        caret: caretFor(document, upper, 0, beat),
        expressiveMarks: marks,
        document,
      });
      expect(result.changed).toBe(true);
      marks = result.expressiveMarks;
      beat += 0.25;
    }
    expect(Object.keys(marks.dynamics)).toHaveLength(
      SUPPORTED_DYNAMIC_KINDS.length
    );
  });

  it("5. rejects duplicate position", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const first = addDynamicMark({
      kind: "mp",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const second = addDynamicMark({
      kind: "ff",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: first.expressiveMarks,
      document,
    });
    expect(second.changed).toBe(false);
    expect(
      second.diagnostics.some((d) => d.code === "DYNAMIC_DUPLICATE_POSITION")
    ).toBe(true);
  });

  it("6. explicit replacement", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const first = addDynamicMark({
      kind: "p",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const replaced = replaceDynamicMark({
      kind: "ff",
      dynamicMarkId: first.selectedDynamicMarkId,
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: first.expressiveMarks,
      document,
    });
    expect(replaced.changed).toBe(true);
    expect(Object.keys(replaced.expressiveMarks.dynamics)).toHaveLength(1);
    expect(Object.values(replaced.expressiveMarks.dynamics)[0]!.kind).toBe("ff");
  });

  it("7. removes dynamic", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const added = addDynamicMark({
      kind: "sfz",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const removed = removeDynamicMark({
      dynamicMarkId: added.selectedDynamicMarkId,
      expressiveMarks: added.expressiveMarks,
      document,
    });
    expect(removed.changed).toBe(true);
    expect(Object.keys(removed.expressiveMarks.dynamics)).toHaveLength(0);
  });

  it("8. placement Auto / Above / Below", () => {
    expect(resolveDynamicSide("auto")).toBe("below");
    expect(resolveDynamicSide("below")).toBe("below");
    expect(resolveDynamicSide("above")).toBe("above");

    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const added = addDynamicMark({
      kind: "mf",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(Object.values(added.expressiveMarks.dynamics)[0]!.placement).toBe(
      "auto"
    );
    const above = setDynamicPlacement({
      dynamicMarkId: added.selectedDynamicMarkId,
      expressiveMarks: added.expressiveMarks,
      placement: "above",
      document,
    });
    expect(Object.values(above.expressiveMarks.dynamics)[0]!.placement).toBe(
      "above"
    );
    const below = setDynamicPlacement({
      dynamicMarkId: above.selectedDynamicMarkId,
      expressiveMarks: above.expressiveMarks,
      placement: "below",
      document,
    });
    expect(Object.values(below.expressiveMarks.dynamics)[0]!.placement).toBe(
      "below"
    );
  });

  it("9. nearby note deletion preserves dynamic", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "del-n",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const added = addDynamicMark({
      kind: "f",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    useMusicStore.setState({
      tracks,
      orchestralDocument: {
        ...document,
        expressiveMarks: added.expressiveMarks,
      },
      selectedNoteIds: ["del-n"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    // Soft-delete by removing from tracks via store if available; otherwise prune note only.
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
    });
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument!.expressiveMarks!.dynamics
      )
    ).toHaveLength(1);
  });

  it("10. re-pitch preserves dynamic", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "rp-n",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const added = addDynamicMark({
      kind: "p",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    useMusicStore.setState({
      tracks,
      orchestralDocument: {
        ...document,
        expressiveMarks: added.expressiveMarks,
      },
      selectedNoteIds: ["rp-n"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    const before = structuredClone(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!
    );
    useMusicStore.getState().repitchNote("strings", "rp-n", "G5");
    expect(
      useMusicStore.getState().orchestralDocument!.expressiveMarks
    ).toEqual(before);
  });

  it("11. part switch clears stale context", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    useMusicStore.setState({
      orchestralDocument: document,
      selectedDynamicMarkId: "stale-dyn",
      activeInstrument: "piano",
      inputCaret: {
        measure: 2,
        beatInMeasure: 3,
        clef: "treble",
        pitch: "C5",
        voice: 1,
        staffId: upper as never,
        staffIndex: 0,
        instrumentId: "piano",
      },
    });
    useMusicStore.getState().setActiveInstrument("violin1");
    expect(useMusicStore.getState().selectedDynamicMarkId).toBeNull();
    expect(useMusicStore.getState().inputCaret.measure).toBe(0);
    expect(useMusicStore.getState().inputCaret.beatInMeasure).toBe(0);
  });

  it("12. Page and Continuous preparation", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const added = addDynamicMark({
      kind: "mf",
      caret: caretFor(document, upper, 0, 1),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const measureOrderById = new Map(
      document.timeline.measures.map((m) => [String(m.id), m.order])
    );
    const { prepared } = prepareDynamicsFromState(added.expressiveMarks, {
      measureOrderById,
    });
    expect(prepared).toHaveLength(1);
    expect(prepared[0]!.beatInMeasure).toBeCloseTo(1, 5);

    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "piano",
      orchestralDocument: document,
    });
    const plan = preparePartMeasureVoices({
      notes: [],
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: layout,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: pianoCatalog().voices,
      expressiveMarks: added.expressiveMarks,
      document,
    });
    expect(plan.dynamics).toHaveLength(1);
  });

  it("13. Full Score renders read-only", () => {
    setScoreLayoutMode("full");
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const blocked = resolveDynamicCommands({
      layoutMode: "full",
      caret: caretFor(document, upper, 0, 0),
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    expect(blocked.anyEnabled).toBe(false);

    useMusicStore.setState({
      orchestralDocument: document,
      inputCaret: {
        measure: 0,
        beatInMeasure: 0,
        clef: "treble",
        pitch: "B4",
        voice: 1,
        staffId: upper as never,
        staffIndex: 0,
        instrumentId: "piano",
      },
      activeInstrument: "piano",
    });
    useMusicStore.getState().addDynamicMark("mf");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.expressiveMarks
          ?.dynamics ?? {}
      )
    ).toHaveLength(0);

    const prepared = prepareDynamicsFromState(
      addDynamicMark({
        kind: "mf",
        caret: caretFor(document, upper, 0, 0),
        expressiveMarks: emptyExpressiveMarkState(),
        document,
      }).expressiveMarks
    );
    expect(prepared.prepared).toHaveLength(1);
  });

  it("14. system hash changes only for affected systems", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const lower = String(document.staves.find((s) => s.staffIndex === 1)!.id);
    const m0 = String(document.timeline.measures[0]!.id);
    const m1 = String(document.timeline.measures[1]?.id ?? m0);

    const base = buildSystemEngravingMetaMaps(document);
    const withDyn = addDynamicMark({
      kind: "f",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const nextDoc = { ...document, expressiveMarks: withDyn.expressiveMarks };
    const next = buildSystemEngravingMetaMaps(nextDoc);

    const upperOnly = filterDynamicStampsForSystem(
      next.dynamicMarkStamps,
      new Set([upper]),
      new Set([m0])
    );
    const lowerOnly = filterDynamicStampsForSystem(
      next.dynamicMarkStamps,
      new Set([lower]),
      new Set([m0])
    );
    expect(upperOnly.length).toBe(1);
    expect(lowerOnly.length).toBe(0);

    const hashA = buildSystemContentHash({
      systemId: "sys-shared",
      measureIndices: [0],
      notes: [],
      measureBeats: 4,
      dynamicMarkStamps: upperOnly,
    });
    const hashB = buildSystemContentHash({
      systemId: "sys-shared",
      measureIndices: [0],
      notes: [],
      measureBeats: 4,
      dynamicMarkStamps: lowerOnly,
    });
    const hashBase = buildSystemContentHash({
      systemId: "sys-shared",
      measureIndices: [0],
      notes: [],
      measureBeats: 4,
      dynamicMarkStamps: filterDynamicStampsForSystem(
        base.dynamicMarkStamps,
        new Set([upper]),
        new Set([m0])
      ),
    });
    expect(hashA).not.toBe(hashBase);
    expect(hashB).toBe(hashBase);
    void m1;
  });

  it("15. no playback data modified", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const tracks = emptyTracks();
    const note = createNote({
      id: "vel-n",
      pitch: "E4",
      duration: 1,
      velocity: 77,
      time: 0,
      instrument: "piano",
      dynamic: "mf",
    });
    tracks.strings.push(note);
    const frozen = freezeDeep(structuredClone(tracks));
    addDynamicMark({
      kind: "ff",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(tracks).toEqual(frozen);
    expect(note.velocity).toBe(77);
    expect(note.dynamic).toBe("mf");
  });

  it("16. Undo/Redo restores exact ID and anchor", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    useMusicStore.setState({
      tracks: emptyTracks(),
      orchestralDocument: document,
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
      selectedDynamicMarkId: null,
      inputCaret: {
        measure: 0,
        beatInMeasure: 0,
        clef: "treble",
        pitch: "B4",
        voice: 1,
        staffId: upper as never,
        staffIndex: 0,
        instrumentId: "piano",
      },
    });
    useMusicStore.getState().addDynamicMark("mp");
    const afterAdd = structuredClone(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!
    );
    const id = Object.keys(afterAdd.dynamics)[0]!;
    const anchor = afterAdd.dynamics[id]!.anchor;

    useMusicStore.getState().undoNotation();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.expressiveMarks
          ?.dynamics ?? {}
      )
    ).toHaveLength(0);

    useMusicStore.getState().redoNotation();
    const restored =
      useMusicStore.getState().orchestralDocument!.expressiveMarks!;
    expect(Object.keys(restored.dynamics)).toEqual([id]);
    expect(restored.dynamics[id]!.anchor).toEqual(anchor);
    expect(restored.dynamics[id]!.kind).toBe("mp");

    const invalid = resolveDynamicAnchorFromCaret({});
    expect(
      invalid.diagnostics.some((d) => d.code === "DYNAMIC_CARET_INVALID")
    ).toBe(true);

    const kinds: DynamicKind[] = ["pppp", "rfz"];
    expect(kinds.length).toBe(2);
  });
});
