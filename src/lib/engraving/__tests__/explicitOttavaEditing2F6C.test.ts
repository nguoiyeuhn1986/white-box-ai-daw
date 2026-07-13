/**
 * Phase 2F.6C — Explicit ottava span notation gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import {
  emptyPerformanceMarkState,
  type OttavaSpan,
} from "@/types/performanceMarks";
import {
  createOttavaSpan,
  removeOttavaSpan,
  setOttavaKind,
  setOttavaPlacement,
  setOttavaText,
  updateOttavaRange,
} from "@/lib/notation/performance/ottavaCommands";
import { resolveOttavaCommands } from "@/lib/notation/performance/ottavaCommandPolicy";
import {
  fragmentOttavaForMeasure,
  prepareOttavasFromState,
  resolveOttavaSide,
} from "@/lib/notation/performance/ottavaRender";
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
    projectId: asProjectId("2f6c-ottavas"),
    title: "2F.6C",
  });
  return migrated.project.orchestralDocument!;
}

function pianoSlots(document: ReturnType<typeof seedPianoDocument>) {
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
  beatInMeasure: number,
  instrumentId?: string
) {
  const slots = pianoSlots(document);
  return {
    instrumentId: instrumentId ?? slots.pianoId,
    staffId,
    measureIndex,
    beatInMeasure,
  };
}

function firstOttava(state: {
  ottavas: Record<string, OttavaSpan>;
}): OttavaSpan {
  return Object.values(state.ottavas)[0]!;
}

describe("Phase 2F.6C — explicit ottava notation", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedDynamicMarkId: null,
      selectedHairpinId: null,
      hairpinRangeStart: null,
      selectedPedalId: null,
      pedalRangeStart: null,
      selectedOttavaId: null,
      ottavaRangeStart: null,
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

  it("1. 8va creation", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstOttava(result.performanceMarks);
    expect(mark.kind).toBe("8va");
    expect(mark.origin).toBe("explicit");
    expect(mark.placement).toBe("auto");
    expect(rationalToBeatInMeasure(mark.start.position)).toBe(0);
    expect(rationalToBeatInMeasure(mark.end.position)).toBe(2);
  });

  it("2. 8vb creation", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createOttavaSpan({
      kind: "8vb",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 3),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    expect(firstOttava(result.performanceMarks).kind).toBe("8vb");
  });

  it("3. 15ma creation", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createOttavaSpan({
      kind: "15ma",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 3),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    expect(firstOttava(result.performanceMarks).kind).toBe("15ma");
  });

  it("4. 15mb creation", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createOttavaSpan({
      kind: "15mb",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 4),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    expect(firstOttava(result.performanceMarks).kind).toBe("15mb");
  });

  it("5. default placement (auto) resolves canonical side by kind", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);

    const eightUp = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const eightUpMark = firstOttava(eightUp.performanceMarks);
    expect(eightUpMark.placement).toBe("auto");
    expect(resolveOttavaSide(eightUpMark.kind, eightUpMark.placement)).toBe(
      "above"
    );

    const fifteenUp = createOttavaSpan({
      kind: "15ma",
      start: anchor(document, upper, 1, 0),
      end: anchor(document, upper, 1, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const fifteenUpMark = firstOttava(fifteenUp.performanceMarks);
    expect(resolveOttavaSide(fifteenUpMark.kind, fifteenUpMark.placement)).toBe(
      "above"
    );

    const eightDown = createOttavaSpan({
      kind: "8vb",
      start: anchor(document, upper, 2, 0),
      end: anchor(document, upper, 2, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const eightDownMark = firstOttava(eightDown.performanceMarks);
    expect(resolveOttavaSide(eightDownMark.kind, eightDownMark.placement)).toBe(
      "below"
    );

    const fifteenDown = createOttavaSpan({
      kind: "15mb",
      start: anchor(document, upper, 3, 0),
      end: anchor(document, upper, 3, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const fifteenDownMark = firstOttava(fifteenDown.performanceMarks);
    expect(
      resolveOttavaSide(fifteenDownMark.kind, fifteenDownMark.placement)
    ).toBe("below");
  });

  it("6. explicit placement overrides kind default", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const id = String(firstOttava(created.performanceMarks).id);

    const below = setOttavaPlacement({
      ottavaId: id,
      placement: "below",
      performanceMarks: created.performanceMarks,
    });
    expect(below.changed).toBe(true);
    const belowMark = firstOttava(below.performanceMarks);
    expect(belowMark.placement).toBe("below");
    expect(resolveOttavaSide(belowMark.kind, belowMark.placement)).toBe(
      "below"
    );

    const above = setOttavaPlacement({
      ottavaId: id,
      placement: "above",
      performanceMarks: below.performanceMarks,
    });
    expect(above.changed).toBe(true);
    const aboveMark = firstOttava(above.performanceMarks);
    expect(aboveMark.placement).toBe("above");
    expect(resolveOttavaSide(aboveMark.kind, aboveMark.placement)).toBe(
      "above"
    );
  });

  it("7. cross-measure span", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 2),
      end: anchor(document, upper, 1, 1),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstOttava(result.performanceMarks);
    expect(String(mark.start.measureId)).not.toBe(String(mark.end.measureId));
  });

  it("8. cross-system fragmentation", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 2, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const { prepared } = prepareOttavasFromState(created.performanceMarks, {
      measureOrderById: new Map(
        document.timeline.measures.map((m) => [String(m.id), m.order])
      ),
    });
    expect(prepared).toHaveLength(1);
    const ottava = prepared[0]!;
    expect(fragmentOttavaForMeasure(ottava, 0, 4)?.fragment).toBe("start");
    expect(fragmentOttavaForMeasure(ottava, 1, 4)?.fragment).toBe("middle");
    expect(fragmentOttavaForMeasure(ottava, 2, 4)?.fragment).toBe("end");
    expect(fragmentOttavaForMeasure(ottava, 0, 4)?.ottavaId).toBe(ottava.id);
    expect(fragmentOttavaForMeasure(ottava, 2, 4)?.ottavaId).toBe(ottava.id);
  });

  it("9. anchor without note onset", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0.5),
      end: anchor(document, upper, 0, 1.75),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstOttava(result.performanceMarks);
    expect(rationalToBeatInMeasure(mark.start.position)).toBeCloseTo(0.5, 5);
    expect(rationalToBeatInMeasure(mark.end.position)).toBeCloseTo(1.75, 5);
  });

  it("10. overlap rejection — same and different kinds both conflict", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const first = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 3),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const sameKindOverlap = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 4),
      performanceMarks: first.performanceMarks,
      document,
    });
    expect(sameKindOverlap.changed).toBe(false);
    expect(
      sameKindOverlap.diagnostics.some(
        (d) => d.code === "OTTAVA_OVERLAP_CONFLICT"
      )
    ).toBe(true);

    // Unlike pedals, different ottava kinds also conflict on the same staff.
    const differentKindOverlap = createOttavaSpan({
      kind: "15mb",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 4),
      performanceMarks: first.performanceMarks,
      document,
    });
    expect(differentKindOverlap.changed).toBe(false);
    expect(
      differentKindOverlap.diagnostics.some(
        (d) => d.code === "OTTAVA_OVERLAP_CONFLICT"
      )
    ).toBe(true);
  });

  it("10b. reversed and empty ranges are rejected", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const reversed = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 3),
      end: anchor(document, upper, 0, 1),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(reversed.changed).toBe(false);
    expect(
      reversed.diagnostics.some((d) => d.code === "OTTAVA_RANGE_REVERSED")
    ).toBe(true);

    const empty = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 1),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(empty.changed).toBe(false);
    expect(
      empty.diagnostics.some((d) => d.code === "OTTAVA_RANGE_EMPTY")
    ).toBe(true);
  });

  it("11. adjacent spans allowed", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const first = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const adjacent = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 2),
      end: anchor(document, upper, 0, 4),
      performanceMarks: first.performanceMarks,
      document,
    });
    expect(adjacent.changed).toBe(true);
    expect(Object.keys(adjacent.performanceMarks.ottavas)).toHaveLength(2);
  });

  it("12. re-pitch preserves stored pitch and ottava span independently", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const before = firstOttava(created.performanceMarks);

    useMusicStore.setState({
      orchestralDocument: {
        ...document,
        performanceMarks: created.performanceMarks,
      },
      tracks: {
        ...emptyTracks(),
        strings: [
          {
            id: "n1",
            pitch: "C4",
            time: 0,
            duration: 1,
            velocity: 80,
            instrument: "piano",
          },
        ],
      },
      selectedNoteIds: ["n1"],
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });

    useMusicStore.getState().repitchNote("strings", "n1", "D4");

    const nextState = useMusicStore.getState();
    expect(nextState.tracks.strings.find((n) => n.id === "n1")?.pitch).toBe(
      "D4"
    );
    const after = firstOttava(
      nextState.orchestralDocument?.performanceMarks ?? emptyPerformanceMarkState()
    );
    expect(String(after.id)).toBe(String(before.id));
    expect(after.kind).toBe(before.kind);
    expect(after.start.position).toEqual(before.start.position);
    expect(after.end.position).toEqual(before.end.position);
  });

  it("13. clef change does not affect ottava span identity", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const before = firstOttava(created.performanceMarks);

    useMusicStore.setState({
      orchestralDocument: {
        ...document,
        performanceMarks: created.performanceMarks,
      },
    });

    useMusicStore.getState().setInputCaret({
      measure: 0,
      beatInMeasure: 0,
      clef: "bass",
      pitch: "C3",
      voice: 1,
      staffId: upper as never,
      staffIndex: 0,
      instrumentId: "piano",
    });

    const after = firstOttava(
      useMusicStore.getState().orchestralDocument!.performanceMarks!
    );
    expect(String(after.id)).toBe(String(before.id));
    expect(after.start).toEqual(before.start);
    expect(after.end).toEqual(before.end);
  });

  it("14. Piano upper/lower staff distinction + staff mismatch rejection", () => {
    const document = seedPianoDocument();
    const { upper, lower } = pianoSlots(document);
    const onUpper = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(String(firstOttava(onUpper.performanceMarks).staffId)).toBe(upper);

    const onLower = createOttavaSpan({
      kind: "8vb",
      start: anchor(document, lower, 0, 0),
      end: anchor(document, lower, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(String(firstOttava(onLower.performanceMarks).staffId)).toBe(lower);

    const mismatch = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, lower, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(mismatch.changed).toBe(false);
    expect(
      mismatch.diagnostics.some((d) => d.code === "OTTAVA_STAFF_MISMATCH")
    ).toBe(true);
  });

  it("15. Full Score renders read-only", () => {
    setScoreLayoutMode("full");
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const blocked = resolveOttavaCommands({
      layoutMode: "full",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: "piano",
    });
    expect(blocked.anyEnabled).toBe(false);

    useMusicStore.setState({
      orchestralDocument: document,
      ottavaRangeStart: anchor(document, upper, 0, 0),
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
    useMusicStore.getState().createOttava("8va");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.performanceMarks
          ?.ottavas ?? {}
      )
    ).toHaveLength(0);

    const created = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(created.changed).toBe(true);
    const prepared = prepareOttavasFromState(created.performanceMarks, {
      measureOrderById: new Map(
        document.timeline.measures.map((m) => [String(m.id), m.order])
      ),
    });
    expect(prepared.prepared).toHaveLength(1);
  });

  it("16. Undo/Redo exact metadata restoration via store", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    useMusicStore.setState({
      orchestralDocument: document,
      ottavaRangeStart: anchor(document, upper, 0, 0),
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
    useMusicStore.getState().createOttava("15ma");
    const afterCreate = firstOttava(
      useMusicStore.getState().orchestralDocument!.performanceMarks!
    );
    const snapshot = {
      start: {
        ...afterCreate.start,
        position: { ...afterCreate.start.position },
      },
      end: { ...afterCreate.end, position: { ...afterCreate.end.position } },
      kind: afterCreate.kind,
      placement: afterCreate.placement,
      id: String(afterCreate.id),
    };
    useMusicStore.getState().undoNotation();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.performanceMarks
          ?.ottavas ?? {}
      )
    ).toHaveLength(0);
    useMusicStore.getState().redoNotation();
    const restored = firstOttava(
      useMusicStore.getState().orchestralDocument!.performanceMarks!
    );
    expect(String(restored.id)).toBe(snapshot.id);
    expect(restored.kind).toBe(snapshot.kind);
    expect(restored.placement).toBe(snapshot.placement);
    expect(restored.start.position).toEqual(snapshot.start.position);
    expect(restored.end.position).toEqual(snapshot.end.position);
  });

  it("17. no playback or MIDI transposition", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const serialized = JSON.stringify(created.performanceMarks);
    expect(serialized).not.toMatch(
      /midiTranspose|playbackOctave|soundingPitch|cc.*/i
    );

    const id = String(firstOttava(created.performanceMarks).id);
    const kinded = setOttavaKind({
      ottavaId: id,
      kind: "15ma",
      performanceMarks: created.performanceMarks,
      document,
    });
    expect(kinded.changed).toBe(true);

    const texted = setOttavaText({
      ottavaId: id,
      text: "custom",
      performanceMarks: kinded.performanceMarks,
    });
    expect(texted.changed).toBe(true);
    expect(firstOttava(texted.performanceMarks).text).toBe("custom");

    const updated = updateOttavaRange({
      ottavaId: id,
      end: anchor(document, upper, 0, 3),
      performanceMarks: texted.performanceMarks,
      document,
    });
    expect(updated.changed).toBe(true);
    expect(
      removeOttavaSpan({
        ottavaId: updated.selectedOttavaId,
        performanceMarks: updated.performanceMarks,
      }).changed
    ).toBe(true);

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
      performanceMarks: created.performanceMarks,
      document,
    });
    expect(plan.ottavas).toHaveLength(1);
  });
});
