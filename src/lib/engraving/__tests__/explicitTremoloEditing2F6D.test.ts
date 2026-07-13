/**
 * Phase 2F.6D — Explicit tremolo notation editing and rendering gate.
 * Covers single-event and between-event tremolos on pitched note/chord targets.
 * Never mutates pitch, duration, MIDI, playback, or velocity.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Articulation, Tremolo } from "vexflow";
import { createNote, emptyTracks } from "@/types/music";
import type { Tracks } from "@/types/music";
import {
  asInstrumentId,
  asNoteId,
  asProjectId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  emptyPerformanceMarkState,
  type BetweenEventTremolo,
  type PerformanceMarkState,
  type SingleEventTremolo,
  type TremoloMark,
} from "@/types/performanceMarks";
import {
  addSingleEventTremolo,
  createBetweenEventTremolo,
  findBetweenTremoloForSelection,
  findSingleTremoloForSelection,
  removeBetweenEventTremolo,
  removeSingleEventTremolo,
  resolveTremoloTargetsFromSelection,
  setSingleEventTremoloStrokes,
} from "@/lib/notation/performance/tremoloCommands";
import { resolveTremoloCommands } from "@/lib/notation/performance/tremoloCommandPolicy";
import {
  prepareTremolosFromState,
  singleTremolosForTickableNoteIds,
  type PreparedBetweenTremolo,
} from "@/lib/notation/performance/tremoloRender";
import { preparedTickableToStaveNote } from "@/lib/notation/voices/partVoiceVexflow";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";

const PIANO = asInstrumentId("piano");
const UPPER = asStaffId("staff-piano-upper");
const LOWER = asStaffId("staff-piano-lower");

function pianoCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: PIANO,
    staves: [
      { staffId: UPPER, role: "upper" },
      { staffId: LOWER, role: "lower" },
    ],
    additionalOrdinalsPerStaff: [2],
  });
}

function voiceIdUpper(ordinal: 1 | 2 = 1) {
  return buildStableVoiceId(PIANO, UPPER, ordinal);
}

function voiceIdLower(ordinal: 1 | 2 = 1) {
  return buildStableVoiceId(PIANO, LOWER, ordinal);
}

function seedPianoDocument() {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f6d-tremolos"),
    title: "2F.6D",
  });
  return migrated.project.orchestralDocument!;
}

function baseInput(overrides: {
  noteIds: readonly string[];
  strokes: 1 | 2 | 3 | 4;
  tracks: Tracks;
  document: ReturnType<typeof seedPianoDocument>;
  performanceMarks?: PerformanceMarkState;
  voiceRouting?: ReturnType<typeof emptyVoiceRoutingState>;
  instrumentId?: string;
}) {
  const catalog = pianoCatalog();
  return {
    noteIds: overrides.noteIds,
    strokes: overrides.strokes,
    instrumentId: overrides.instrumentId ?? "piano",
    tracks: overrides.tracks,
    noteRouting: overrides.document.noteRouting,
    voiceRouting: overrides.voiceRouting ?? emptyVoiceRoutingState(),
    voiceDefinitions: catalog.voices,
    performanceMarks: overrides.performanceMarks ?? emptyPerformanceMarkState(),
    document: overrides.document,
    measureBeats: 4,
  };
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

function firstSingle(state: PerformanceMarkState): SingleEventTremolo {
  const hit = Object.values(state.tremolos).find(
    (m): m is SingleEventTremolo => m.mark === "singleTremolo"
  );
  if (!hit) throw new Error("Expected a single-event tremolo");
  return hit;
}

function firstBetween(state: PerformanceMarkState): BetweenEventTremolo {
  const hit = Object.values(state.tremolos).find(
    (m): m is BetweenEventTremolo => m.mark === "betweenTremolo"
  );
  if (!hit) throw new Error("Expected a between-event tremolo");
  return hit;
}

describe("Phase 2F.6D — explicit tremolo notation", () => {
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
      selectedTremoloId: null,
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

  it("1. adds single-event tremolo with 1–4 strokes", () => {
    for (const strokes of [1, 2, 3, 4] as const) {
      const document = seedPianoDocument();
      const tracks = emptyTracks();
      tracks.strings.push(
        createNote({
          id: `s${strokes}`,
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
          writtenDuration: "q",
        })
      );
      const result = addSingleEventTremolo(
        baseInput({ noteIds: [`s${strokes}`], strokes, tracks, document })
      );
      expect(result.changed).toBe(true);
      const mark = firstSingle(result.performanceMarks);
      expect(mark.strokes).toBe(strokes);
      expect(mark.origin).toBe("explicit");
      expect(mark.target.type).toBe("note");
      if (mark.target.type === "note") {
        expect(String(mark.target.noteId)).toBe(`s${strokes}`);
      }

      // Verify VexFlow modifier attached once.
      const { prepared } = prepareTremolosFromState(result.performanceMarks);
      const matched = singleTremolosForTickableNoteIds(prepared, [
        `s${strokes}`,
      ]);
      expect(matched).toHaveLength(1);
      const staveNote = preparedTickableToStaveNote(
        {
          kind: "note",
          pitches: ["C4"],
          duration: "q",
          noteIds: [`s${strokes}`],
          onsetInMeasure: 0,
          generated: false,
        },
        "treble",
        "up",
        undefined,
        prepared
      );
      const mods = staveNote.getModifiers().filter((m) => m instanceof Tremolo);
      expect(mods).toHaveLength(1);
    }
  });

  it("2. chord tremolo target renders once as chord scope", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "c1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "c2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "c3",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const result = addSingleEventTremolo(
      baseInput({
        noteIds: ["c3", "c1", "c2"],
        strokes: 3,
        tracks,
        document,
      })
    );
    expect(Object.keys(result.performanceMarks.tremolos)).toHaveLength(1);
    const mark = firstSingle(result.performanceMarks);
    expect(mark.target.type).toBe("chord");
    if (mark.target.type === "chord") {
      expect(mark.target.noteIds.map(String)).toEqual(["c1", "c2", "c3"]);
    }
    const { prepared } = prepareTremolosFromState(result.performanceMarks);
    expect(prepared[0]!.mark).toBe("singleTremolo");
    if (prepared[0]!.mark === "singleTremolo") {
      expect(prepared[0]!.scope).toBe("chord");
    }
    const matched = singleTremolosForTickableNoteIds(prepared, [
      "c1",
      "c2",
      "c3",
    ]);
    expect(matched).toHaveLength(1);
    const staveNote = preparedTickableToStaveNote(
      {
        kind: "note",
        pitches: ["C4", "E4", "G4"],
        duration: "q",
        noteIds: ["c1", "c2", "c3"],
        onsetInMeasure: 0,
        generated: false,
      },
      "treble",
      "up",
      undefined,
      prepared
    );
    const mods = staveNote.getModifiers().filter((m) => m instanceof Tremolo);
    expect(mods).toHaveLength(1);
    // Should not accidentally emit articulation modifiers.
    expect(
      staveNote.getModifiers().filter((m) => m instanceof Articulation)
    ).toHaveLength(0);
  });

  it("3. removes an existing tremolo (single + between)", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "r1",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "r2",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const single = addSingleEventTremolo(
      baseInput({ noteIds: ["r1"], strokes: 2, tracks, document })
    );
    const between = createBetweenEventTremolo({
      ...baseInput({
        noteIds: ["r1", "r2"],
        strokes: 3,
        tracks,
        document,
        performanceMarks: single.performanceMarks,
      }),
    });
    expect(between.changed).toBe(true);
    const singleId = firstSingle(between.performanceMarks).id;
    const betweenId = firstBetween(between.performanceMarks).id;
    const removedSingle = removeSingleEventTremolo({
      tremoloId: String(singleId),
      performanceMarks: between.performanceMarks,
    });
    expect(removedSingle.changed).toBe(true);
    expect(
      Object.keys(removedSingle.performanceMarks.tremolos).find(
        (id) => id === String(singleId)
      )
    ).toBeUndefined();
    const removedBetween = removeBetweenEventTremolo({
      tremoloId: String(betweenId),
      performanceMarks: removedSingle.performanceMarks,
    });
    expect(removedBetween.changed).toBe(true);
    expect(Object.keys(removedBetween.performanceMarks.tremolos)).toHaveLength(
      0
    );
  });

  it("4. changes stroke count", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "u1",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const added = addSingleEventTremolo(
      baseInput({ noteIds: ["u1"], strokes: 1, tracks, document })
    );
    expect(firstSingle(added.performanceMarks).strokes).toBe(1);
    const changed = setSingleEventTremoloStrokes({
      tremoloId: String(firstSingle(added.performanceMarks).id),
      strokes: 3,
      performanceMarks: added.performanceMarks,
    });
    expect(changed.changed).toBe(true);
    expect(firstSingle(changed.performanceMarks).strokes).toBe(3);
    // Old id removed, new id present.
    expect(changed.changedTremoloIds).toHaveLength(2);
  });

  it("5. creates valid between-event tremolo between two single notes", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "b1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "b2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const result = createBetweenEventTremolo(
      baseInput({ noteIds: ["b1", "b2"], strokes: 3, tracks, document })
    );
    expect(result.changed).toBe(true);
    const mark = firstBetween(result.performanceMarks);
    expect(mark.strokes).toBe(3);
    expect(mark.origin).toBe("explicit");
    expect(mark.firstTarget.type).toBe("note");
    if (mark.firstTarget.type === "note") {
      expect(String(mark.firstTarget.noteId)).toBe("b1");
    }
    if (mark.secondTarget.type === "note") {
      expect(String(mark.secondTarget.noteId)).toBe("b2");
    }
  });

  it("6. creates between-event tremolo between two chords", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "bc1a",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "bc1b",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "bc2a",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "bc2b",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const result = createBetweenEventTremolo(
      baseInput({
        noteIds: ["bc1a", "bc1b", "bc2a", "bc2b"],
        strokes: 2,
        tracks,
        document,
      })
    );
    expect(result.changed).toBe(true);
    const mark = firstBetween(result.performanceMarks);
    expect(mark.firstTarget.type).toBe("chord");
    expect(mark.secondTarget.type).toBe("chord");
    if (
      mark.firstTarget.type === "chord" &&
      mark.secondTarget.type === "chord"
    ) {
      expect(mark.firstTarget.noteIds.map(String)).toEqual(["bc1a", "bc1b"]);
      expect(mark.secondTarget.noteIds.map(String)).toEqual(["bc2a", "bc2b"]);
    }
  });

  it("7. rejects between-event tremolo across different voices", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "v1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "v2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const voiceRouting = emptyVoiceRoutingState();
    voiceRouting.assignments[asNoteId("v1")] = {
      noteId: asNoteId("v1"),
      voiceId: asVoiceId(String(voiceIdUpper(1))),
      origin: "explicit",
    };
    voiceRouting.assignments[asNoteId("v2")] = {
      noteId: asNoteId("v2"),
      voiceId: asVoiceId(String(voiceIdUpper(2))),
      origin: "explicit",
    };
    const result = createBetweenEventTremolo(
      baseInput({
        noteIds: ["v1", "v2"],
        strokes: 2,
        tracks,
        document,
        voiceRouting,
      })
    );
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "TREMOLO_VOICE_MISMATCH")
    ).toBe(true);
  });

  it("8. rejects between-event tremolo across different instruments", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "i1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "i2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "violin1",
        writtenDuration: "q",
      })
    );
    const result = createBetweenEventTremolo(
      baseInput({
        noteIds: ["i1", "i2"],
        strokes: 2,
        tracks,
        document,
      })
    );
    expect(result.changed).toBe(false);
    // Different instrument → target filtered / voice mismatch or selection invalid.
    const codes = new Set(result.diagnostics.map((d) => d.code));
    expect(
      codes.has("TREMOLO_VOICE_MISMATCH") ||
        codes.has("TREMOLO_SELECTION_INVALID")
    ).toBe(true);
  });

  it("9. rejects between-event tremolo when durations differ", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "d1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "d2",
        pitch: "E4",
        duration: 2,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "h",
      })
    );
    const result = createBetweenEventTremolo(
      baseInput({ noteIds: ["d1", "d2"], strokes: 2, tracks, document })
    );
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some(
        (d) => d.code === "TREMOLO_DURATION_INCOMPATIBLE"
      )
    ).toBe(true);
  });

  it("10. cross-staff same-voice between-tremolo is allowed", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "cs1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
        staffClef: "treble",
      }),
      createNote({
        id: "cs2",
        pitch: "C3",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
        staffClef: "bass",
      })
    );
    // Both notes stay on voice 1 (default per-note voice resolution).
    const result = createBetweenEventTremolo(
      baseInput({
        noteIds: ["cs1", "cs2"],
        strokes: 2,
        tracks,
        document,
      })
    );
    expect(result.changed).toBe(true);
    const mark = firstBetween(result.performanceMarks);
    expect(mark.strokes).toBe(2);
  });

  it("11. re-pitch preserves tremolo id", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "rp1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["rp1"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().addSingleTremolo(2);
    const before = structuredClone(
      useMusicStore.getState().orchestralDocument!.performanceMarks!
    );
    useMusicStore.getState().repitchNote("strings", "rp1", "E5");
    const after =
      useMusicStore.getState().orchestralDocument!.performanceMarks!;
    expect(after.tremolos).toEqual(before.tremolos);
    expect(useMusicStore.getState().tracks.strings[0]!.pitch).toBe("E5");
  });

  it("12. staff move preserves tremolo target", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "sm1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["sm1"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().addSingleTremolo(2);
    const marks =
      useMusicStore.getState().orchestralDocument!.performanceMarks!;
    const tremoloId = Object.keys(marks.tremolos)[0]!;
    useMusicStore.getState().moveSelectedNotesToPartStaff("lower");
    const after =
      useMusicStore.getState().orchestralDocument!.performanceMarks!;
    expect(after.tremolos[tremoloId]).toBeTruthy();
    const mark = after.tremolos[tremoloId] as SingleEventTremolo;
    if (mark.target.type === "note") {
      expect(String(mark.target.noteId)).toBe("sm1");
    }
  });

  it("13. no automatic tremolo inference", () => {
    const prepareSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/preparePartMeasureVoices.ts"),
      "utf8"
    );
    expect(prepareSource).toContain("never inferred");
    expect(prepareSource).not.toMatch(/infer.*tremolo|auto.*tremolo/i);

    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "auto1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const { prepared } = prepareTremolosFromState(
      document.performanceMarks ?? null
    );
    expect(prepared).toEqual([]);

    // Command must not produce marks without explicit invocation.
    const empty = document.performanceMarks ?? emptyPerformanceMarkState();
    expect(Object.keys(empty.tremolos)).toHaveLength(0);
  });

  it("14. note durations remain unchanged after tremolo add", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    const note = createNote({
      id: "nd1",
      pitch: "F4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    tracks.strings.push(note);
    const frozenTracks = freezeDeep(structuredClone(tracks));
    const result = addSingleEventTremolo(
      baseInput({ noteIds: ["nd1"], strokes: 3, tracks, document })
    );
    expect(result.changed).toBe(true);
    expect(tracks).toEqual(frozenTracks);
    expect(note.duration).toBe(1);
    expect(note.writtenDuration).toBe("q");
    expect(note.pitch).toBe("F4");
    expect(note.velocity).toBe(80);
  });

  it("15. Full Score cannot edit tremolos", () => {
    setScoreLayoutMode("full");
    const blocked = resolveTremoloCommands({
      layoutMode: "full",
      selectedNoteIds: ["n1"],
      selectedTremoloId: null,
      scoreEditorFocused: true,
      orchestralDocument: seedPianoDocument(),
    });
    expect(blocked.anyEnabled).toBe(false);
    expect(blocked.addSingle[1].disabledReason).toMatch(/Full Score/i);

    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "fs1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["fs1"],
      activeInstrument: "piano",
      activeTrack: "strings",
    });
    useMusicStore.getState().addSingleTremolo(2);
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.performanceMarks
          ?.tremolos ?? {}
      )
    ).toHaveLength(0);

    setScoreLayoutMode("part");
    const marks = addSingleEventTremolo(
      baseInput({ noteIds: ["fs1"], strokes: 1, tracks, document })
    ).performanceMarks;
    expect(Object.keys(marks.tremolos)).toHaveLength(1);
    // Render pass in Full Score should still surface prepared marks (read-only).
    const { prepared } = prepareTremolosFromState(marks);
    expect(prepared).toHaveLength(1);
  });

  it("16. undo/redo restores exact tremolo IDs", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "ur1",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["ur1"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().addSingleTremolo(4);
    const afterAddIds = Object.keys(
      useMusicStore.getState().orchestralDocument!.performanceMarks!.tremolos
    );
    expect(afterAddIds).toHaveLength(1);
    const savedId = afterAddIds[0]!;

    useMusicStore.getState().undoNotation();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument!.performanceMarks!.tremolos
      )
    ).toHaveLength(0);

    useMusicStore.getState().redoNotation();
    const restoredIds = Object.keys(
      useMusicStore.getState().orchestralDocument!.performanceMarks!.tremolos
    );
    expect(restoredIds).toEqual([savedId]);
  });

  it("17. serialized tremolo marks carry no playback/MIDI data", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "sm1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "sm2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const single = addSingleEventTremolo(
      baseInput({ noteIds: ["sm1"], strokes: 3, tracks, document })
    );
    const between = createBetweenEventTremolo(
      baseInput({
        noteIds: ["sm1", "sm2"],
        strokes: 2,
        tracks,
        document,
        performanceMarks: single.performanceMarks,
      })
    );
    const marks = between.performanceMarks.tremolos;
    for (const mark of Object.values(marks) as TremoloMark[]) {
      const keys = Object.keys(mark);
      expect(keys).not.toContain("velocity");
      expect(keys).not.toContain("midi");
      expect(keys).not.toContain("duration");
      expect(keys).not.toContain("pitch");
      expect(keys).not.toContain("playback");
      expect(keys).not.toContain("time");
    }
    const singleMark = firstSingle(between.performanceMarks);
    expect(singleMark.origin).toBe("explicit");
    const betweenMark = firstBetween(between.performanceMarks);
    expect(betweenMark.origin).toBe("explicit");

    // Sanity — selection resolver helpers behave.
    const foundSingle = findSingleTremoloForSelection(
      between.performanceMarks,
      ["sm1"]
    );
    expect(foundSingle?.id).toBeTruthy();
    const foundBetween = findBetweenTremoloForSelection(
      between.performanceMarks,
      ["sm1", "sm2"]
    );
    expect(foundBetween?.id).toBeTruthy();

    // Selection resolver sees exactly two events for between.
    const { events } = resolveTremoloTargetsFromSelection({
      noteIds: ["sm1", "sm2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: pianoCatalog().voices,
      document,
      measureBeats: 4,
    });
    expect(events).toHaveLength(2);
    // VexFlow Tremolo modifier constructor sanity.
    const staveNote = preparedTickableToStaveNote(
      {
        kind: "note",
        pitches: ["C4"],
        duration: "q",
        noteIds: ["sm1"],
        onsetInMeasure: 0,
        generated: false,
      },
      "treble",
      "up",
      undefined,
      prepareTremolosFromState(between.performanceMarks).prepared
    );
    const mods = staveNote.getModifiers().filter((m) => m instanceof Tremolo);
    expect(mods).toHaveLength(1);
    const preparedBetween = prepareTremolosFromState(
      between.performanceMarks
    ).prepared.filter(
      (m): m is PreparedBetweenTremolo => m.mark === "betweenTremolo"
    );
    expect(preparedBetween).toHaveLength(1);

    // Never mutates note velocity/duration/pitch as a side effect.
    expect(tracks.strings[0]!.velocity).toBe(80);
    expect(tracks.strings[1]!.velocity).toBe(80);
    expect(tracks.strings[0]!.pitch).toBe("C4");
    expect(tracks.strings[1]!.pitch).toBe("E4");
    // Voice id helper types exposed for cross-staff scenarios.
    expect(voiceIdLower(1)).toBeTruthy();
  });
});
