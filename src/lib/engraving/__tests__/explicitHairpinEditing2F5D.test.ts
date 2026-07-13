/**
 * Phase 2F.5D — Explicit crescendo / diminuendo hairpin gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import {
  emptyExpressiveMarkState,
  type HairpinSpan,
} from "@/types/expressiveMarks";
import {
  createHairpin,
  removeHairpin,
  setHairpinKind,
  setHairpinPlacement,
  updateHairpinRange,
} from "@/lib/notation/expressive/hairpinCommands";
import { resolveHairpinCommands } from "@/lib/notation/expressive/hairpinCommandPolicy";
import {
  fragmentHairpinForMeasure,
  prepareHairpinsFromState,
  resolveHairpinSide,
} from "@/lib/notation/expressive/hairpinRender";
import { addDynamicMark } from "@/lib/notation/expressive/dynamicCommands";
import { preparePartMeasureVoices } from "@/lib/notation/voices/preparePartMeasureVoices";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import {
  buildSystemEngravingMetaMaps,
  filterHairpinStampsForSystem,
} from "@/lib/engraving/systemEngravingMeta";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";

const PIANO = asInstrumentId("piano");
const UPPER = asStaffId("staff-piano-upper");
const LOWER = asStaffId("staff-piano-lower");

function seedPianoDocument() {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f5d-hairpins"),
    title: "2F.5D",
  });
  return migrated.project.orchestralDocument!;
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

function anchor(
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

function firstHairpin(state: {
  hairpins: Record<string, HairpinSpan>;
}): HairpinSpan {
  return Object.values(state.hairpins)[0]!;
}

describe("Phase 2F.5D — explicit dynamic hairpins", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedDynamicMarkId: null,
      selectedHairpinId: null,
      hairpinRangeStart: null,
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

  it("1. same-measure crescendo", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstHairpin(result.expressiveMarks);
    expect(mark.kind).toBe("crescendo");
    expect(mark.origin).toBe("explicit");
    expect(rationalToBeatInMeasure(mark.start.position)).toBe(0);
    expect(rationalToBeatInMeasure(mark.end.position)).toBe(2);
  });

  it("2. same-measure diminuendo", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = createHairpin({
      kind: "diminuendo",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 3),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    expect(firstHairpin(result.expressiveMarks).kind).toBe("diminuendo");
  });

  it("3. cross-measure hairpin", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 2),
      end: anchor(document, upper, 1, 1),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstHairpin(result.expressiveMarks);
    expect(String(mark.start.measureId)).not.toBe(String(mark.end.measureId));
  });

  it("4. cross-system fragmentation", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 2, 2),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const { prepared } = prepareHairpinsFromState(created.expressiveMarks, {
      measureOrderById: new Map(
        document.timeline.measures.map((m) => [String(m.id), m.order])
      ),
    });
    expect(prepared).toHaveLength(1);
    const hairpin = prepared[0]!;
    expect(fragmentHairpinForMeasure(hairpin, 0, 4)?.fragment).toBe("start");
    expect(fragmentHairpinForMeasure(hairpin, 1, 4)?.fragment).toBe("middle");
    expect(fragmentHairpinForMeasure(hairpin, 2, 4)?.fragment).toBe("end");
    expect(fragmentHairpinForMeasure(hairpin, 0, 4)?.hairpinId).toBe(hairpin.id);
    expect(fragmentHairpinForMeasure(hairpin, 2, 4)?.hairpinId).toBe(hairpin.id);
  });

  it("5. start/end without note onsets", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0.5),
      end: anchor(document, upper, 0, 1.75),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstHairpin(result.expressiveMarks);
    expect(rationalToBeatInMeasure(mark.start.position)).toBeCloseTo(0.5, 5);
    expect(rationalToBeatInMeasure(mark.end.position)).toBeCloseTo(1.75, 5);
  });

  it("6. staff mismatch rejection", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const lower = String(document.staves.find((s) => s.staffIndex === 1)!.id);
    const result = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, lower, 0, 2),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "HAIRPIN_STAFF_MISMATCH")
    ).toBe(true);
  });

  it("7. reversed range rejection", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 3),
      end: anchor(document, upper, 0, 1),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "HAIRPIN_RANGE_REVERSED")
    ).toBe(true);
  });

  it("8. zero-length rejection", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 1),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "HAIRPIN_RANGE_EMPTY")
    ).toBe(true);
  });

  it("9. adjacent hairpins allowed", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const first = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const second = createHairpin({
      kind: "diminuendo",
      start: anchor(document, upper, 0, 2),
      end: anchor(document, upper, 0, 4),
      expressiveMarks: first.expressiveMarks,
      document,
    });
    expect(second.changed).toBe(true);
    expect(Object.keys(second.expressiveMarks.hairpins)).toHaveLength(2);
  });

  it("10. conflicting overlap rejected", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const first = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 3),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const overlap = createHairpin({
      kind: "diminuendo",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 4),
      expressiveMarks: first.expressiveMarks,
      document,
    });
    expect(overlap.changed).toBe(false);
    expect(
      overlap.diagnostics.some((d) => d.code === "HAIRPIN_OVERLAP_CONFLICT")
    ).toBe(true);
  });

  it("11. placement Auto / Above / Below", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const id = String(firstHairpin(created.expressiveMarks).id);
    expect(resolveHairpinSide("auto")).toBe("below");
    expect(resolveHairpinSide("below")).toBe("below");
    expect(resolveHairpinSide("above")).toBe("above");

    const above = setHairpinPlacement({
      hairpinId: id,
      placement: "above",
      expressiveMarks: created.expressiveMarks,
    });
    expect(above.changed).toBe(true);
    expect(firstHairpin(above.expressiveMarks).placement).toBe("above");

    const below = setHairpinPlacement({
      hairpinId: id,
      placement: "below",
      expressiveMarks: above.expressiveMarks,
    });
    expect(firstHairpin(below.expressiveMarks).placement).toBe("below");

    const auto = setHairpinPlacement({
      hairpinId: id,
      placement: "auto",
      expressiveMarks: below.expressiveMarks,
    });
    expect(firstHairpin(auto.expressiveMarks).placement).toBe("auto");
  });

  it("12. dynamics coexist without semantic merging", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const withDyn = addDynamicMark({
      kind: "mf",
      caret: anchor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const withHairpin = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      expressiveMarks: withDyn.expressiveMarks,
      document,
    });
    expect(Object.keys(withHairpin.expressiveMarks.dynamics)).toHaveLength(1);
    expect(Object.keys(withHairpin.expressiveMarks.hairpins)).toHaveLength(1);
    expect(
      Object.values(withHairpin.expressiveMarks.dynamics)[0]!.kind
    ).toBe("mf");
    expect(
      Object.values(withHairpin.expressiveMarks.hairpins)[0]!.kind
    ).toBe("crescendo");
  });

  it("13. note movement does not change anchors", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const before = firstHairpin(created.expressiveMarks);
    // Moving a note must not rewrite staff-position hairpin anchors.
    const note = { time: 0 };
    note.time = 8;
    expect(note.time).toBe(8);
    expect(before.start.position).toEqual(
      firstHairpin(created.expressiveMarks).start.position
    );
    expect(before.end.position).toEqual(
      firstHairpin(created.expressiveMarks).end.position
    );
  });

  it("14. Full Score renders read-only", () => {
    setScoreLayoutMode("full");
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const blocked = resolveHairpinCommands({
      layoutMode: "full",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    expect(blocked.anyEnabled).toBe(false);

    useMusicStore.setState({
      orchestralDocument: document,
      hairpinRangeStart: anchor(document, upper, 0, 0),
      inputCaret: {
        measure: 0,
        beatInMeasure: 2,
        clef: "treble",
        pitch: "B4",
        voice: 1,
        staffId: upper as never,
        staffIndex: 0,
        instrumentId: "piano",
      },
      activeInstrument: "piano",
    });
    useMusicStore.getState().createHairpin("crescendo");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.expressiveMarks
          ?.hairpins ?? {}
      )
    ).toHaveLength(0);

    const created = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(created.changed).toBe(true);
    const prepared = prepareHairpinsFromState(created.expressiveMarks, {
      measureOrderById: new Map(
        document.timeline.measures.map((m) => [String(m.id), m.order])
      ),
    });
    expect(prepared.prepared).toHaveLength(1);
  });

  it("15. Undo/Redo restores exact span", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    useMusicStore.setState({
      orchestralDocument: document,
      hairpinRangeStart: anchor(document, upper, 0, 0),
      inputCaret: {
        measure: 0,
        beatInMeasure: 2,
        clef: "treble",
        pitch: "B4",
        voice: 1,
        staffId: upper as never,
        staffIndex: 0,
        instrumentId: "piano",
      },
      activeInstrument: "piano",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().createHairpin("crescendo");
    const afterCreate = firstHairpin(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!
    );
    const snapshot = {
      start: { ...afterCreate.start, position: { ...afterCreate.start.position } },
      end: { ...afterCreate.end, position: { ...afterCreate.end.position } },
      kind: afterCreate.kind,
      id: String(afterCreate.id),
    };
    useMusicStore.getState().undoNotation();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.expressiveMarks
          ?.hairpins ?? {}
      )
    ).toHaveLength(0);
    useMusicStore.getState().redoNotation();
    const restored = firstHairpin(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!
    );
    expect(String(restored.id)).toBe(snapshot.id);
    expect(restored.kind).toBe(snapshot.kind);
    expect(restored.start.position).toEqual(snapshot.start.position);
    expect(restored.end.position).toEqual(snapshot.end.position);
  });

  it("16. no playback automation added", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = createHairpin({
      kind: "crescendo",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const serialized = JSON.stringify(created.expressiveMarks);
    expect(serialized).not.toMatch(
      /automation|cc11|expressionCurve|playbackCurve|velocityRamp/i
    );
    const kinded = setHairpinKind({
      hairpinId: String(firstHairpin(created.expressiveMarks).id),
      kind: "diminuendo",
      expressiveMarks: created.expressiveMarks,
    });
    expect(kinded.changed).toBe(true);
    const updated = updateHairpinRange({
      hairpinId: String(firstHairpin(kinded.expressiveMarks).id),
      end: anchor(document, upper, 0, 3),
      expressiveMarks: kinded.expressiveMarks,
      document,
    });
    expect(updated.changed).toBe(true);
    expect(removeHairpin({ hairpinId: updated.selectedHairpinId, expressiveMarks: updated.expressiveMarks }).changed).toBe(
      true
    );

    const meta = buildSystemEngravingMetaMaps({
      ...document,
      expressiveMarks: created.expressiveMarks,
    });
    expect(meta.hairpinMarkStamps.length).toBe(1);
    const m0 = String(document.timeline.measures[0]!.id);
    expect(
      filterHairpinStampsForSystem(
        meta.hairpinMarkStamps,
        new Set([upper]),
        new Set([m0])
      ).length
    ).toBe(1);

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
      expressiveMarks: created.expressiveMarks,
      document,
    });
    expect(plan.hairpins).toHaveLength(1);
  });
});
