import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { asNoteId, asProjectId } from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  MOVE_TO_LOWER_STAFF_TOOLTIP,
  MOVE_TO_UPPER_STAFF_TOOLTIP,
  PAIRED_STAFF_MOVE_AVAILABLE_HINT,
  resolvePartStaffMoveCommands,
} from "@/lib/notation/partStaffMoveCommandPolicy";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { setScoreEditorFocused } from "@/lib/scoreEditorFocus";
import { useMusicStore } from "@/store/useMusicStore";

const projectId = asProjectId("part-staff-move-2f2b");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function keyEvent(init: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}): KeyboardEvent {
  return init as unknown as KeyboardEvent;
}

describe("Phase 2F.2B — move selected notes between paired staves", () => {
  beforeEach(() => {
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setScoreEditorFocused(true);
  });

  afterEach(() => {
    setScoreEditorFocused(false);
    resetScoreEditorViewForTests();
  });

  it("enables commands for Piano/Harp selection in Current Part", () => {
    const piano = resolvePartStaffMoveCommands({
      layoutMode: "part",
      activeInstrument: "piano",
      selectedNoteIds: ["n1"],
      scoreEditorFocused: true,
      orchestralDocument: {
        ...documentSlice,
        noteRouting: emptyNoteRoutingState(),
      } as never,
    });
    expect(piano.upper.enabled).toBe(true);
    expect(piano.lower.enabled).toBe(true);
    expect(piano.shortcutsEnabled).toBe(true);
    expect(piano.upper.tooltip).toBe(MOVE_TO_UPPER_STAFF_TOOLTIP);
    expect(piano.lower.tooltip).toBe(MOVE_TO_LOWER_STAFF_TOOLTIP);

    const harp = resolvePartStaffMoveCommands({
      layoutMode: "part",
      activeInstrument: "harp",
      selectedNoteIds: ["n1", "n2"],
      scoreEditorFocused: true,
      orchestralDocument: {
        ...documentSlice,
        noteRouting: emptyNoteRoutingState(),
      } as never,
    });
    expect(harp.anyEnabled).toBe(true);
  });

  it("disables commands for Violin/Viola/Cello", () => {
    for (const activeInstrument of ["violin1", "viola", "cello"]) {
      const availability = resolvePartStaffMoveCommands({
        layoutMode: "part",
        activeInstrument,
        selectedNoteIds: ["n1"],
        scoreEditorFocused: true,
        orchestralDocument: {
          ...documentSlice,
          noteRouting: emptyNoteRoutingState(),
        } as never,
      });
      expect(availability.anyEnabled).toBe(false);
      expect(availability.upper.disabledReason).toBe(
        PAIRED_STAFF_MOVE_AVAILABLE_HINT
      );
    }
  });

  it("disables commands in Full Score", () => {
    const availability = resolvePartStaffMoveCommands({
      layoutMode: "full",
      activeInstrument: "piano",
      selectedNoteIds: ["n1"],
      scoreEditorFocused: true,
      orchestralDocument: {
        ...documentSlice,
        noteRouting: emptyNoteRoutingState(),
      } as never,
    });
    expect(availability.anyEnabled).toBe(false);
    expect(availability.shortcutsEnabled).toBe(false);
    expect(availability.upper.disabledReason).toMatch(/Full Score/i);
  });

  it("scopes Alt+Up/Down shortcuts to focused paired-staff Current Part", () => {
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowUp", altKey: true }), "select")
    ).toEqual({ action: "moveSelectionToUpperStaff" });
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowDown", altKey: true }), "select")
    ).toEqual({ action: "moveSelectionToLowerStaff" });
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowUp" }), "select")
    ).toBeNull();

    const unfocused = resolvePartStaffMoveCommands({
      layoutMode: "part",
      activeInstrument: "piano",
      selectedNoteIds: ["n1"],
      scoreEditorFocused: false,
      orchestralDocument: {
        ...documentSlice,
        noteRouting: emptyNoteRoutingState(),
      } as never,
    });
    expect(unfocused.anyEnabled).toBe(true);
    expect(unfocused.shortcutsEnabled).toBe(false);
  });

  it("moves multiple selected notes together in one transaction", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    expect(doc).toBeTruthy();

    const upper = findStaffForLegacyInstrument(doc!, "piano", 0)!;
    const lower = findStaffForLegacyInstrument(doc!, "piano", 1)!;
    const a = createNote({
      id: "a",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const b = createNote({
      id: "b",
      pitch: "E5",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const unrelated = createNote({
      id: "other",
      pitch: "G3",
      duration: 1,
      velocity: 80,
      time: 2,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });

    setScoreLayoutMode("part");
    store.setState({
      tracks: { ...emptyTracks(), strings: [a, b, unrelated] },
      activeTrack: "strings",
      activeInstrument: "piano",
      selectedNoteIds: [a.id, b.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [a.id]: {
              noteId: asNoteId(a.id),
              staffId: upper,
              origin: "explicit",
            },
            [b.id]: {
              noteId: asNoteId(b.id),
              staffId: upper,
              origin: "explicit",
            },
            [unrelated.id]: {
              noteId: asNoteId(unrelated.id),
              staffId: lower,
              origin: "explicit",
            },
          },
        },
      },
    });

    store.getState().moveSelectedNotesToPartStaff("lower");

    expect(store.getState().historyPast).toHaveLength(1);
    expect(store.getState().selectedNoteIds).toEqual([a.id, b.id]);
    expect(store.getState().tracks.strings.find((n) => n.id === a.id)?.staffClef).toBe(
      "bass"
    );
    expect(store.getState().tracks.strings.find((n) => n.id === b.id)?.staffClef).toBe(
      "bass"
    );
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[a.id]?.staffId
    ).toBe(lower);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[b.id]?.staffId
    ).toBe(lower);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[unrelated.id]
    ).toEqual({
      noteId: asNoteId(unrelated.id),
      staffId: lower,
      origin: "explicit",
    });
    expect(store.getState().inputCaret.clef).toBe("bass");

    store.setState(before);
  });

  it("is a no-op when selected notes are already on the target staff", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const upper = findStaffForLegacyInstrument(doc!, "piano", 0)!;
    const note = createNote({
      id: "noop",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });

    setScoreLayoutMode("part");
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeTrack: "strings",
      activeInstrument: "piano",
      selectedNoteIds: [note.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              staffId: upper,
              origin: "explicit",
            },
          },
        },
      },
    });

    store.getState().moveSelectedNotesToPartStaff("upper");
    expect(store.getState().historyPast).toHaveLength(0);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(upper);

    store.setState(before);
  });

  it("does not edit without a selection", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const note = createNote({
      id: "alone",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });

    setScoreLayoutMode("part");
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeTrack: "strings",
      activeInstrument: "piano",
      selectedNoteIds: [],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: doc,
    });

    const availability = resolvePartStaffMoveCommands({
      layoutMode: "part",
      activeInstrument: "piano",
      selectedNoteIds: [],
      scoreEditorFocused: true,
      orchestralDocument: doc,
    });
    expect(availability.anyEnabled).toBe(false);

    store.getState().moveSelectedNotesToPartStaff("lower");
    expect(store.getState().historyPast).toHaveLength(0);
    expect(store.getState().tracks.strings[0]?.staffClef).toBe("treble");

    store.setState(before);
  });

  it("leaves unrelated note routing unchanged when moving a subset", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const upper = findStaffForLegacyInstrument(doc!, "piano", 0)!;
    const lower = findStaffForLegacyInstrument(doc!, "piano", 1)!;
    const moveMe = createNote({
      id: "move-me",
      pitch: "D5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const keepMe = createNote({
      id: "keep-me",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });

    setScoreLayoutMode("part");
    store.setState({
      tracks: { ...emptyTracks(), strings: [moveMe, keepMe] },
      activeTrack: "strings",
      activeInstrument: "piano",
      selectedNoteIds: [moveMe.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [moveMe.id]: {
              noteId: asNoteId(moveMe.id),
              staffId: upper,
              origin: "explicit",
            },
            [keepMe.id]: {
              noteId: asNoteId(keepMe.id),
              staffId: lower,
              origin: "explicit",
            },
          },
        },
      },
    });

    const keepBefore =
      store.getState().orchestralDocument!.noteRouting.assignments[keepMe.id];
    store.getState().moveSelectedNotesToPartStaff("lower");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[keepMe.id]
    ).toEqual(keepBefore);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[moveMe.id]?.staffId
    ).toBe(lower);

    store.setState(before);
  });
});
