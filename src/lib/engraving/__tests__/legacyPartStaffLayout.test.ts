import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { getOrchestralFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import {
  resolveLegacyPartStaffLayout,
  resolveStaffClefForPartNote,
} from "@/lib/notation/legacyPartStaffLayout";
import { layoutScoreVoicesForPart } from "@/lib/notationUtils";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { createNote, emptyTracks } from "@/types/music";
import { asNoteId } from "@/types/orchestralScore";
import { useMusicStore } from "@/store/useMusicStore";

describe("resolveLegacyPartStaffLayout", () => {
  it("uses a single treble staff for violins", () => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "violin1" });
    expect(layout.staves).toHaveLength(1);
    expect(layout.staves[0]?.clef).toBe("treble");
    expect(layout.showBrace).toBe(false);
  });

  it("uses an alto staff for viola", () => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "viola" });
    expect(layout.staves).toHaveLength(1);
    expect(layout.staves[0]?.clef).toBe("alto");
  });

  it.each(["cello", "contrabass"])("uses a bass staff for %s", (activeInstrument) => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument });
    expect(layout.staves).toHaveLength(1);
    expect(layout.staves[0]?.clef).toBe("bass");
  });

  it.each(["piano", "harp"])("uses a braced grand staff for %s", (activeInstrument) => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument });
    expect(layout.staves).toHaveLength(2);
    expect(layout.staves.map((staff) => staff.clef)).toEqual(["treble", "bass"]);
    expect(layout.showBrace).toBe(true);
  });

  it("uses a single percussion-clef staff for timpani", () => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "timpani" });
    expect(layout.staves).toHaveLength(1);
    expect(layout.staves[0]?.clef).toBe("percussion");
    expect(layout.showBrace).toBe(false);
  });

  it("preserves a tenor template clef", () => {
    const { orchestralDocument } = getOrchestralFixture("string-orchestra");
    const document = structuredClone(orchestralDocument);
    const cello = document.instruments.find((instrument) => instrument.legacyTrackId === "cello");
    expect(cello).toBeDefined();
    if (!cello) return;
    cello.staffTemplates = [{ staffIndex: 0, defaultClef: "tenor", role: "main" }];

    expect(
      resolveLegacyPartStaffLayout({ activeInstrument: "cello", orchestralDocument: document })
        .staves[0]?.clef
    ).toBe("tenor");
  });

  it("routes unassigned low piano notes to the lower staff", () => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "piano" });
    const notes = [
      createNote({
        pitch: "C3", duration: 1, velocity: 80, time: 0, instrument: "piano", track: "strings",
      }),
      createNote({
        pitch: "C5", duration: 1, velocity: 80, time: 0, instrument: "piano", track: "strings",
      }),
    ];
    const score = layoutScoreVoicesForPart(notes, 4, layout, 1);
    expect(score.byStaff[0]?.[0]?.map((note) => note.pitch)).toEqual(["C5"]);
    expect(score.byStaff[1]?.[0]?.map((note) => note.pitch)).toEqual(["C3"]);
  });

  it("does not re-split a note that already has staffClef when pitch changes", () => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "piano" });
    const note = createNote({
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    expect(resolveStaffClefForPartNote(note, layout)).toBe("bass");
    expect(
      resolveStaffClefForPartNote({ ...note, pitch: "C6" }, layout)
    ).toBe("bass");
  });

  it("honors explicit NoteStaffAssignment over pitch-split", () => {
    const { orchestralDocument } = getOrchestralFixture("grand-staff");
    const document = structuredClone(orchestralDocument);
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "piano",
      orchestralDocument: document,
    });
    const lowerStaffId = findStaffForLegacyInstrument(document, "piano", 1);
    expect(lowerStaffId).toBeTruthy();
    const note = createNote({
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    document.noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: lowerStaffId!,
      origin: "explicit",
    };
    const score = layoutScoreVoicesForPart([note], 4, layout, 1, {
      document,
      routing: document.noteRouting,
    });
    expect(score.byStaff[0]?.[0]).toEqual([]);
    expect(score.byStaff[1]?.[0]?.map((n) => n.pitch)).toEqual(["C5"]);
  });

  it("pins single-staff parts to their template clef", () => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "violin1" });
    const score = layoutScoreVoicesForPart(
      [createNote({
        pitch: "C2", duration: 1, velocity: 80, time: 0, instrument: "violin1", track: "strings",
      })],
      4,
      layout,
      1
    );
    expect(score.byStaff[0]?.[0]?.[0]?.staffClef).toBe("treble");
  });

  it("honors the string-orchestra document template for violin I", () => {
    const { orchestralDocument } = getOrchestralFixture("string-orchestra");
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "violin1",
      orchestralDocument,
    });
    expect(layout.staves).toHaveLength(1);
    expect(layout.staves[0]?.clef).toBe("treble");
    expect(layout.showBrace).toBe(false);
  });

  it("wires Current Part staves through the resolver and gates braces", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/NotationScore.tsx"),
      "utf8"
    );
    expect(source).toContain("resolveLegacyPartStaffLayout");
    expect(source).toContain("partStaffLayout.showBrace");
    expect(source).toContain("preparePartMeasureVoices");
    expect(source).toContain("formatAndDrawPreparedMeasureVoices");
    expect(source).toContain("key={activeInstrument}");
    expect(source).toContain("staffHitFromPartLayout");
    expect(source).toContain("partRoutingContext");
    expect(source).not.toContain("const bass = new Stave");
  });

  it("keeps an entered viola note's instrument and clef through undo and redo", () => {
    const store = useMusicStore;
    const before = store.getState();
    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "viola",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      historyPast: [],
      historyFuture: [],
    });

    store.getState().addNotationAt(0, "C4");
    let note = store.getState().tracks.strings[0];
    expect(note).toMatchObject({ instrument: "viola", staffClef: "alto" });

    store.getState().undoNotation();
    expect(store.getState().tracks.strings).toHaveLength(0);
    store.getState().redoNotation();
    note = store.getState().tracks.strings[0];
    expect(note).toMatchObject({ instrument: "viola", staffClef: "alto" });

    store.setState(before);
  });

  it("restores piano NoteStaffAssignment with instrument and staffClef on undo/redo", () => {
    const store = useMusicStore;
    const before = store.getState();
    const document = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    expect(document).toBeTruthy();
    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "piano",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      historyPast: [],
      historyFuture: [],
      orchestralDocument: document
        ? {
            ...document,
            noteRouting: {
              ...document.noteRouting,
              assignments: {},
            },
          }
        : null,
    });

    store.getState().addNotationAt(0, "C3");
    const note = store.getState().tracks.strings[0]!;
    expect(note).toMatchObject({ instrument: "piano", staffClef: "bass" });
    const assignmentAfterAdd =
      store.getState().orchestralDocument?.noteRouting.assignments[note.id];
    expect(assignmentAfterAdd?.origin).toBe("explicit");
    const staffId = assignmentAfterAdd?.staffId;
    expect(staffId).toBeTruthy();

    store.getState().undoNotation();
    expect(store.getState().tracks.strings).toHaveLength(0);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]
    ).toBeUndefined();

    store.getState().redoNotation();
    const restored = store.getState().tracks.strings[0]!;
    expect(restored).toMatchObject({
      instrument: "piano",
      staffClef: "bass",
      pitch: "C3",
    });
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[restored.id]
    ).toMatchObject({ origin: "explicit", staffId });

    store.setState(before);
  });
});
