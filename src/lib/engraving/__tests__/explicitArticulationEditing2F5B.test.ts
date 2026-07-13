/**
 * Phase 2F.5B — Explicit articulation editing and rendering gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asNoteId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import {
  emptyExpressiveMarkState,
  SUPPORTED_ARTICULATION_KINDS,
  type ArticulationKind,
} from "@/types/expressiveMarks";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import {
  addArticulation,
  removeArticulation,
  setArticulationPlacement,
} from "@/lib/notation/expressive/articulationCommands";
import {
  listArticulationAddCommands,
  resolveArticulationCommands,
} from "@/lib/notation/expressive/articulationCommandPolicy";
import {
  articulationsForTickableNoteIds,
  buildArticulationRenderSpecs,
  prepareArticulationsFromState,
  resolveArticulationSide,
  sortArticulationsForStack,
  ARTICULATION_VF_CODE,
} from "@/lib/notation/expressive/articulationRender";
import { preparedTickableToStaveNote } from "@/lib/notation/voices/partVoiceVexflow";
import { preparePartMeasureVoices } from "@/lib/notation/voices/preparePartMeasureVoices";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { Articulation } from "vexflow";

const PIANO = asInstrumentId("piano");
const UPPER = asStaffId("staff-piano-upper");
const LOWER = asStaffId("staff-piano-lower");

function freezeDeep<T extends object>(value: T): T {
  Object.freeze(value);
  for (const child of Object.values(value)) {
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      freezeDeep(child as object);
    }
  }
  return value;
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

function voiceIdUpper(ordinal: 1 | 2 = 1) {
  return buildStableVoiceId(PIANO, UPPER, ordinal);
}

function seedPianoDocument() {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f5b-articulation"),
    title: "2F.5B",
  });
  return migrated.project.orchestralDocument!;
}

function baseAddInput(overrides: {
  noteIds: readonly string[];
  kind: ArticulationKind;
  tracks: ReturnType<typeof emptyTracks>;
  document: ReturnType<typeof seedPianoDocument>;
  expressiveMarks?: ReturnType<typeof emptyExpressiveMarkState>;
}) {
  const catalog = pianoCatalog();
  return {
    noteIds: overrides.noteIds,
    kind: overrides.kind,
    instrumentId: "piano",
    tracks: overrides.tracks,
    noteRouting: overrides.document.noteRouting,
    voiceRouting: emptyVoiceRoutingState(),
    voiceDefinitions: catalog.voices,
    expressiveMarks: overrides.expressiveMarks ?? emptyExpressiveMarkState(),
    document: overrides.document,
  };
}

describe("Phase 2F.5B — explicit articulation editing and rendering", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: null,
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
    });
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
  });

  it("1. adds each supported articulation", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "n1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    let marks = emptyExpressiveMarkState();
    for (const kind of SUPPORTED_ARTICULATION_KINDS) {
      const result = addArticulation(
        baseAddInput({ noteIds: ["n1"], kind, tracks, document, expressiveMarks: marks })
      );
      expect(result.changed).toBe(true);
      expect(result.diagnostics.filter((d) => d.code === "ARTICULATION_DUPLICATE")).toEqual(
        []
      );
      marks = result.expressiveMarks;
      const hit = Object.values(marks.articulations).find((m) => m.kind === kind);
      expect(hit).toBeTruthy();
      expect(hit!.origin).toBe("explicit");
      expect(hit!.target).toEqual({ type: "note", noteId: asNoteId("n1") });
    }
    expect(Object.keys(marks.articulations)).toHaveLength(
      SUPPORTED_ARTICULATION_KINDS.length
    );
  });

  it("2. removes articulation", () => {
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
      })
    );
    const added = addArticulation(
      baseAddInput({ noteIds: ["r1"], kind: "tenuto", tracks, document })
    );
    const removed = removeArticulation({
      noteIds: ["r1"],
      expressiveMarks: added.expressiveMarks,
      kind: "tenuto",
    });
    expect(removed.changed).toBe(true);
    expect(Object.keys(removed.expressiveMarks.articulations)).toHaveLength(0);
  });

  it("3. placement Auto / Above / Below", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "p1",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const added = addArticulation(
      baseAddInput({ noteIds: ["p1"], kind: "accent", tracks, document })
    );
    expect(Object.values(added.expressiveMarks.articulations)[0]!.placement).toBe(
      "auto"
    );

    const above = setArticulationPlacement({
      noteIds: ["p1"],
      expressiveMarks: added.expressiveMarks,
      placement: "above",
    });
    expect(Object.values(above.expressiveMarks.articulations)[0]!.placement).toBe(
      "above"
    );

    const below = setArticulationPlacement({
      noteIds: ["p1"],
      expressiveMarks: above.expressiveMarks,
      placement: "below",
    });
    expect(Object.values(below.expressiveMarks.articulations)[0]!.placement).toBe(
      "below"
    );

    expect(resolveArticulationSide("auto", "up", "staccato")).toBe("below");
    expect(resolveArticulationSide("auto", "down", "staccato")).toBe("above");
    expect(resolveArticulationSide("above", "down", "staccato")).toBe("above");
    expect(resolveArticulationSide("below", "up", "staccato")).toBe("below");
  });

  it("4. rejects duplicate kind on same target", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "d1",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const first = addArticulation(
      baseAddInput({ noteIds: ["d1"], kind: "marcato", tracks, document })
    );
    const second = addArticulation(
      baseAddInput({
        noteIds: ["d1"],
        kind: "marcato",
        tracks,
        document,
        expressiveMarks: first.expressiveMarks,
      })
    );
    expect(second.changed).toBe(false);
    expect(second.diagnostics.some((d) => d.code === "ARTICULATION_DUPLICATE")).toBe(
      true
    );
    expect(Object.keys(second.expressiveMarks.articulations)).toHaveLength(1);
  });

  it("5. single note target", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "s1",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const result = addArticulation(
      baseAddInput({ noteIds: ["s1"], kind: "staccato", tracks, document })
    );
    const mark = Object.values(result.expressiveMarks.articulations)[0]!;
    expect(mark.target.type).toBe("note");
    if (mark.target.type === "note") {
      expect(String(mark.target.noteId)).toBe("s1");
    }
  });

  it("6. chord target renders once", () => {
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
      }),
      createNote({
        id: "c2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "c3",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const result = addArticulation(
      baseAddInput({
        noteIds: ["c3", "c1", "c2"],
        kind: "staccato",
        tracks,
        document,
      })
    );
    expect(Object.keys(result.expressiveMarks.articulations)).toHaveLength(1);
    const mark = Object.values(result.expressiveMarks.articulations)[0]!;
    expect(mark.target.type).toBe("chord");
    if (mark.target.type === "chord") {
      expect(mark.target.noteIds.map(String)).toEqual(["c1", "c2", "c3"]);
    }

    const { prepared } = prepareArticulationsFromState(result.expressiveMarks);
    const matched = articulationsForTickableNoteIds(prepared, ["c1", "c2", "c3"]);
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
      prepared
    );
    const mods = staveNote.getModifiers().filter((m) => m instanceof Articulation);
    expect(mods).toHaveLength(1);
  });

  it("7. multiple unrelated notes receive independent marks", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "u1",
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "u2",
        pitch: "B4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const result = addArticulation(
      baseAddInput({
        noteIds: ["u1", "u2"],
        kind: "accent",
        tracks,
        document,
      })
    );
    expect(Object.keys(result.expressiveMarks.articulations)).toHaveLength(2);
    expect(
      Object.values(result.expressiveMarks.articulations).every(
        (m) => m.target.type === "note"
      )
    ).toBe(true);
  });

  it("8. multiple articulations stack deterministically", () => {
    const sorted = sortArticulationsForStack([
      { kind: "fermata" as const, id: "f" },
      { kind: "staccato" as const, id: "s" },
      { kind: "accent" as const, id: "a" },
    ]);
    expect(sorted.map((m) => m.kind)).toEqual(["staccato", "accent", "fermata"]);

    const specs = buildArticulationRenderSpecs(
      [
        {
          id: "1",
          kind: "marcato",
          placement: "auto",
          scope: "note",
          targetNoteIds: ["n"],
        },
        {
          id: "2",
          kind: "staccato",
          placement: "auto",
          scope: "note",
          targetNoteIds: ["n"],
        },
      ],
      "up"
    ).specs;
    expect(specs.map((s) => s.kind)).toEqual(["staccato", "marcato"]);
    expect(specs[0]!.vfCode).toBe(ARTICULATION_VF_CODE.staccato);
  });

  it("9. re-pitch preserves articulation", () => {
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
    useMusicStore.getState().addArticulation("staccato");
    const before = structuredClone(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!
    );
    useMusicStore.getState().repitchNote("strings", "rp1", "E5");
    const after = useMusicStore.getState().orchestralDocument!.expressiveMarks!;
    expect(after.articulations).toEqual(before.articulations);
    expect(useMusicStore.getState().tracks.strings[0]!.pitch).toBe("E5");
  });

  it("10. staff move preserves articulation", () => {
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
    useMusicStore.getState().addArticulation("tenuto");
    const artId = Object.keys(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!.articulations
    )[0]!;
    useMusicStore.getState().moveSelectedNotesToPartStaff("lower");
    expect(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!.articulations[
        artId
      ]
    ).toBeTruthy();
  });

  it("11. voice change preserves articulation", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "v1",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["v1"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().addArticulation("accent");
    const beforeIds = Object.keys(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!.articulations
    );
    useMusicStore.getState().assignSelectedNotesToVoice(2);
    const after = useMusicStore.getState().orchestralDocument!.expressiveMarks!;
    expect(Object.keys(after.articulations)).toEqual(beforeIds);
    expect(after.articulations[beforeIds[0]!]!.target).toEqual({
      type: "note",
      noteId: asNoteId("v1"),
    });
  });

  it("12. cross-staff target renders correctly", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    const note = createNote({
      id: "xs1",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    tracks.strings.push(note);
    const added = addArticulation(
      baseAddInput({ noteIds: ["xs1"], kind: "fermata", tracks, document })
    );
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "piano" });
    const plan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: layout,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: pianoCatalog().voices,
      expressiveMarks: added.expressiveMarks,
      document,
    });
    expect(plan.articulations).toHaveLength(1);
    expect(plan.articulations[0]!.kind).toBe("fermata");
    expect(plan.articulations[0]!.targetNoteIds).toEqual(["xs1"]);
  });

  it("13. Full Score renders but cannot edit", () => {
    setScoreLayoutMode("full");
    const blocked = resolveArticulationCommands({
      layoutMode: "full",
      activeInstrument: "piano",
      selectedNoteIds: ["n1"],
      scoreEditorFocused: true,
      orchestralDocument: seedPianoDocument(),
    });
    expect(blocked.anyEnabled).toBe(false);
    expect(blocked.add.staccato.disabledReason).toMatch(/Full Score/i);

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
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["fs1"],
      activeInstrument: "piano",
      activeTrack: "strings",
    });
    useMusicStore.getState().addArticulation("staccato");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.expressiveMarks
          ?.articulations ?? {}
      )
    ).toHaveLength(0);

    setScoreLayoutMode("part");
    const marks = addArticulation(
      baseAddInput({ noteIds: ["fs1"], kind: "staccato", tracks, document })
    ).expressiveMarks;
    const { prepared } = prepareArticulationsFromState(marks);
    expect(prepared).toHaveLength(1);
  });

  it("14. no automatic articulation creation", () => {
    const prepareSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/preparePartMeasureVoices.ts"),
      "utf8"
    );
    expect(prepareSource).toContain("never inferred");
    expect(prepareSource).not.toMatch(/infer.*articulation|auto.*staccato/i);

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
        accent: true,
      })
    );
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "piano" });
    const plan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: layout,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: pianoCatalog().voices,
      document,
    });
    expect(plan.articulations).toEqual([]);
  });

  it("15. note content remains unchanged", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    const note = createNote({
      id: "nc1",
      pitch: "F#4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    tracks.strings.push(note);
    const frozenTracks = freezeDeep(structuredClone(tracks));
    const frozenRouting = freezeDeep(structuredClone(document.noteRouting));

    const result = addArticulation(
      baseAddInput({ noteIds: ["nc1"], kind: "staccatissimo", tracks, document })
    );
    expect(result.changed).toBe(true);
    expect(tracks).toEqual(frozenTracks);
    expect(document.noteRouting).toEqual(frozenRouting);
    expect(note.pitch).toBe("F#4");
    expect(note.duration).toBe(1);
  });

  it("16. one multi-note command creates one history transaction", () => {
    const document = seedPianoDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "h1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "h2",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["h1", "h2"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().addArticulation("staccato");
    expect(useMusicStore.getState().historyPast).toHaveLength(1);
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument!.expressiveMarks!.articulations
      )
    ).toHaveLength(2);

    expect(listArticulationAddCommands()).toHaveLength(6);
    expect(voiceIdUpper(1)).toBeTruthy();
  });
});
