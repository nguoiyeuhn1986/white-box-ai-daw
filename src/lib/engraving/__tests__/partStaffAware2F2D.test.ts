import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { asNoteId, asProjectId } from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  resolveLegacyPartStaffLayout,
  resolveStaffClefForPartNote,
} from "@/lib/notation/legacyPartStaffLayout";
import {
  noteUpdatesForPartRepitch,
  partNoteUsesPitchSplitDisplay,
  resolveClefAfterPartRepitch,
} from "@/lib/notation/partStaffAwareRepitch";
import {
  enrichStaffHitWithNote,
  findPartNoteAtStaffHit,
  staffIndexForPartNote,
} from "@/lib/notation/partStaffHitTesting";
import {
  defaultScoreInputCaretForPart,
  partCaretFromStaffHit,
  partCaretWithClef,
  primaryPartCaretContext,
} from "@/lib/notation/partCaretContext";
import {
  LEGACY_PART_LOWER_STAVE_Y,
  LEGACY_PART_UPPER_STAVE_Y,
} from "@/lib/notation/legacyPartStaffLayout";
import {
  SCORE_PADDING_LEFT,
  STAFF_LINE0_OFFSET,
  staffHitFromPartLayout,
} from "@/lib/notationUtils";
import { useMusicStore } from "@/store/useMusicStore";

const projectId = asProjectId("part-staff-2f2d");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

const pianoLayout = resolveLegacyPartStaffLayout({ activeInstrument: "piano" });

describe("Phase 2F.2D — staff-aware pitch, hit testing, caret", () => {
  it("preserves upper/lower explicit assignment across re-pitch", () => {
    const lowerId = pianoStaff(1);
    const note = createNote({
      id: "lower-assigned",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    const routing = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: lowerId,
          origin: "explicit" as const,
        },
      },
    };
    const result = noteUpdatesForPartRepitch({
      note,
      nextPitch: "C6",
      noteRouting: routing,
    });
    expect(result.notePatch).toEqual({ pitch: "C6" });
    expect(result.noteRouting).toBe(routing);
    expect(result.notePatch).not.toHaveProperty("staffClef");

    const layout = pianoLayout;
    const ctx = {
      document: { staves: documentSlice.staves },
      routing,
    };
    expect(
      resolveClefAfterPartRepitch({ ...note, pitch: "C6" }, "C6", layout, ctx)
    ).toBe("bass");
  });

  it("keeps assigned notes stable when crossing the middle-C threshold", () => {
    const upperId = pianoStaff(0);
    const note = createNote({
      id: "upper-cross",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const routing = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upperId,
          origin: "explicit" as const,
        },
      },
    };
    const ctx = {
      document: { staves: documentSlice.staves },
      routing,
    };
    expect(
      resolveClefAfterPartRepitch(note, "B3", pianoLayout, ctx)
    ).toBe("treble");
    expect(partNoteUsesPitchSplitDisplay({ ...note, pitch: "B3" }, pianoLayout, ctx)).toBe(
      false
    );
  });

  it("keeps staff identity stable when display clef policy changes", () => {
    const lowerId = pianoStaff(1);
    const note = createNote({
      id: "clef-stable",
      pitch: "G3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    const routing = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: lowerId,
          origin: "explicit" as const,
        },
      },
    };
    const ctx = {
      document: { staves: documentSlice.staves },
      routing,
    };
    // Even if we only change pitch within bass range, assignment wins over any clef redraw.
    expect(resolveStaffClefForPartNote(note, pianoLayout, ctx)).toBe("bass");
    expect(
      resolveStaffClefForPartNote({ ...note, pitch: "A3" }, pianoLayout, ctx)
    ).toBe("bass");
    expect(staffIndexForPartNote(note, pianoLayout, ctx)).toBe(1);
  });

  it("allows pitch-split display only for unassigned notes", () => {
    const unassigned = createNote({
      id: "split-me",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    expect(
      partNoteUsesPitchSplitDisplay(unassigned, pianoLayout, {
        document: { staves: documentSlice.staves },
        routing: emptyNoteRoutingState(),
      })
    ).toBe(true);
    expect(
      resolveStaffClefForPartNote(unassigned, pianoLayout)
    ).toBe("bass");
    expect(
      resolveStaffClefForPartNote({ ...unassigned, pitch: "C5" }, pianoLayout)
    ).toBe("treble");
  });

  it("separates upper/lower hit tests by Y even when X overlaps", () => {
    const upperHit = staffHitFromPartLayout(
      SCORE_PADDING_LEFT + 80,
      LEGACY_PART_UPPER_STAVE_Y + STAFF_LINE0_OFFSET + 20,
      4,
      4,
      pianoLayout,
      SCORE_PADDING_LEFT,
      undefined,
      { instrumentId: "piano", document: documentSlice }
    );
    const lowerHit = staffHitFromPartLayout(
      SCORE_PADDING_LEFT + 80,
      LEGACY_PART_LOWER_STAVE_Y + STAFF_LINE0_OFFSET + 20,
      4,
      4,
      pianoLayout,
      SCORE_PADDING_LEFT,
      undefined,
      { instrumentId: "piano", document: documentSlice }
    );
    expect(upperHit?.staffIndex).toBe(0);
    expect(upperHit?.staffClef).toBe("treble");
    expect(upperHit?.staffId).toBe(pianoStaff(0));
    expect(upperHit?.bounds.height).toBeGreaterThan(0);
    expect(lowerHit?.staffIndex).toBe(1);
    expect(lowerHit?.staffClef).toBe("bass");
    expect(lowerHit?.staffId).toBe(pianoStaff(1));

    const upperNote = createNote({
      id: "u",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const lowerNote = createNote({
      id: "l",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    const notes = [upperNote, lowerNote];
    const routing = {
      ...emptyNoteRoutingState(),
      assignments: {
        [upperNote.id]: {
          noteId: asNoteId(upperNote.id),
          staffId: pianoStaff(0),
          origin: "explicit" as const,
        },
        [lowerNote.id]: {
          noteId: asNoteId(lowerNote.id),
          staffId: pianoStaff(1),
          origin: "explicit" as const,
        },
      },
    };
    const ctx = {
      document: { staves: documentSlice.staves },
      routing,
    };

    expect(
      findPartNoteAtStaffHit(notes, lowerHit!, 4, pianoLayout, ctx)?.id
    ).toBe("l");
    expect(
      findPartNoteAtStaffHit(notes, upperHit!, 4, pianoLayout, ctx)?.id
    ).toBe("u");
    // Lower click must not select the upper note.
    expect(
      findPartNoteAtStaffHit(
        notes,
        { ...lowerHit!, pitch: "C5" },
        4,
        pianoLayout,
        ctx
      )?.id
    ).not.toBe("u");
  });

  it("supports multi-staff selection without forcing a single staff", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const upper = createNote({
      id: "sel-u",
      pitch: "E5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const lower = createNote({
      id: "sel-l",
      pitch: "E3",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [upper, lower] },
      activeInstrument: "piano",
      activeTrack: "strings",
      selectedNoteIds: [upper.id, lower.id],
      orchestralDocument: doc,
    });
    expect(store.getState().selectedNoteIds).toEqual([upper.id, lower.id]);
    store.setState(before);
  });

  it("clears stale hitboxes / selection on part switch and resets caret to primary", () => {
    const store = useMusicStore;
    const before = store.getState();
    store.setState({
      tracks: emptyTracks(),
      activeInstrument: "piano",
      activeTrack: "strings",
      selectedNoteIds: ["stale"],
      inputCaret: {
        measure: 2,
        beatInMeasure: 1,
        clef: "bass",
        pitch: "C3",
        voice: 1,
        staffIndex: 1,
        instrumentId: "piano",
      },
    });
    store.getState().setActiveInstrument("violin1");
    expect(store.getState().selectedNoteIds).toEqual([]);
    expect(store.getState().activeInstrument).toBe("violin1");
    expect(store.getState().inputCaret.clef).toBe("treble");
    expect(store.getState().inputCaret.staffIndex).toBe(0);
    expect(store.getState().inputCaret.instrumentId).toBe("violin1");
    expect(store.getState().inputCaret.measure).toBe(0);
    store.setState(before);
  });

  it("places caret on the physical staff for empty-space hits", () => {
    const hit = staffHitFromPartLayout(
      SCORE_PADDING_LEFT + 40,
      LEGACY_PART_LOWER_STAVE_Y + STAFF_LINE0_OFFSET + 10,
      4,
      4,
      pianoLayout,
      SCORE_PADDING_LEFT,
      undefined,
      { instrumentId: "piano", document: documentSlice }
    );
    expect(hit).toBeTruthy();
    const caret = partCaretFromStaffHit({
      instrumentId: "piano",
      staffId: hit!.staffId!,
      staffIndex: hit!.staffIndex,
      clef: hit!.clef,
      measureIndex: hit!.measure,
      beatInMeasure: hit!.beatInMeasure,
    });
    expect(caret.staffIndex).toBe(1);
    expect(caret.clef).toBe("bass");
    expect(partCaretWithClef(caret, "treble").staffId).toBe(caret.staffId);
    expect(partCaretWithClef(caret, "treble").clef).toBe("treble");
  });

  it("resets part caret context to the primary staff", () => {
    const primary = primaryPartCaretContext("piano", pianoLayout, {
      ...documentSlice,
      timeline: { measures: [] },
    } as never);
    expect(primary?.staffIndex).toBe(0);
    expect(primary?.clef).toBe("treble");

    const defaults = defaultScoreInputCaretForPart("piano", pianoLayout, {
      ...documentSlice,
      timeline: { measures: [] },
    } as never);
    expect(defaults.staffIndex).toBe(0);
    expect(defaults.clef).toBe("treble");
  });

  it("enriches hits with noteId and store repitch leaves routing untouched", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const lower = findStaffForLegacyInstrument(doc!, "piano", 1)!;
    const note = createNote({
      id: "repitch-store",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeInstrument: "piano",
      activeTrack: "strings",
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              staffId: lower,
              origin: "explicit",
            },
          },
        },
      },
    });

    const hit = staffHitFromPartLayout(
      SCORE_PADDING_LEFT + 40,
      LEGACY_PART_LOWER_STAVE_Y + STAFF_LINE0_OFFSET + 20,
      4,
      4,
      pianoLayout,
      SCORE_PADDING_LEFT,
      undefined,
      { instrumentId: "piano", document: doc }
    )!;
    const found = findPartNoteAtStaffHit(
      store.getState().tracks.strings,
      hit,
      4,
      pianoLayout,
      {
        document: store.getState().orchestralDocument!,
        routing: store.getState().orchestralDocument!.noteRouting,
      }
    );
    expect(enrichStaffHitWithNote(hit, found).noteId).toBe(note.id);

    store.getState().repitchNote("strings", note.id, "C6");
    expect(store.getState().tracks.strings[0]?.pitch).toBe("C6");
    expect(store.getState().tracks.strings[0]?.staffClef).toBe("bass");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);

    store.setState(before);
  });
});
