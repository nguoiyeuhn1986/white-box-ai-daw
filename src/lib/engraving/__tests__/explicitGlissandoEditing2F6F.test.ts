/**
 * Phase 2F.6F — Explicit glissando / portamento notation editing and rendering gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
  type GlissandoRelation,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
import {
  createGlissandoRelation,
  findGlissandoForSelection,
  normalizeGlissandosAfterNoteDeletion,
  removeGlissandoRelation,
  resolveGlissandoEndpointsFromSelection,
  setGlissandoKind,
  setGlissandoLineStyle,
  setGlissandoText,
} from "@/lib/notation/performance/glissandoCommands";
import { resolveGlissandoCommands } from "@/lib/notation/performance/glissandoCommandPolicy";
import {
  prepareGlissandosFromState,
  segmentGlissandoForMountedNotes,
} from "@/lib/notation/performance/glissandoRender";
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

function seedPianoDocument() {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f6f-glissandos"),
    title: "2F.6F",
  });
  return migrated.project.orchestralDocument!;
}

function baseInput(overrides: {
  noteIds: readonly string[];
  kind: "glissando" | "portamento";
  tracks: Tracks;
  document: ReturnType<typeof seedPianoDocument>;
  performanceMarks?: PerformanceMarkState;
  voiceRouting?: ReturnType<typeof emptyVoiceRoutingState>;
  instrumentId?: string;
  lineStyle?: "straight" | "wavy";
  text?: "none" | "gliss." | "port.";
}) {
  const catalog = pianoCatalog();
  return {
    noteIds: overrides.noteIds,
    kind: overrides.kind,
    lineStyle: overrides.lineStyle,
    text: overrides.text,
    instrumentId: overrides.instrumentId ?? "piano",
    tracks: overrides.tracks,
    noteRouting: overrides.document.noteRouting,
    voiceRouting: overrides.voiceRouting ?? emptyVoiceRoutingState(),
    voiceDefinitions: catalog.voices,
    performanceMarks: overrides.performanceMarks ?? emptyPerformanceMarkState(),
    document: overrides.document,
  };
}

function firstGlissando(state: PerformanceMarkState): GlissandoRelation {
  const hit = Object.values(state.glissandos)[0];
  if (!hit) throw new Error("Expected a glissando mark");
  return hit;
}

function pairTracks(
  ids: [string, string] = ["g1", "g2"],
  pitches: [string, string] = ["C4", "E4"],
  times: [number, number] = [0, 1]
): Tracks {
  const tracks = emptyTracks();
  tracks.strings.push(
    createNote({
      id: ids[0],
      pitch: pitches[0],
      duration: 1,
      velocity: 80,
      time: times[0],
      instrument: "piano",
      writtenDuration: "q",
    }),
    createNote({
      id: ids[1],
      pitch: pitches[1],
      duration: 1,
      velocity: 80,
      time: times[1],
      instrument: "piano",
      writtenDuration: "q",
    })
  );
  return tracks;
}

describe("Phase 2F.6F — explicit glissando notation", () => {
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
      selectedGlissandoId: null,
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

  it("1. adds straight glissando", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks();
    const result = createGlissandoRelation(
      baseInput({
        noteIds: ["g1", "g2"],
        kind: "glissando",
        lineStyle: "straight",
        tracks,
        document,
      })
    );
    expect(result.changed).toBe(true);
    const mark = firstGlissando(result.performanceMarks);
    expect(mark.kind).toBe("glissando");
    expect(mark.lineStyle).toBe("straight");
    expect(mark.origin).toBe("explicit");
    expect(String(mark.fromNoteId)).toBe("g1");
    expect(String(mark.toNoteId)).toBe("g2");
  });

  it("2. adds wavy glissando with default line style", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["w1", "w2"]);
    const result = createGlissandoRelation(
      baseInput({ noteIds: ["w1", "w2"], kind: "glissando", tracks, document })
    );
    expect(result.changed).toBe(true);
    expect(firstGlissando(result.performanceMarks).lineStyle).toBe("wavy");
  });

  it("3. adds portamento with straight default", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["p1", "p2"]);
    const result = createGlissandoRelation(
      baseInput({ noteIds: ["p1", "p2"], kind: "portamento", tracks, document })
    );
    expect(result.changed).toBe(true);
    const mark = firstGlissando(result.performanceMarks);
    expect(mark.kind).toBe("portamento");
    expect(mark.lineStyle).toBe("straight");
    expect(mark.text).toBe("port.");
  });

  it("4. sets text none / gliss. / port.", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["t1", "t2"]);
    const added = createGlissandoRelation(
      baseInput({ noteIds: ["t1", "t2"], kind: "glissando", tracks, document })
    );
    const none = setGlissandoText({
      glissandoId: firstGlissando(added.performanceMarks).id,
      text: "none",
      performanceMarks: added.performanceMarks,
    });
    expect(firstGlissando(none.performanceMarks).text).toBe("none");

    const gliss = setGlissandoText({
      glissandoId: firstGlissando(none.performanceMarks).id,
      text: "gliss.",
      performanceMarks: none.performanceMarks,
    });
    expect(firstGlissando(gliss.performanceMarks).text).toBe("gliss.");

    const port = setGlissandoText({
      glissandoId: firstGlissando(gliss.performanceMarks).id,
      text: "port.",
      performanceMarks: gliss.performanceMarks,
    });
    expect(firstGlissando(port.performanceMarks).text).toBe("port.");
  });

  it("5. removes glissando mark", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["r1", "r2"]);
    const added = createGlissandoRelation(
      baseInput({ noteIds: ["r1", "r2"], kind: "glissando", tracks, document })
    );
    const removed = removeGlissandoRelation({
      noteIds: ["r1", "r2"],
      performanceMarks: added.performanceMarks,
    });
    expect(removed.changed).toBe(true);
    expect(Object.keys(removed.performanceMarks.glissandos)).toHaveLength(0);
  });

  it("6. rejects cross-instrument selection", () => {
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
        instrument: "violin",
        writtenDuration: "q",
      })
    );
    const result = createGlissandoRelation(
      baseInput({ noteIds: ["i1", "i2"], kind: "glissando", tracks, document })
    );
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "GLISSANDO_INSTRUMENT_MISMATCH")
    ).toBe(true);
  });

  it("7. rejects invalid ordering and same-time endpoints", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["o1", "o2"], ["C4", "E4"], [1, 0]);
    const reversed = createGlissandoRelation(
      baseInput({ noteIds: ["o1", "o2"], kind: "glissando", tracks, document })
    );
    expect(reversed.changed).toBe(true);
    expect(String(firstGlissando(reversed.performanceMarks).fromNoteId)).toBe(
      "o2"
    );
    expect(String(firstGlissando(reversed.performanceMarks).toNoteId)).toBe(
      "o1"
    );

    const sameTime = pairTracks(["s1", "s2"], ["C4", "E4"], [0, 0]);
    const invalid = createGlissandoRelation(
      baseInput({
        noteIds: ["s1", "s2"],
        kind: "glissando",
        tracks: sameTime,
        document,
      })
    );
    expect(invalid.changed).toBe(false);
    expect(
      invalid.diagnostics.some((d) => d.code === "GLISSANDO_ORDER_INVALID")
    ).toBe(true);
  });

  it("8. rejects voice mismatch", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["v1", "v2"]);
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
    const result = createGlissandoRelation(
      baseInput({
        noteIds: ["v1", "v2"],
        kind: "glissando",
        tracks,
        document,
        voiceRouting,
      })
    );
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "GLISSANDO_VOICE_MISMATCH")
    ).toBe(true);
  });

  it("9. allows cross-measure relation", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["cm1", "cm2"], ["C4", "E4"], [0, 4]);
    const result = createGlissandoRelation(
      baseInput({
        noteIds: ["cm1", "cm2"],
        kind: "glissando",
        tracks,
        document,
      })
    );
    expect(result.changed).toBe(true);
    expect(String(firstGlissando(result.performanceMarks).fromNoteId)).toBe(
      "cm1"
    );
    expect(String(firstGlissando(result.performanceMarks).toNoteId)).toBe(
      "cm2"
    );
  });

  it("10. fragments cross-system endpoints with shared id", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["x1", "x2"]);
    const added = createGlissandoRelation(
      baseInput({ noteIds: ["x1", "x2"], kind: "glissando", tracks, document })
    );
    const mark = firstGlissando(added.performanceMarks);
    const prepared = prepareGlissandosFromState(added.performanceMarks).prepared[0]!;

    const startOnly = segmentGlissandoForMountedNotes(prepared, new Set(["x1"]));
    expect(startOnly.fragment?.kind).toBe("start");
    expect(startOnly.fragment?.glissandoId).toBe(String(mark.id));

    const endOnly = segmentGlissandoForMountedNotes(prepared, new Set(["x2"]));
    expect(endOnly.fragment?.kind).toBe("end");
    expect(endOnly.fragment?.glissandoId).toBe(String(mark.id));

    const full = segmentGlissandoForMountedNotes(
      prepared,
      new Set(["x1", "x2"])
    );
    expect(full.fragment?.kind).toBe("full");
    expect(full.fragment?.glissandoId).toBe(String(mark.id));
  });

  it("11. allows cross-staff piano relation in same voice", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "cs1",
        pitch: "C5",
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
    const voiceRouting = emptyVoiceRoutingState();
    const sharedVoice = asVoiceId(String(voiceIdUpper(1)));
    voiceRouting.assignments[asNoteId("cs1")] = {
      noteId: asNoteId("cs1"),
      voiceId: sharedVoice,
      origin: "explicit",
    };
    voiceRouting.assignments[asNoteId("cs2")] = {
      noteId: asNoteId("cs2"),
      voiceId: sharedVoice,
      origin: "explicit",
    };
    const result = createGlissandoRelation(
      baseInput({
        noteIds: ["cs1", "cs2"],
        kind: "glissando",
        tracks,
        document,
        voiceRouting,
      })
    );
    expect(result.changed).toBe(true);
    const mark = firstGlissando(result.performanceMarks);
    expect(String(mark.fromNoteId)).toBe("cs1");
    expect(String(mark.toNoteId)).toBe("cs2");
  });

  it("12. re-pitch preserves glissando endpoints", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["rp1", "rp2"]);
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["rp1", "rp2"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().createGlissando("glissando");
    const before = structuredClone(
      useMusicStore.getState().orchestralDocument!.performanceMarks!
    );
    useMusicStore.getState().repitchNote("strings", "rp1", "G5");
    const after =
      useMusicStore.getState().orchestralDocument!.performanceMarks!;
    expect(after.glissandos).toEqual(before.glissandos);
  });

  it("13. staff movement preserves relation", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["sm1", "sm2"]);
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["sm1", "sm2"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().createGlissando("glissando");
    const glissandoId = Object.keys(
      useMusicStore.getState().orchestralDocument!.performanceMarks!.glissandos
    )[0]!;
    useMusicStore.getState().moveSelectedNotesToPartStaff("lower");
    const after =
      useMusicStore.getState().orchestralDocument!.performanceMarks!;
    expect(after.glissandos[glissandoId]).toBeTruthy();
    expect(String(after.glissandos[glissandoId]!.fromNoteId)).toBe("sm1");
    expect(String(after.glissandos[glissandoId]!.toNoteId)).toBe("sm2");
  });

  it("14. endpoint deletion removes glissando", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["d1", "d2"]);
    const added = createGlissandoRelation(
      baseInput({ noteIds: ["d1", "d2"], kind: "glissando", tracks, document })
    );
    const after = normalizeGlissandosAfterNoteDeletion(
      added.performanceMarks,
      ["d1"]
    );
    expect(Object.keys(after.glissandos)).toHaveLength(0);
  });

  it("15. does not infer glissandi from proximity", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["n1", "n2"]);
    const { prepared } = prepareGlissandosFromState(emptyPerformanceMarkState());
    expect(prepared).toHaveLength(0);

    const prepareSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/preparePartMeasureVoices.ts"),
      "utf8"
    );
    expect(prepareSource).toContain("prepareGlissandosFromState");
    expect(prepareSource).not.toMatch(/infer.*glissando|auto.*glissando/i);

    const resolved = resolveGlissandoEndpointsFromSelection({
      noteIds: ["n1", "n2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: pianoCatalog().voices,
      document,
    });
    expect(resolved.fromNoteId).toBe("n1");
    expect(resolved.toNoteId).toBe("n2");
  });

  it("16. Full Score cannot edit glissandi", () => {
    setScoreLayoutMode("full");
    const blocked = resolveGlissandoCommands({
      layoutMode: "full",
      selectedNoteIds: ["g1", "g2"],
      selectedGlissandoId: null,
      scoreEditorFocused: true,
      orchestralDocument: seedPianoDocument(),
    });
    expect(blocked.anyEnabled).toBe(false);
    expect(blocked.addGlissando.disabledReason).toMatch(/Full Score/i);

    const document = seedPianoDocument();
    const tracks = pairTracks();
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["g1", "g2"],
      activeInstrument: "piano",
      activeTrack: "strings",
    });
    useMusicStore.getState().createGlissando("glissando");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.performanceMarks
          ?.glissandos ?? {}
      )
    ).toHaveLength(0);

    setScoreLayoutMode("part");
    const marks = createGlissandoRelation(
      baseInput({ noteIds: ["g1", "g2"], kind: "glissando", tracks, document })
    ).performanceMarks;
    const { prepared } = prepareGlissandosFromState(marks);
    expect(prepared).toHaveLength(1);
  });

  it("17. undo/redo restores exact glissando IDs", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["ur1", "ur2"]);
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["ur1", "ur2"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().createGlissando("glissando");
    const afterAddIds = Object.keys(
      useMusicStore.getState().orchestralDocument!.performanceMarks!.glissandos
    );
    expect(afterAddIds).toHaveLength(1);
    const savedId = afterAddIds[0]!;

    useMusicStore.getState().undoNotation();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument!.performanceMarks!.glissandos
      )
    ).toHaveLength(0);

    useMusicStore.getState().redoNotation();
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument!.performanceMarks!.glissandos
      )
    ).toEqual([savedId]);
  });

  it("18. serialized marks carry no playback/MIDI/intermediate pitch fields", () => {
    const document = seedPianoDocument();
    const tracks = pairTracks(["s1", "s2"]);
    const added = createGlissandoRelation(
      baseInput({ noteIds: ["s1", "s2"], kind: "glissando", tracks, document })
    );
    const styleChanged = setGlissandoLineStyle({
      glissandoId: firstGlissando(added.performanceMarks).id,
      lineStyle: "straight",
      performanceMarks: added.performanceMarks,
    });
    for (const mark of Object.values(styleChanged.performanceMarks.glissandos)) {
      const keys = Object.keys(mark);
      expect(keys).not.toContain("velocity");
      expect(keys).not.toContain("midi");
      expect(keys).not.toContain("duration");
      expect(keys).not.toContain("pitch");
      expect(keys).not.toContain("playback");
      expect(keys).not.toContain("time");
      expect(keys).not.toContain("bend");
      expect(keys).not.toContain("automation");
      expect(keys).not.toContain("intermediatePitches");
      expect(mark.origin).toBe("explicit");
    }

    const found = findGlissandoForSelection(styleChanged.performanceMarks, [
      "s1",
      "s2",
    ]);
    expect(found?.id).toBeTruthy();
  });
});
