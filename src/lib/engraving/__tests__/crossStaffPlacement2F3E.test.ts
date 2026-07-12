/**
 * Phase 2F.3E — Explicit cross-staff display placement gate.
 */
import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { asNoteId, asProjectId } from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  emptyCrossStaffPlacementState,
  type CrossStaffPlacementState,
} from "@/types/crossStaffPlacement";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import {
  CROSS_STAFF_SUPPORTED,
  findStaffForLegacyInstrument,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { noteUpdatesForPartRepitch } from "@/lib/notation/partStaffAwareRepitch";
import { resolveDisplayStaffForNote } from "@/lib/notation/crossStaffPlacement";
import {
  placeNotesOnDisplayStaff,
  returnNotesToHomeStaff,
} from "@/lib/notation/crossStaffPlacementCommands";
import {
  buildStableVoiceId,
  emptyVoiceRoutingState,
  preparePartMeasureVoices,
  resolvePartVoiceCatalog,
  type VoiceRoutingState,
} from "@/lib/notation/voices";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";

const projectId = asProjectId("cross-staff-2f3e");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

const UPPER = pianoStaff(0);
const LOWER = pianoStaff(1);

const pianoLayout = resolveLegacyPartStaffLayout({
  activeInstrument: "piano",
  orchestralDocument: {
    ...documentSlice,
    timeline: { measures: [] },
  } as never,
});

function pianoCatalog() {
  return resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: {
      ...documentSlice,
      timeline: { measures: [] },
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function freezeDeep<T extends object>(value: T): T {
  Object.freeze(value);
  for (const child of Object.values(value)) {
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      freezeDeep(child as object);
    }
  }
  return value;
}

function keyEvent(init: {
  key: string;
  code?: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): KeyboardEvent {
  return init as unknown as KeyboardEvent;
}

describe("Phase 2F.3E — explicit cross-staff note placement", () => {
  function setupNote(voiceOrdinal: 1 | 2 = 1) {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "n1",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      staffClef: "treble",
    });
    const noteRouting = emptyNoteRoutingState();
    noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: UPPER,
      origin: "explicit",
    };
    const voiceId = buildStableVoiceId(
      catalog.voices[0]!.instrumentId,
      UPPER,
      voiceOrdinal
    );
    const voiceRouting: VoiceRoutingState = {
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          voiceId,
          origin: "explicit",
        },
      },
    };
    const tracks = { ...emptyTracks(), strings: [note] };
    return { catalog, note, noteRouting, voiceRouting, tracks, voiceId };
  }

  it("places notes on upper/lower display staff", () => {
    const { catalog, note, noteRouting, voiceRouting, tracks, voiceId } =
      setupNote(1);
    const lower = placeNotesOnDisplayStaff({
      noteIds: [note.id],
      displayStaffId: LOWER,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    expect(lower.changed).toBe(true);
    expect(lower.crossStaffPlacements.placements[note.id]).toMatchObject({
      voiceId,
      homeStaffId: UPPER,
      displayStaffId: LOWER,
      origin: "explicit",
    });

    const upper = placeNotesOnDisplayStaff({
      noteIds: [note.id],
      displayStaffId: UPPER,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: lower.crossStaffPlacements,
      document: documentSlice,
    });
    expect(upper.changed).toBe(true);
  });

  it("keeps voiceId and homeStaffId unchanged while display staff changes", () => {
    const { catalog, note, noteRouting, voiceRouting, tracks, voiceId } =
      setupNote(2);
    const voiceBefore = structuredClone(voiceRouting);
    const routingBefore = structuredClone(noteRouting);
    const tracksBefore = structuredClone(tracks);

    const result = placeNotesOnDisplayStaff({
      noteIds: [note.id],
      displayStaffId: LOWER,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });

    expect(result.crossStaffPlacements.placements[note.id]?.voiceId).toBe(voiceId);
    expect(result.crossStaffPlacements.placements[note.id]?.homeStaffId).toBe(
      UPPER
    );
    expect(result.crossStaffPlacements.placements[note.id]?.displayStaffId).toBe(
      LOWER
    );
    expect(voiceRouting).toEqual(voiceBefore);
    expect(noteRouting).toEqual(routingBefore);
    expect(tracks).toEqual(tracksBefore);
  });

  it("preserves placement through re-pitch", () => {
    const { catalog, note, noteRouting, voiceRouting, tracks } = setupNote(1);
    const placed = placeNotesOnDisplayStaff({
      noteIds: [note.id],
      displayStaffId: LOWER,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    const placement = placed.crossStaffPlacements.placements[note.id]!;
    const { notePatch, noteRouting: afterRouting } = noteUpdatesForPartRepitch({
      note,
      nextPitch: "D5",
      noteRouting,
    });
    expect(notePatch).toEqual({ pitch: "D5" });
    expect(afterRouting.assignments[note.id]).toEqual(
      noteRouting.assignments[note.id]
    );
    expect(placed.crossStaffPlacements.placements[note.id]).toEqual(placement);
  });

  it("preserves placement through clef score events (store)", () => {
    const store = useMusicStore;
    const before = store.getState();
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    const doc = structuredClone(before.orchestralDocument);
    const upper = findStaffForLegacyInstrument(doc!, "piano", 0)!;
    const lower = findStaffForLegacyInstrument(doc!, "piano", 1)!;
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: doc,
    })!;
    const note = createNote({
      id: "clef-stable",
      pitch: "E5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      staffClef: "treble",
    });
    const noteRouting = emptyNoteRoutingState();
    noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: upper,
      origin: "explicit",
    };
    const voiceId = buildStableVoiceId(
      catalog.voices[0]!.instrumentId,
      upper,
      1
    );
    const placements: CrossStaffPlacementState = {
      placements: {
        [note.id]: {
          noteId: asNoteId(note.id),
          voiceId,
          homeStaffId: upper,
          displayStaffId: lower,
          origin: "explicit",
        },
      },
    };
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeInstrument: "piano",
      activeTrack: "strings",
      selectedNoteIds: [note.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting,
        voiceRouting: {
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              voiceId,
              origin: "explicit",
            },
          },
        },
        crossStaffPlacements: placements,
      },
    });

    store.getState().addScoreEventAtMeasure(1, { kind: "clef", clef: "bass" });
    expect(
      store.getState().orchestralDocument?.crossStaffPlacements?.placements[
        note.id
      ]
    ).toEqual(placements.placements[note.id]);
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[note.id]
        ?.voiceId
    ).toBe(voiceId);

    store.setState(before);
    resetScoreEditorViewForTests();
  });

  it("returns notes to voice home staff", () => {
    const { catalog, note, noteRouting, voiceRouting, tracks } = setupNote(1);
    const placed = placeNotesOnDisplayStaff({
      noteIds: [note.id],
      displayStaffId: LOWER,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    const returned = returnNotesToHomeStaff({
      noteIds: [note.id],
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: placed.crossStaffPlacements,
      document: documentSlice,
    });
    expect(returned.changed).toBe(true);
    expect(returned.crossStaffPlacements.placements[note.id]).toBeUndefined();
    const display = resolveDisplayStaffForNote({
      note,
      document: documentSlice,
      noteRouting,
      crossStaffPlacements: returned.crossStaffPlacements,
    });
    expect(display.staffId).toBe(UPPER);
  });

  it("rejects single-staff instruments safely", () => {
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "violin1",
      orchestralDocument: {
        ...documentSlice,
        timeline: { measures: [] },
        noteRouting: emptyNoteRoutingState(),
      } as never,
    })!;
    const staff = findStaffForLegacyInstrument(documentSlice, "violin1", 0)!;
    const note = createNote({
      id: "v",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const noteRouting = emptyNoteRoutingState();
    noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: staff,
      origin: "explicit",
    };
    const result = placeNotesOnDisplayStaff({
      noteIds: [note.id],
      displayStaffId: staff,
      instrumentId: "violin1",
      tracks: { ...emptyTracks(), strings: [note] },
      noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    expect(result.changed).toBe(false);
    expect(result.diagnostics.some((d) => d.code === "CROSS_STAFF_UNSUPPORTED_INSTRUMENT")).toBe(
      true
    );
  });

  it("applies a multi-note command deterministically", () => {
    const catalog = pianoCatalog();
    const a = createNote({
      id: "a",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const b = createNote({
      id: "b",
      pitch: "E5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const noteRouting = emptyNoteRoutingState();
    for (const note of [a, b]) {
      noteRouting.assignments[note.id] = {
        noteId: asNoteId(note.id),
        staffId: UPPER,
        origin: "explicit",
      };
    }
    const voiceRouting: VoiceRoutingState = { assignments: {} };
    const tracks = { ...emptyTracks(), strings: [a, b] };
    const first = placeNotesOnDisplayStaff({
      noteIds: [b.id, a.id],
      displayStaffId: LOWER,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    const second = placeNotesOnDisplayStaff({
      noteIds: [a.id, b.id],
      displayStaffId: LOWER,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    expect(first.changedNoteIds.map(String)).toEqual(["a", "b"]);
    expect(first).toEqual(second);
  });

  it("does not create automatic beam metadata", () => {
    expect(CROSS_STAFF_SUPPORTED).toBe(false);
    const { catalog, note, noteRouting, voiceRouting, tracks } = setupNote(1);
    const result = placeNotesOnDisplayStaff({
      noteIds: [note.id],
      displayStaffId: LOWER,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    expect(JSON.stringify(result)).not.toMatch(/beam|Beam/i);
    expect(tracks.strings[0]).not.toHaveProperty("crossStaffBeam");
  });

  it("does not mutate frozen inputs", () => {
    const { catalog, note, noteRouting, voiceRouting, tracks } = setupNote(1);
    const frozenTracks = freezeDeep(structuredClone(tracks));
    const frozenRouting = freezeDeep(structuredClone(noteRouting));
    const frozenVoice = freezeDeep(structuredClone(voiceRouting));
    const frozenPlacements = freezeDeep(emptyCrossStaffPlacementState());
    const result = placeNotesOnDisplayStaff({
      noteIds: freezeDeep([note.id]),
      displayStaffId: LOWER,
      instrumentId: "piano",
      tracks: frozenTracks,
      noteRouting: frozenRouting,
      voiceRouting: frozenVoice,
      voiceDefinitions: freezeDeep(catalog.voices.slice()),
      crossStaffPlacements: frozenPlacements,
      document: freezeDeep(structuredClone(documentSlice)),
    });
    expect(result.changed).toBe(true);
    expect(frozenPlacements.placements[note.id]).toBeUndefined();
  });

  it("engraves on display staff while preserving home voice identity", () => {
    const { catalog, note, noteRouting, voiceRouting, tracks, voiceId } =
      setupNote(1);
    const placed = placeNotesOnDisplayStaff({
      noteIds: [note.id],
      displayStaffId: LOWER,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    const plan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: placed.crossStaffPlacements,
      document: documentSlice,
    });
    expect(plan.voices).toHaveLength(1);
    expect(String(plan.voices[0]!.displayStaffId)).toBe(String(LOWER));
    expect(String(plan.voices[0]!.homeStaffId)).toBe(String(UPPER));
    expect(String(plan.voices[0]!.voiceId)).toBe(String(voiceId));
    expect(plan.voices[0]!.staffIndex).toBe(1);
  });

  it("matches Shift+Alt shortcuts for placement", () => {
    expect(
      matchScoreShortcut(
        keyEvent({ key: "ArrowUp", shiftKey: true, altKey: true }),
        "select"
      )?.action
    ).toBe("placeSelectionOnUpperStaff");
    expect(
      matchScoreShortcut(
        keyEvent({ key: "ArrowDown", shiftKey: true, altKey: true }),
        "select"
      )?.action
    ).toBe("placeSelectionOnLowerStaff");
    expect(
      matchScoreShortcut(
        keyEvent({ key: "0", code: "Digit0", shiftKey: true, altKey: true }),
        "select"
      )?.action
    ).toBe("returnSelectionToHomeStaff");
    expect(
      matchScoreShortcut(
        keyEvent({ key: "ArrowUp", altKey: true }),
        "select"
      )?.action
    ).toBe("moveSelectionToUpperStaff");
  });

  it("store placement is one history transaction and undo restores", () => {
    const store = useMusicStore;
    const before = store.getState();
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    const doc = structuredClone(before.orchestralDocument);
    const upper = findStaffForLegacyInstrument(doc!, "piano", 0)!;
    const lower = findStaffForLegacyInstrument(doc!, "piano", 1)!;
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: doc,
    })!;
    const note = createNote({
      id: "hist",
      pitch: "G5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      staffClef: "treble",
    });
    const noteRouting = emptyNoteRoutingState();
    noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: upper,
      origin: "explicit",
    };
    const voiceId = buildStableVoiceId(
      catalog.voices[0]!.instrumentId,
      upper,
      1
    );
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeInstrument: "piano",
      activeTrack: "strings",
      selectedNoteIds: [note.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting,
        voiceRouting: {
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              voiceId,
              origin: "explicit",
            },
          },
        },
        crossStaffPlacements: emptyCrossStaffPlacementState(),
      },
    });

    store.getState().placeSelectedNotesOnDisplayStaff("lower");
    expect(store.getState().historyPast).toHaveLength(1);
    expect(
      store.getState().orchestralDocument?.crossStaffPlacements?.placements[
        note.id
      ]?.displayStaffId
    ).toBe(lower);
    expect(store.getState().tracks.strings[0]?.time).toBe(0);
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[note.id]
        ?.voiceId
    ).toBe(voiceId);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]
        ?.staffId
    ).toBe(upper);

    store.getState().undoNotation();
    expect(
      store.getState().orchestralDocument?.crossStaffPlacements?.placements[
        note.id
      ]
    ).toBeUndefined();

    store.setState(before);
    resetScoreEditorViewForTests();
  });
});
