/**
 * Phase 2F.6E — Explicit arpeggio / rolled-chord notation editing and rendering gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Stroke } from "vexflow";
import { createNote, emptyTracks } from "@/types/music";
import type { Tracks } from "@/types/music";
import {
  asInstrumentId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import {
  emptyPerformanceMarkState,
  type ArpeggioMark,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
import {
  addArpeggioMark,
  findArpeggioForSelection,
  normalizeArpeggioMarksAfterNoteDeletion,
  removeArpeggioMark,
  resolveArpeggioTargetFromSelection,
  setArpeggioDirection,
  setArpeggioStyle,
} from "@/lib/notation/performance/arpeggioCommands";
import { resolveArpeggioCommands } from "@/lib/notation/performance/arpeggioCommandPolicy";
import {
  arpeggioStrokeType,
  arpeggiosForTickableNoteIds,
  prepareArpeggiosFromState,
} from "@/lib/notation/performance/arpeggioRender";
import { preparedTickableToStaveNote } from "@/lib/notation/voices/partVoiceVexflow";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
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

function seedPianoDocument() {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f6e-arpeggios"),
    title: "2F.6E",
  });
  return migrated.project.orchestralDocument!;
}

function seedHarpDocument() {
  return seedPianoDocument();
}

function baseInput(overrides: {
  noteIds: readonly string[];
  style: "normal" | "straight";
  tracks: Tracks;
  document: ReturnType<typeof seedPianoDocument>;
  performanceMarks?: PerformanceMarkState;
  voiceRouting?: ReturnType<typeof emptyVoiceRoutingState>;
  instrumentId?: string;
  direction?: "none" | "up" | "down";
  spansStaves?: boolean;
}) {
  const catalog = pianoCatalog();
  return {
    noteIds: overrides.noteIds,
    style: overrides.style,
    direction: overrides.direction,
    spansStaves: overrides.spansStaves,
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

function firstArpeggio(state: PerformanceMarkState): ArpeggioMark {
  const hit = Object.values(state.arpeggios)[0];
  if (!hit) throw new Error("Expected an arpeggio mark");
  return hit;
}

function chordTracks(ids: [string, string, string?] = ["c1", "c2"]) {
  const tracks = emptyTracks();
  tracks.strings.push(
    createNote({
      id: ids[0],
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    }),
    createNote({
      id: ids[1],
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    })
  );
  if (ids[2]) {
    tracks.strings.push(
      createNote({
        id: ids[2],
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
  }
  return tracks;
}

describe("Phase 2F.6E — explicit arpeggio notation", () => {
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
      selectedArpeggioId: null,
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

  it("1. adds normal arpeggio on a chord", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks();
    const result = addArpeggioMark(
      baseInput({ noteIds: ["c1", "c2"], style: "normal", tracks, document })
    );
    expect(result.changed).toBe(true);
    const mark = firstArpeggio(result.performanceMarks);
    expect(mark.style).toBe("normal");
    expect(mark.direction).toBe("none");
    expect(mark.origin).toBe("explicit");
    expect(mark.targetNoteIds.map(String)).toEqual(["c1", "c2"]);
  });

  it("2. adds straight rolled chord", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks();
    const result = addArpeggioMark(
      baseInput({ noteIds: ["c1", "c2"], style: "straight", tracks, document })
    );
    expect(result.changed).toBe(true);
    expect(firstArpeggio(result.performanceMarks).style).toBe("straight");
  });

  it("3. sets direction up", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks();
    const added = addArpeggioMark(
      baseInput({ noteIds: ["c1", "c2"], style: "normal", tracks, document })
    );
    const mark = firstArpeggio(added.performanceMarks);
    const updated = setArpeggioDirection({
      arpeggioId: mark.id,
      direction: "up",
      performanceMarks: added.performanceMarks,
    });
    expect(updated.changed).toBe(true);
    expect(firstArpeggio(updated.performanceMarks).direction).toBe("up");
    expect(arpeggioStrokeType("up", "normal")).toBe(Stroke.Type.ROLL_DOWN);
  });

  it("4. sets direction down", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks();
    const added = addArpeggioMark(
      baseInput({ noteIds: ["c1", "c2"], style: "normal", tracks, document })
    );
    const updated = setArpeggioDirection({
      arpeggioId: firstArpeggio(added.performanceMarks).id,
      direction: "down",
      performanceMarks: added.performanceMarks,
    });
    expect(firstArpeggio(updated.performanceMarks).direction).toBe("down");
    expect(arpeggioStrokeType("down", "normal")).toBe(Stroke.Type.ROLL_UP);
  });

  it("5. sets direction none", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks();
    const added = addArpeggioMark(
      baseInput({
        noteIds: ["c1", "c2"],
        style: "normal",
        tracks,
        document,
        direction: "up",
      })
    );
    const updated = setArpeggioDirection({
      arpeggioId: firstArpeggio(added.performanceMarks).id,
      direction: "none",
      performanceMarks: added.performanceMarks,
    });
    expect(firstArpeggio(updated.performanceMarks).direction).toBe("none");
    expect(arpeggioStrokeType("none", "normal")).toBe(
      Stroke.Type.ARPEGGIO_DIRECTIONLESS
    );
  });

  it("6. removes arpeggio mark", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks();
    const added = addArpeggioMark(
      baseInput({ noteIds: ["c1", "c2"], style: "normal", tracks, document })
    );
    const removed = removeArpeggioMark({
      noteIds: ["c1", "c2"],
      performanceMarks: added.performanceMarks,
    });
    expect(removed.changed).toBe(true);
    expect(Object.keys(removed.performanceMarks.arpeggios)).toHaveLength(0);
  });

  it("7. rejects duplicate arpeggio on same chord target", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks();
    const first = addArpeggioMark(
      baseInput({ noteIds: ["c1", "c2"], style: "normal", tracks, document })
    );
    const second = addArpeggioMark(
      baseInput({
        noteIds: ["c1", "c2"],
        style: "straight",
        tracks,
        document,
        performanceMarks: first.performanceMarks,
      })
    );
    expect(second.changed).toBe(false);
    expect(
      second.diagnostics.some((d) => d.code === "ARPEGGIO_TARGET_DUPLICATE")
    ).toBe(true);
  });

  it("8. requires same onset for chord target", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "o1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "o2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const result = addArpeggioMark(
      baseInput({ noteIds: ["o1", "o2"], style: "normal", tracks, document })
    );
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "ARPEGGIO_ONSET_MISMATCH")
    ).toBe(true);
  });

  it("9. piano paired-staff arpeggio auto-spans staves", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "pu1",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
        staffClef: "treble",
      }),
      createNote({
        id: "pl1",
        pitch: "C3",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
        staffClef: "bass",
      })
    );
    const result = addArpeggioMark(
      baseInput({ noteIds: ["pu1", "pl1"], style: "normal", tracks, document })
    );
    expect(result.changed).toBe(true);
    const mark = firstArpeggio(result.performanceMarks);
    expect(mark.spansStaves).toBe(true);
    expect(mark.targetNoteIds.map(String)).toEqual(["pl1", "pu1"]);
  });

  it("10. harp paired-staff arpeggio", () => {
    const document = seedHarpDocument();
    const upper = findStaffForLegacyInstrument(document, "harp", 0)!;
    const lower = findStaffForLegacyInstrument(document, "harp", 1)!;
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: asInstrumentId("harp"),
      staves: [
        { staffId: upper, role: "upper" },
        { staffId: lower, role: "lower" },
      ],
    });
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "hu1",
        pitch: "E5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "harp",
        writtenDuration: "q",
        staffClef: "treble",
      }),
      createNote({
        id: "hl1",
        pitch: "E3",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "harp",
        writtenDuration: "q",
        staffClef: "bass",
      })
    );
    const result = addArpeggioMark({
      noteIds: ["hu1", "hl1"],
      style: "normal",
      instrumentId: "harp",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      performanceMarks: emptyPerformanceMarkState(),
      document,
      measureBeats: 4,
    });
    expect(result.changed).toBe(true);
    expect(firstArpeggio(result.performanceMarks).spansStaves).toBe(true);
  });

  it("11. single-staff chord arpeggio", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks(["v1", "v2"]);
    const result = addArpeggioMark(
      baseInput({ noteIds: ["v1", "v2"], style: "normal", tracks, document })
    );
    expect(result.changed).toBe(true);
    expect(firstArpeggio(result.performanceMarks).spansStaves).toBe(false);
  });

  it("12. staff move preserves arpeggio target", () => {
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
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["sm1", "sm2"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().addArpeggio("normal");
    const marks =
      useMusicStore.getState().orchestralDocument!.performanceMarks!;
    const arpeggioId = Object.keys(marks.arpeggios)[0]!;
    useMusicStore.getState().moveSelectedNotesToPartStaff("lower");
    const after =
      useMusicStore.getState().orchestralDocument!.performanceMarks!;
    expect(after.arpeggios[arpeggioId]).toBeTruthy();
    expect(after.arpeggios[arpeggioId]!.targetNoteIds.map(String)).toEqual([
      "sm1",
      "sm2",
    ]);
  });

  it("13. re-pitch preserves arpeggio id", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks(["rp1", "rp2"]);
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["rp1", "rp2"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().addArpeggio("normal");
    const before = structuredClone(
      useMusicStore.getState().orchestralDocument!.performanceMarks!
    );
    useMusicStore.getState().repitchNote("strings", "rp1", "G5");
    const after =
      useMusicStore.getState().orchestralDocument!.performanceMarks!;
    expect(after.arpeggios).toEqual(before.arpeggios);
  });

  it("14. target deletion normalization keeps ≥2 and removes <2", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks(["d1", "d2", "d3"]);
    const added = addArpeggioMark(
      baseInput({
        noteIds: ["d1", "d2", "d3"],
        style: "normal",
        tracks,
        document,
      })
    );
    const mark = firstArpeggio(added.performanceMarks);
    const afterOne = normalizeArpeggioMarksAfterNoteDeletion(
      added.performanceMarks,
      ["d3"],
      tracks
    );
    expect(Object.keys(afterOne.arpeggios)).toHaveLength(1);
    expect(Object.values(afterOne.arpeggios)[0]!.targetNoteIds.map(String)).toEqual(
      ["d1", "d2"]
    );
    expect(String(Object.values(afterOne.arpeggios)[0]!.id)).not.toBe(
      String(mark.id)
    );

    const afterTwo = normalizeArpeggioMarksAfterNoteDeletion(afterOne, [
      "d1",
      "d2",
    ], tracks);
    expect(Object.keys(afterTwo.arpeggios)).toHaveLength(0);
  });

  it("15. one arpeggio glyph per chord tickable", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks();
    const added = addArpeggioMark(
      baseInput({ noteIds: ["c1", "c2"], style: "normal", tracks, document })
    );
    const { prepared } = prepareArpeggiosFromState(added.performanceMarks);
    const matched = arpeggiosForTickableNoteIds(prepared, ["c1", "c2"]);
    expect(matched).toHaveLength(1);
    const staveNote = preparedTickableToStaveNote(
      {
        kind: "note",
        pitches: ["C4", "E4"],
        duration: "q",
        noteIds: ["c1", "c2"],
        onsetInMeasure: 0,
        generated: false,
      },
      "treble",
      "auto",
      [],
      [],
      prepared
    );
    const strokeCount = staveNote
      .getModifiers()
      .filter((modifier) => modifier.getCategory() === "Stroke").length;
    expect(strokeCount).toBe(1);
  });

  it("16. Full Score cannot edit arpeggios", () => {
    setScoreLayoutMode("full");
    const blocked = resolveArpeggioCommands({
      layoutMode: "full",
      selectedNoteIds: ["c1", "c2"],
      selectedArpeggioId: null,
      scoreEditorFocused: true,
      orchestralDocument: seedPianoDocument(),
    });
    expect(blocked.anyEnabled).toBe(false);
    expect(blocked.addNormal.disabledReason).toMatch(/Full Score/i);

    const document = seedPianoDocument();
    const tracks = chordTracks();
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["c1", "c2"],
      activeInstrument: "piano",
      activeTrack: "strings",
    });
    useMusicStore.getState().addArpeggio("normal");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.performanceMarks
          ?.arpeggios ?? {}
      )
    ).toHaveLength(0);

    setScoreLayoutMode("part");
    const marks = addArpeggioMark(
      baseInput({ noteIds: ["c1", "c2"], style: "normal", tracks, document })
    ).performanceMarks;
    const { prepared } = prepareArpeggiosFromState(marks);
    expect(prepared).toHaveLength(1);
  });

  it("17. undo/redo restores exact arpeggio IDs", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks(["ur1", "ur2"]);
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["ur1", "ur2"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().addArpeggio("normal");
    const afterAddIds = Object.keys(
      useMusicStore.getState().orchestralDocument!.performanceMarks!.arpeggios
    );
    expect(afterAddIds).toHaveLength(1);
    const savedId = afterAddIds[0]!;

    useMusicStore.getState().undoNotation();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument!.performanceMarks!.arpeggios
      )
    ).toHaveLength(0);

    useMusicStore.getState().redoNotation();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument!.performanceMarks!.arpeggios
      )
    ).toEqual([savedId]);
  });

  it("18. serialized arpeggio marks carry no playback/MIDI data", () => {
    const document = seedPianoDocument();
    const tracks = chordTracks();
    const added = addArpeggioMark(
      baseInput({ noteIds: ["c1", "c2"], style: "normal", tracks, document })
    );
    const styleChanged = setArpeggioStyle({
      arpeggioId: firstArpeggio(added.performanceMarks).id,
      style: "straight",
      performanceMarks: added.performanceMarks,
    });
    for (const mark of Object.values(styleChanged.performanceMarks.arpeggios)) {
      const keys = Object.keys(mark);
      expect(keys).not.toContain("velocity");
      expect(keys).not.toContain("midi");
      expect(keys).not.toContain("duration");
      expect(keys).not.toContain("pitch");
      expect(keys).not.toContain("playback");
      expect(keys).not.toContain("time");
      expect(mark.origin).toBe("explicit");
    }

    const found = findArpeggioForSelection(
      styleChanged.performanceMarks,
      ["c1", "c2"]
    );
    expect(found?.id).toBeTruthy();

    const resolved = resolveArpeggioTargetFromSelection({
      noteIds: ["c1", "c2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: pianoCatalog().voices,
      document,
      measureBeats: 4,
    });
    expect(resolved.targetNoteIds).toEqual(["c1", "c2"]);

    const prepareSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/preparePartMeasureVoices.ts"),
      "utf8"
    );
    expect(prepareSource).toContain("prepareArpeggiosFromState");
    expect(prepareSource).not.toMatch(/infer.*arpeggio|auto.*arpeggio/i);
  });
});
