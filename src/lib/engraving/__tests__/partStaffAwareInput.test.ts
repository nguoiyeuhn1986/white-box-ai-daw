import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { asNoteId, asProjectId } from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import {
  CROSS_STAFF_SUPPORTED,
  findStaffForLegacyInstrument,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  createStaffAwarePartNote,
  insertStaffAwareChordNotes,
  resolvePartInputStaff,
} from "@/lib/notation/partStaffAwareInput";
import { useMusicStore } from "@/store/useMusicStore";

const projectId = asProjectId("part-staff-aware-2f2c");
const template = buildSymphonyStandardTemplate(projectId);
const document = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(document, "piano", index)!;
}

function harpStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(document, "harp", index)!;
}

const pianoLayout = resolveLegacyPartStaffLayout({ activeInstrument: "piano" });
const harpLayout = resolveLegacyPartStaffLayout({ activeInstrument: "harp" });

describe("Phase 2F.2C — staff-aware note and chord input", () => {
  it("routes upper/lower note input to explicit staff assignments", () => {
    const upper = createStaffAwarePartNote({
      pitch: "C5",
      duration: 1,
      time: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      inputStaffClef: "treble",
      layout: pianoLayout,
      document,
      noteRouting: emptyNoteRoutingState(),
    });
    const lower = createStaffAwarePartNote({
      pitch: "C3",
      duration: 1,
      time: 1,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      inputStaffClef: "bass",
      layout: pianoLayout,
      document,
      noteRouting: emptyNoteRoutingState(),
    });

    expect(upper.ok).toBe(true);
    expect(lower.ok).toBe(true);
    if (!upper.ok || !lower.ok) return;
    expect(upper.note.staffClef).toBe("treble");
    expect(upper.noteRouting.assignments[upper.note.id]).toEqual({
      noteId: asNoteId(upper.note.id),
      staffId: pianoStaff(0),
      origin: "explicit",
    });
    expect(lower.note.staffClef).toBe("bass");
    expect(lower.noteRouting.assignments[lower.note.id]?.staffId).toBe(
      pianoStaff(1)
    );
  });

  it("keeps a high note entered on the lower staff on the lower staff", () => {
    const created = createStaffAwarePartNote({
      pitch: "C6",
      duration: 1,
      time: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      inputStaffClef: "bass",
      layout: pianoLayout,
      document,
      noteRouting: emptyNoteRoutingState(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.resolved.source).toBe("explicit");
    expect(created.note.staffClef).toBe("bass");
    expect(created.noteRouting.assignments[created.note.id]?.staffId).toBe(
      pianoStaff(1)
    );
  });

  it("keeps a low note entered on the upper staff on the upper staff", () => {
    const created = createStaffAwarePartNote({
      pitch: "C2",
      duration: 1,
      time: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      targetStaffId: pianoStaff(0),
      layout: pianoLayout,
      document,
      noteRouting: emptyNoteRoutingState(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.note.staffClef).toBe("treble");
    expect(created.noteRouting.assignments[created.note.id]?.staffId).toBe(
      pianoStaff(0)
    );
  });

  it("falls back to pitch split when there is no input or caret context", () => {
    const high = resolvePartInputStaff({
      instrumentId: "piano",
      layout: pianoLayout,
      document,
      noteRouting: emptyNoteRoutingState(),
      pitch: "C5",
      velocity: 80,
    });
    const low = resolvePartInputStaff({
      instrumentId: "piano",
      layout: pianoLayout,
      document,
      noteRouting: emptyNoteRoutingState(),
      pitch: "C3",
      velocity: 80,
    });
    expect(high).toMatchObject({
      source: "pitchSplit",
      staffIndex: 0,
      staffClef: "treble",
      staffId: pianoStaff(0),
    });
    expect(low).toMatchObject({
      source: "pitchSplit",
      staffIndex: 1,
      staffClef: "bass",
      staffId: pianoStaff(1),
    });
  });

  it("honors caret/sticky staff before pitch split", () => {
    const resolved = resolvePartInputStaff({
      instrumentId: "piano",
      layout: pianoLayout,
      document,
      noteRouting: emptyNoteRoutingState(),
      pitch: "C6",
      velocity: 80,
      caretClef: "bass",
    });
    expect(resolved).toMatchObject({
      source: "caret",
      staffClef: "bass",
      staffId: pianoStaff(1),
    });
  });

  it("does not create an orphan note when paired routing cannot resolve", () => {
    const created = createStaffAwarePartNote({
      pitch: "C4",
      duration: 1,
      time: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      inputStaffClef: "treble",
      layout: pianoLayout,
      document: null,
      noteRouting: emptyNoteRoutingState(),
    });
    expect(created).toEqual({
      ok: false,
      code: "STAFF_AWARE_INPUT_ROUTING_FAILED",
      message: expect.stringContaining("piano"),
    });
  });

  it("defaults upper/lower chord members to the chord staff", () => {
    const upperChord = insertStaffAwareChordNotes({
      notes: [
        { pitch: "C4", duration: 1 },
        { pitch: "E4", duration: 1 },
        { pitch: "G4", duration: 1 },
      ],
      onsetTime: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      chordDefaultStaffId: pianoStaff(0),
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      layout: pianoLayout,
      document,
    });
    expect(upperChord.ok).toBe(true);
    if (!upperChord.ok) return;
    for (const note of upperChord.createdNotes) {
      expect(note.staffClef).toBe("treble");
      expect(upperChord.noteRouting.assignments[note.id]?.staffId).toBe(
        pianoStaff(0)
      );
    }

    const lowerChord = insertStaffAwareChordNotes({
      notes: [
        { pitch: "C3", duration: 1 },
        { pitch: "E3", duration: 1 },
      ],
      onsetTime: 0,
      instrumentId: "harp",
      track: "strings",
      velocity: 80,
      chordDefaultStaffId: harpStaff(1),
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      layout: harpLayout,
      document,
    });
    expect(lowerChord.ok).toBe(true);
    if (!lowerChord.ok) return;
    for (const note of lowerChord.createdNotes) {
      expect(note.staffClef).toBe("bass");
      expect(lowerChord.noteRouting.assignments[note.id]?.staffId).toBe(
        harpStaff(1)
      );
    }
  });

  it("allows a per-note split-staff chord at the same onset", () => {
    const result = insertStaffAwareChordNotes({
      notes: [
        { pitch: "C5", duration: 1, targetStaffId: pianoStaff(0) },
        { pitch: "C3", duration: 1, targetStaffId: pianoStaff(1) },
      ],
      onsetTime: 2,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      chordDefaultStaffId: pianoStaff(0),
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      layout: pianoLayout,
      document,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.createdNotes).toHaveLength(2);
    expect(result.createdNotes.every((note) => note.time === 2)).toBe(true);
    expect(result.createdNotes[0]?.staffClef).toBe("treble");
    expect(result.createdNotes[1]?.staffClef).toBe("bass");
    expect(result.noteRouting.assignments[result.createdNotes[0]!.id]?.staffId).toBe(
      pianoStaff(0)
    );
    expect(result.noteRouting.assignments[result.createdNotes[1]!.id]?.staffId).toBe(
      pianoStaff(1)
    );
  });

  it("preserves existing note assignments when constructing a chord", () => {
    const existing = createNote({
      id: "existing-lower",
      pitch: "G2",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    const priorRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [existing.id]: {
          noteId: asNoteId(existing.id),
          staffId: pianoStaff(1),
          origin: "explicit" as const,
        },
      },
    };
    const tracks = { ...emptyTracks(), strings: [existing] };

    const result = insertStaffAwareChordNotes({
      notes: [
        { pitch: "C5", duration: 1 },
        { pitch: "E5", duration: 1 },
      ],
      onsetTime: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      chordDefaultStaffId: pianoStaff(0),
      tracks,
      noteRouting: priorRouting,
      layout: pianoLayout,
      document,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tracks.strings.find((note) => note.id === existing.id)).toEqual(
      existing
    );
    expect(result.noteRouting.assignments[existing.id]).toEqual(
      priorRouting.assignments[existing.id]
    );
    expect(result.createdNoteIds).toHaveLength(2);
    expect(result.createdNoteIds).not.toContain(existing.id);
  });

  it("applies one store history transaction per chord insertion", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "piano",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      historyPast: [],
      historyFuture: [],
      orchestralDocument: doc,
    });

    const upper = findStaffForLegacyInstrument(
      store.getState().orchestralDocument!,
      "piano",
      0
    )!;
    store.getState().insertStaffAwareChord(
      [
        { pitch: "C4", duration: 1 },
        { pitch: "E4", duration: 1 },
        { pitch: "G4", duration: 1 },
      ],
      { onsetTime: 0, chordDefaultStaffId: upper }
    );

    expect(store.getState().historyPast).toHaveLength(1);
    expect(store.getState().tracks.strings).toHaveLength(3);
    store.getState().undoNotation();
    expect(store.getState().tracks.strings).toHaveLength(0);
    expect(Object.keys(store.getState().orchestralDocument?.noteRouting.assignments ?? {})).toEqual(
      []
    );

    store.setState(before);
  });

  it("does not create cross-staff beam metadata", () => {
    expect(CROSS_STAFF_SUPPORTED).toBe(false);
    const result = insertStaffAwareChordNotes({
      notes: [
        { pitch: "C5", duration: 1, targetStaffId: pianoStaff(0) },
        { pitch: "C3", duration: 1, targetStaffId: pianoStaff(1) },
      ],
      onsetTime: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      layout: pianoLayout,
      document,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const note of result.createdNotes) {
      expect(note).not.toHaveProperty("beam");
      expect(note).not.toHaveProperty("beamGroupId");
      expect(note).not.toHaveProperty("crossStaff");
    }
  });

  it("keeps single-staff note input unchanged", () => {
    const store = useMusicStore;
    const before = store.getState();
    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "violin1",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      historyPast: [],
      historyFuture: [],
    });
    store.getState().addNotationAt(0, "A4", false, "treble", 0);
    const note = store.getState().tracks.strings[0]!;
    expect(note).toMatchObject({
      instrument: "violin1",
      staffClef: "treble",
      pitch: "A4",
    });
    store.setState(before);
  });

  it("wires store note input so high-on-lower stays lower", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? {
          ...structuredClone(before.orchestralDocument),
          noteRouting: {
            ...before.orchestralDocument.noteRouting,
            assignments: {},
          },
        }
      : null;
    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "piano",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      historyPast: [],
      historyFuture: [],
      orchestralDocument: doc,
    });

    store.getState().addNotationAt(0, "C6", false, "bass", 0);
    const note = store.getState().tracks.strings[0]!;
    expect(note.staffClef).toBe("bass");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.origin
    ).toBe("explicit");
    const lower = findStaffForLegacyInstrument(
      store.getState().orchestralDocument!,
      "piano",
      1
    );
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);

    store.setState(before);
  });
});
