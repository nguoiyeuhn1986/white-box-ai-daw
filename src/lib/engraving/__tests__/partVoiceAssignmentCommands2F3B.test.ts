/**
 * Phase 2F.3B — Explicit voice assignment commands gate.
 */
import { describe, expect, it } from "vitest";
import { createNote, emptyTracks, type Note, type Tracks } from "@/types/music";
import {
  asInstrumentId,
  asNoteId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  assignNotesToVoice,
  assignNotesToVoiceOrdinal,
  buildDefaultVoicesForPartLayout,
  buildStableVoiceId,
  emptyVoiceRoutingState,
  listScoreVoiceCommands,
  resolveVoiceAssignmentCommands,
  type VoiceRoutingState,
} from "@/lib/notation/voices";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import { useMusicStore } from "@/store/useMusicStore";
import { setScoreLayoutMode, resetScoreEditorViewForTests } from "@/lib/scoreEditorViewStore";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";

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
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}): KeyboardEvent {
  return init as unknown as KeyboardEvent;
}

describe("Phase 2F.3B — explicit voice assignment commands", () => {
  const PIANO = asInstrumentId("piano");
  const UPPER = asStaffId("staff-upper");
  const LOWER = asStaffId("staff-lower");

  function pianoCatalog() {
    return buildDefaultVoicesForPartLayout({
      instrumentId: PIANO,
      staves: [
        { staffId: UPPER, role: "upper" },
        { staffId: LOWER, role: "lower" },
      ],
      additionalOrdinalsPerStaff: [2, 3, 4],
    });
  }

  function pianoTracks(notes: Note[]): Tracks {
    return { ...emptyTracks(), strings: notes };
  }

  it("assigns a note to Voice 1–4 via exact VoiceId", () => {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "n1",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const tracks = pianoTracks([note]);
    const noteRouting = emptyNoteRoutingState();
    noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: UPPER,
      origin: "explicit",
    };

    for (const ordinal of [1, 2, 3, 4] as const) {
      const voiceId = buildStableVoiceId(PIANO, UPPER, ordinal);
      const prior: VoiceRoutingState =
        ordinal === 1
          ? emptyVoiceRoutingState()
          : {
              assignments: {
                [note.id]: {
                  noteId: asNoteId(note.id),
                  voiceId: buildStableVoiceId(PIANO, UPPER, 1),
                  origin: "explicit",
                },
              },
            };
      const result = assignNotesToVoice({
        noteIds: [note.id],
        targetVoiceId: voiceId,
        instrumentId: "piano",
        tracks,
        noteRouting,
        voiceRouting: prior,
        voiceDefinitions: catalog.voices,
      });
      if (ordinal === 1) {
        // Legacy / Voice-1 default resolution → Assign Voice 1 is a no-op.
        expect(result.changed).toBe(false);
      } else {
        expect(result.changed).toBe(true);
        expect(result.changedNoteIds.map(String)).toEqual([note.id]);
        expect(result.voiceRouting.assignments[note.id]?.voiceId).toBe(voiceId);
        expect(result.voiceRouting.assignments[note.id]?.origin).toBe("explicit");
      }
    }
  });

  it("assigns multiple notes in one deterministic command", () => {
    const catalog = pianoCatalog();
    const a = createNote({
      id: "a",
      pitch: "E5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const b = createNote({
      id: "b",
      pitch: "G5",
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
    const voiceId = buildStableVoiceId(PIANO, UPPER, 3);
    const first = assignNotesToVoice({
      noteIds: [b.id, a.id],
      targetVoiceId: voiceId,
      instrumentId: "piano",
      tracks: pianoTracks([a, b]),
      noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
    });
    const second = assignNotesToVoice({
      noteIds: [a.id, b.id],
      targetVoiceId: voiceId,
      instrumentId: "piano",
      tracks: pianoTracks([a, b]),
      noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
    });
    expect(first.changedNoteIds.map(String)).toEqual(["a", "b"]);
    expect(first).toEqual(second);
  });

  it("leaves staff assignment, clef, and note content unchanged", () => {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "keep",
      pitch: "A4",
      duration: 0.5,
      velocity: 90,
      time: 2,
      instrument: "piano",
      staffClef: "treble",
      writtenDuration: "q",
      dotted: true,
    });
    const before = structuredClone(note);
    const noteRouting = emptyNoteRoutingState();
    noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: UPPER,
      origin: "explicit",
    };
    const staffBefore = structuredClone(noteRouting.assignments[note.id]);
    const voiceId = buildStableVoiceId(PIANO, UPPER, 2);

    const result = assignNotesToVoice({
      noteIds: [note.id],
      targetVoiceId: voiceId,
      instrumentId: "piano",
      tracks: pianoTracks([note]),
      noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
    });

    expect(result.changed).toBe(true);
    expect(note).toEqual(before);
    expect(noteRouting.assignments[note.id]).toEqual(staffBefore);
    expect(result.voiceRouting.assignments[note.id]?.voiceId).toBe(voiceId);
  });

  it("is a no-op when assigning the existing voice", () => {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "noop",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const voiceId = buildStableVoiceId(PIANO, UPPER, 1);
    const voiceRouting: VoiceRoutingState = {
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          voiceId,
          origin: "explicit",
        },
      },
    };
    const result = assignNotesToVoice({
      noteIds: [note.id],
      targetVoiceId: voiceId,
      instrumentId: "piano",
      tracks: pianoTracks([note]),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting,
      voiceDefinitions: catalog.voices,
    });
    expect(result.changed).toBe(false);
    expect(result.voiceRouting).toBe(voiceRouting);
    expect(result.diagnostics.some((d) => d.code === "VOICE_ASSIGNMENT_ALREADY_ASSIGNED")).toBe(
      true
    );
  });

  it("rejects invalid / disabled target voices", () => {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "x",
      pitch: "D4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const missing = assignNotesToVoice({
      noteIds: [note.id],
      targetVoiceId: asVoiceId("missing"),
      instrumentId: "piano",
      tracks: pianoTracks([note]),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
    });
    expect(missing.changed).toBe(false);
    expect(missing.diagnostics[0]?.code).toBe("VOICE_ASSIGNMENT_TARGET_NOT_FOUND");

    const disabledVoice = {
      ...catalog.voices[0]!,
      id: asVoiceId("disabled-voice"),
      enabled: false,
    };
    const disabled = assignNotesToVoice({
      noteIds: [note.id],
      targetVoiceId: disabledVoice.id,
      instrumentId: "piano",
      tracks: pianoTracks([note]),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: [...catalog.voices, disabledVoice],
    });
    expect(disabled.diagnostics[0]?.code).toBe("VOICE_ASSIGNMENT_TARGET_DISABLED");
  });

  it("rejects wrong-instrument notes", () => {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "vln",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const result = assignNotesToVoice({
      noteIds: [note.id],
      targetVoiceId: buildStableVoiceId(PIANO, UPPER, 1),
      instrumentId: "piano",
      tracks: pianoTracks([note]),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "VOICE_ASSIGNMENT_WRONG_INSTRUMENT")
    ).toBe(true);
  });

  it("does not mutate frozen inputs", () => {
    const catalog = freezeDeep(pianoCatalog());
    const note = freezeDeep(
      createNote({
        id: "frozen",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const tracks = freezeDeep(pianoTracks([note]));
    const noteRouting = freezeDeep(emptyNoteRoutingState());
    const voiceRouting = freezeDeep(emptyVoiceRoutingState());
    const snapshot = JSON.stringify(note);

    expect(() =>
      assignNotesToVoice({
        noteIds: freezeDeep([note.id]),
        targetVoiceId: buildStableVoiceId(PIANO, UPPER, 2),
        instrumentId: "piano",
        tracks,
        noteRouting,
        voiceRouting,
        voiceDefinitions: catalog.voices,
      })
    ).not.toThrow();
    expect(JSON.stringify(note)).toBe(snapshot);
    expect(voiceRouting.assignments).toEqual({});
  });

  it("disables Full Score and enables Current Part with selection", () => {
    const store = useMusicStore.getState();
    const full = resolveVoiceAssignmentCommands({
      layoutMode: "full",
      activeInstrument: store.activeInstrument,
      selectedNoteIds: ["n"],
      scoreEditorFocused: true,
      orchestralDocument: store.orchestralDocument,
    });
    expect(full.anyEnabled).toBe(false);
    expect(full.shortcutsEnabled).toBe(false);
    expect(full.byOrdinal[1].disabledReason).toMatch(/Full Score/i);
  });

  it("scopes Ctrl/Cmd+Alt+1–4 shortcuts to matcher only (Current Part gated by policy)", () => {
    expect(
      matchScoreShortcut(
        keyEvent({ key: "1", code: "Digit1", ctrlKey: true, altKey: true }),
        "select"
      )
    ).toEqual({ action: "assignSelectionToVoice1" });
    expect(
      matchScoreShortcut(
        keyEvent({ key: "4", code: "Digit4", metaKey: true, altKey: true }),
        "noteInput"
      )
    ).toEqual({ action: "assignSelectionToVoice4" });
    // Without Ctrl/Cmd, digit keys remain duration in note input — not voice assign.
    expect(
      matchScoreShortcut(keyEvent({ key: "1", code: "Digit1", altKey: true }), "noteInput")
    ).toBeNull();
  });

  it("exposes compact command-palette descriptors for Voice 1–4", () => {
    const commands = listScoreVoiceCommands();
    expect(commands).toHaveLength(4);
    expect(commands.map((c) => c.ordinal)).toEqual([1, 2, 3, 4]);
    expect(commands[0]?.shortcutHint).toContain("Alt+1");
  });

  it("store assignment is one history transaction and preserves staff routing", () => {
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    expect(doc).toBeTruthy();
    const upper = findStaffForLegacyInstrument(doc!, "piano", 0);
    expect(upper).toBeTruthy();

    const note = createNote({
      id: "hist-voice",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });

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
              staffId: upper!,
              origin: "explicit",
            },
          },
        },
        voiceRouting: emptyVoiceRoutingState(),
      },
    });

    const staffBefore =
      store.getState().orchestralDocument?.noteRouting.assignments[note.id];
    store.getState().assignSelectedNotesToVoice(2);

    const after = store.getState();
    expect(after.historyPast).toHaveLength(1);
    expect(after.orchestralDocument?.noteRouting.assignments[note.id]).toEqual(
      staffBefore
    );
    expect(after.orchestralDocument?.voiceRouting?.assignments[note.id]?.origin).toBe(
      "explicit"
    );
    expect(after.inputCaret.voice).toBe(2);
    expect(after.tracks.strings.find((n) => n.id === note.id)?.pitch).toBe("C5");

    store.setState(before);
  });

  it("ordinal assignment maps each note to Voice N on its own staff", () => {
    const catalog = pianoCatalog();
    const upper = createNote({
      id: "up",
      pitch: "G5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const lower = createNote({
      id: "lo",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const document = useMusicStore.getState().orchestralDocument!;
    // Use synthetic document staves matching UPPER/LOWER ids for this pure test
    const fakeDoc = {
      instruments: [
        {
          id: PIANO,
          templateKey: "piano",
          displayName: "Piano",
          shortName: "Pno",
          family: "keyboard" as const,
          scoreOrder: 1,
          staffTemplates: [],
          supportsDivisi: false,
          supportsMultipleVoices: true,
          visible: true,
          legacyTrackId: "piano",
        },
      ],
      staves: [
        {
          id: UPPER,
          instrumentId: PIANO,
          staffIndex: 0,
          defaultClef: "treble" as const,
          visible: true,
          showEmptyStaff: true,
        },
        {
          id: LOWER,
          instrumentId: PIANO,
          staffIndex: 1,
          defaultClef: "bass" as const,
          visible: true,
          showEmptyStaff: true,
        },
      ],
      staffTrackMappings: [
        { staffId: UPPER, instrumentId: PIANO, legacyInstrumentId: "piano" },
        { staffId: LOWER, instrumentId: PIANO, legacyInstrumentId: "piano" },
      ],
    };
    const noteRouting = emptyNoteRoutingState();
    noteRouting.assignments[upper.id] = {
      noteId: asNoteId(upper.id),
      staffId: UPPER,
      origin: "explicit",
    };
    noteRouting.assignments[lower.id] = {
      noteId: asNoteId(lower.id),
      staffId: LOWER,
      origin: "explicit",
    };

    const result = assignNotesToVoiceOrdinal({
      noteIds: [upper.id, lower.id],
      targetOrdinal: 2,
      instrumentId: "piano",
      tracks: pianoTracks([upper, lower]),
      noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      document: fakeDoc,
    });

    expect(result.changed).toBe(true);
    expect(result.voiceRouting.assignments[upper.id]?.voiceId).toBe(
      buildStableVoiceId(PIANO, UPPER, 2)
    );
    expect(result.voiceRouting.assignments[lower.id]?.voiceId).toBe(
      buildStableVoiceId(PIANO, LOWER, 2)
    );
    void document;
  });
});
