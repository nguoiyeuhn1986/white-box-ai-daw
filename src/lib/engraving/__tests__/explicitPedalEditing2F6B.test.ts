/**
 * Phase 2F.6B — Explicit piano pedal notation gate.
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
  type PedalSpan,
} from "@/types/performanceMarks";
import {
  addPedalChange,
  createPedalSpan,
  removePedalChange,
  removePedalSpan,
  setPedalKind,
  setPedalStyle,
  updatePedalRange,
} from "@/lib/notation/performance/pedalCommands";
import { resolvePedalCommands } from "@/lib/notation/performance/pedalCommandPolicy";
import {
  fragmentPedalForMeasure,
  preparePedalsFromState,
} from "@/lib/notation/performance/pedalRender";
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
    projectId: asProjectId("2f6b-pedals"),
    title: "2F.6B",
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

function firstPedal(state: { pedals: Record<string, PedalSpan> }): PedalSpan {
  return Object.values(state.pedals)[0]!;
}

describe("Phase 2F.6B — explicit piano pedal notation", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedDynamicMarkId: null,
      selectedHairpinId: null,
      hairpinRangeStart: null,
      selectedPedalId: null,
      pedalRangeStart: null,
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

  it("1. sustain pedal creation", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstPedal(result.performanceMarks);
    expect(mark.kind).toBe("sustain");
    expect(mark.origin).toBe("explicit");
    expect(mark.style).toBe("line");
    expect(rationalToBeatInMeasure(mark.start.position)).toBe(0);
    expect(rationalToBeatInMeasure(mark.end.position)).toBe(2);
  });

  it("2. sostenuto pedal creation", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createPedalSpan({
      kind: "sostenuto",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 3),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    expect(firstPedal(result.performanceMarks).kind).toBe("sostenuto");
  });

  it("3. una-corda creation", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createPedalSpan({
      kind: "unaCorda",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 3),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    expect(firstPedal(result.performanceMarks).kind).toBe("unaCorda");
  });

  it("4. same-measure span", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0.5),
      end: anchor(document, upper, 0, 3.5),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstPedal(result.performanceMarks);
    expect(String(mark.start.measureId)).toBe(String(mark.end.measureId));
  });

  it("5. cross-measure span", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 2),
      end: anchor(document, upper, 1, 1),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstPedal(result.performanceMarks);
    expect(String(mark.start.measureId)).not.toBe(String(mark.end.measureId));
  });

  it("6. cross-system fragmentation", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 2, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const { prepared } = preparePedalsFromState(created.performanceMarks, {
      measureOrderById: new Map(
        document.timeline.measures.map((m) => [String(m.id), m.order])
      ),
    });
    expect(prepared).toHaveLength(1);
    const pedal = prepared[0]!;
    expect(fragmentPedalForMeasure(pedal, 0, 4)?.fragment).toBe("start");
    expect(fragmentPedalForMeasure(pedal, 1, 4)?.fragment).toBe("middle");
    expect(fragmentPedalForMeasure(pedal, 2, 4)?.fragment).toBe("end");
    expect(fragmentPedalForMeasure(pedal, 0, 4)?.pedalId).toBe(pedal.id);
    expect(fragmentPedalForMeasure(pedal, 2, 4)?.pedalId).toBe(pedal.id);
  });

  it("7. Line / Text / Mixed styles", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
      style: "line",
    });
    const id = String(firstPedal(created.performanceMarks).id);
    expect(firstPedal(created.performanceMarks).style).toBe("line");

    const text = setPedalStyle({
      pedalId: id,
      style: "text",
      performanceMarks: created.performanceMarks,
    });
    expect(firstPedal(text.performanceMarks).style).toBe("text");

    const mixed = setPedalStyle({
      pedalId: id,
      style: "mixed",
      performanceMarks: text.performanceMarks,
    });
    expect(firstPedal(mixed.performanceMarks).style).toBe("mixed");
  });

  it("8. pedal change creation/removal", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 4),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const id = String(firstPedal(created.performanceMarks).id);
    const withChange = addPedalChange({
      pedalId: id,
      change: anchor(document, upper, 0, 2),
      performanceMarks: created.performanceMarks,
      document,
    });
    expect(withChange.changed).toBe(true);
    expect(firstPedal(withChange.performanceMarks).changeAnchors).toHaveLength(
      1
    );

    const removed = removePedalChange({
      pedalId: id,
      changeIndex: 0,
      performanceMarks: withChange.performanceMarks,
    });
    expect(removed.changed).toBe(true);
    expect(
      firstPedal(removed.performanceMarks).changeAnchors ?? []
    ).toHaveLength(0);
  });

  it("9. change-anchor ordering", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 4),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const id = String(firstPedal(created.performanceMarks).id);
    const later = addPedalChange({
      pedalId: id,
      change: anchor(document, upper, 0, 3),
      performanceMarks: created.performanceMarks,
      document,
    });
    const earlier = addPedalChange({
      pedalId: id,
      change: anchor(document, upper, 0, 1),
      performanceMarks: later.performanceMarks,
      document,
    });
    const changes = firstPedal(earlier.performanceMarks).changeAnchors!;
    expect(changes).toHaveLength(2);
    expect(rationalToBeatInMeasure(changes[0]!.position)).toBe(1);
    expect(rationalToBeatInMeasure(changes[1]!.position)).toBe(3);

    const duplicate = addPedalChange({
      pedalId: id,
      change: anchor(document, upper, 0, 1),
      performanceMarks: earlier.performanceMarks,
      document,
    });
    expect(duplicate.changed).toBe(false);
    expect(
      duplicate.diagnostics.some((d) => d.code === "PEDAL_CHANGE_DUPLICATE")
    ).toBe(true);

    const outside = addPedalChange({
      pedalId: id,
      change: anchor(document, upper, 0, 0),
      performanceMarks: earlier.performanceMarks,
      document,
    });
    expect(outside.changed).toBe(false);
    expect(
      outside.diagnostics.some((d) => d.code === "PEDAL_CHANGE_OUTSIDE_RANGE")
    ).toBe(true);
  });

  it("10. same-kind overlap rejection", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const first = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 3),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const overlap = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 4),
      performanceMarks: first.performanceMarks,
      document,
    });
    expect(overlap.changed).toBe(false);
    expect(
      overlap.diagnostics.some((d) => d.code === "PEDAL_OVERLAP_CONFLICT")
    ).toBe(true);

    // Different kinds may coexist on the same staff.
    const otherKind = createPedalSpan({
      kind: "unaCorda",
      start: anchor(document, upper, 0, 1),
      end: anchor(document, upper, 0, 4),
      performanceMarks: first.performanceMarks,
      document,
    });
    expect(otherKind.changed).toBe(true);
  });

  it("11. adjacent spans allowed", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const first = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const adjacent = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 2),
      end: anchor(document, upper, 0, 4),
      performanceMarks: first.performanceMarks,
      document,
    });
    expect(adjacent.changed).toBe(true);
    expect(Object.keys(adjacent.performanceMarks.pedals)).toHaveLength(2);
  });

  it("12. anchor without note onset", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const result = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0.5),
      end: anchor(document, upper, 0, 1.75),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstPedal(result.performanceMarks);
    expect(rationalToBeatInMeasure(mark.start.position)).toBeCloseTo(0.5, 5);
    expect(rationalToBeatInMeasure(mark.end.position)).toBeCloseTo(1.75, 5);
  });

  it("13. note deletion preserves pedal", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const before = firstPedal(created.performanceMarks);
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
    useMusicStore.getState().deleteSelectedMaterial();
    const after =
      useMusicStore.getState().orchestralDocument?.performanceMarks?.pedals ??
      {};
    expect(Object.keys(after)).toHaveLength(1);
    expect(String(Object.values(after)[0]!.id)).toBe(String(before.id));
    expect(Object.values(after)[0]!.start.position).toEqual(before.start.position);
    expect(Object.values(after)[0]!.end.position).toEqual(before.end.position);
  });

  it("14. unsupported instrument rejection", () => {
    const document = seedPianoDocument();
    const violin = document.instruments.find(
      (instrument) =>
        instrument.templateKey === "violin1" ||
        String(instrument.id) === "violin1"
    );
    expect(violin).toBeTruthy();
    const staff = document.staves.find(
      (slot) => String(slot.instrumentId) === String(violin!.id)
    )!;
    const result = createPedalSpan({
      kind: "sustain",
      start: anchor(document, String(staff.id), 0, 0, String(violin!.id)),
      end: anchor(document, String(staff.id), 0, 2, String(violin!.id)),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "PEDAL_UNSUPPORTED_INSTRUMENT")
    ).toBe(true);
  });

  it("15. upper/lower Piano staff identity remains explicit", () => {
    const document = seedPianoDocument();
    const { upper, lower } = pianoSlots(document);
    const onUpper = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(String(firstPedal(onUpper.performanceMarks).staffId)).toBe(upper);

    const onLower = createPedalSpan({
      kind: "sustain",
      start: anchor(document, lower, 0, 0),
      end: anchor(document, lower, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(String(firstPedal(onLower.performanceMarks).staffId)).toBe(lower);

    const mismatch = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, lower, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(mismatch.changed).toBe(false);
    expect(
      mismatch.diagnostics.some((d) => d.code === "PEDAL_STAFF_MISMATCH")
    ).toBe(true);
  });

  it("16. Full Score renders read-only", () => {
    setScoreLayoutMode("full");
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const blocked = resolvePedalCommands({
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
      pedalRangeStart: anchor(document, upper, 0, 0),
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
    useMusicStore.getState().createPedal("sustain");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.performanceMarks
          ?.pedals ?? {}
      )
    ).toHaveLength(0);

    const created = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(created.changed).toBe(true);
    const prepared = preparePedalsFromState(created.performanceMarks, {
      measureOrderById: new Map(
        document.timeline.measures.map((m) => [String(m.id), m.order])
      ),
    });
    expect(prepared.prepared).toHaveLength(1);
  });

  it("17. Undo/Redo exact ID restoration", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    useMusicStore.setState({
      orchestralDocument: document,
      pedalRangeStart: anchor(document, upper, 0, 0),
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
    useMusicStore.getState().createPedal("sustain");
    const afterCreate = firstPedal(
      useMusicStore.getState().orchestralDocument!.performanceMarks!
    );
    const snapshot = {
      start: {
        ...afterCreate.start,
        position: { ...afterCreate.start.position },
      },
      end: { ...afterCreate.end, position: { ...afterCreate.end.position } },
      kind: afterCreate.kind,
      id: String(afterCreate.id),
    };
    useMusicStore.getState().undoNotation();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.performanceMarks
          ?.pedals ?? {}
      )
    ).toHaveLength(0);
    useMusicStore.getState().redoNotation();
    const restored = firstPedal(
      useMusicStore.getState().orchestralDocument!.performanceMarks!
    );
    expect(String(restored.id)).toBe(snapshot.id);
    expect(restored.kind).toBe(snapshot.kind);
    expect(restored.start.position).toEqual(snapshot.start.position);
    expect(restored.end.position).toEqual(snapshot.end.position);
  });

  it("18. no playback or MIDI changes", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const created = createPedalSpan({
      kind: "sustain",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    const serialized = JSON.stringify(created.performanceMarks);
    expect(serialized).not.toMatch(
      /automation|cc64|sustainPedal|playbackSustain|midiCC|velocityRamp/i
    );
    const kinded = setPedalKind({
      pedalId: String(firstPedal(created.performanceMarks).id),
      kind: "sostenuto",
      performanceMarks: created.performanceMarks,
      document,
    });
    expect(kinded.changed).toBe(true);
    const updated = updatePedalRange({
      pedalId: String(firstPedal(kinded.performanceMarks).id),
      end: anchor(document, upper, 0, 3),
      performanceMarks: kinded.performanceMarks,
      document,
    });
    expect(updated.changed).toBe(true);
    expect(
      removePedalSpan({
        pedalId: updated.selectedPedalId,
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
    expect(plan.pedals).toHaveLength(1);
  });
});
