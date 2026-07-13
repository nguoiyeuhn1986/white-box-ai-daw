/**
 * Phase 2F.4D — Explicit tuplet editing and rendering gate.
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
  asVoiceId,
} from "@/types/orchestralScore";
import {
  emptyTupletGroupState,
  type TupletGroup,
} from "@/types/notationTuplet";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import {
  createTripletGroup,
  createTupletGroup,
  removeTupletGroupsForNotes,
  setTupletBracketForNotes,
  setTupletNumberDisplayForNotes,
} from "@/lib/notation/tupletCommands";
import { listTupletCommands } from "@/lib/notation/tupletCommandPolicy";
import {
  tupletDisplayToVexflowOptions,
  validateTupletRenderDuration,
} from "@/lib/notation/tupletRender";
import { preparePartMeasureVoices } from "@/lib/notation/voices/preparePartMeasureVoices";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";

const PIANO = asInstrumentId("piano");
const UPPER = asStaffId("staff-piano-upper");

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
      { staffId: asStaffId("staff-piano-lower"), role: "lower" },
    ],
  });
}

function voiceIdUpper(ordinal: 1 | 2 = 1) {
  return buildStableVoiceId(PIANO, UPPER, ordinal);
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f4d-tuplet"),
    title: "2F.4D",
  }).project.orchestralDocument!;
}

function threeEighths(prefix: string, start = 0) {
  return [0, 1, 2].map((i) =>
    createNote({
      id: `${prefix}${i + 1}`,
      pitch: ["C4", "D4", "E4"][i]!,
      duration: 1 / 3,
      velocity: 80,
      time: start + i / 3,
      instrument: "piano",
      writtenDuration: "8",
    })
  );
}

describe("Phase 2F.4D — explicit tuplet editing and rendering", () => {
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

  it("creates and removes a triplet without rewriting note durations", () => {
    const catalog = pianoCatalog();
    const notes = threeEighths("t");
    const tracks = emptyTracks();
    tracks.strings.push(...notes);
    const document = seedDocument();
    const frozen = freezeDeep(structuredClone(tracks));

    const created = createTripletGroup({
      noteIds: ["t3", "t1", "t2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
    });

    expect(created.changed).toBe(true);
    const tuplet = Object.values(created.tuplets.tuplets)[0]!;
    expect(tuplet.relation).toBe("tuplet");
    expect(tuplet.actualNotes).toBe(3);
    expect(tuplet.normalNotes).toBe(2);
    expect(tuplet.noteIds.map(String)).toEqual(["t1", "t2", "t3"]);
    expect(tracks).toEqual(frozen);
    expect(notes.every((note) => note.duration === 1 / 3)).toBe(true);

    const removed = removeTupletGroupsForNotes({
      noteIds: ["t2"],
      tuplets: created.tuplets,
    });
    expect(removed.changed).toBe(true);
    expect(Object.keys(removed.tuplets.tuplets)).toHaveLength(0);
  });

  it("creates 2:3, 5:4 and 7:4 ratios", () => {
    const catalog = pianoCatalog();
    const document = seedDocument();
    const cases = [
      { ids: ["d1", "d2"], ratio: { actualNotes: 2, normalNotes: 3 }, dur: 0.75 },
      {
        ids: ["q1", "q2", "q3", "q4", "q5"],
        ratio: { actualNotes: 5, normalNotes: 4 },
        dur: 0.8,
      },
      {
        ids: ["s1", "s2", "s3", "s4", "s5", "s6", "s7"],
        ratio: { actualNotes: 7, normalNotes: 4 },
        dur: 4 / 7,
      },
    ] as const;

    for (const testCase of cases) {
      const tracks = emptyTracks();
      testCase.ids.forEach((id, index) => {
        tracks.strings.push(
          createNote({
            id,
            pitch: "C4",
            duration: testCase.dur,
            velocity: 80,
            time: index * testCase.dur,
            instrument: "piano",
            writtenDuration: "8",
          })
        );
      });
      const result = createTupletGroup({
        noteIds: testCase.ids,
        instrumentId: "piano",
        tracks,
        noteRouting: document.noteRouting,
        voiceRouting: emptyVoiceRoutingState(),
        voiceDefinitions: catalog.voices,
        tuplets: emptyTupletGroupState(),
        document,
        measureBeats: 4,
        ratio: testCase.ratio,
      });
      expect(result.changed).toBe(true);
      const tuplet = Object.values(result.tuplets.tuplets)[0]!;
      expect(tuplet.actualNotes).toBe(testCase.ratio.actualNotes);
      expect(tuplet.normalNotes).toBe(testCase.ratio.normalNotes);
    }
  });

  it("supports bracket policies and number versus ratio display", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(...threeEighths("b"));
    const document = seedDocument();
    const created = createTripletGroup({
      noteIds: ["b1", "b2", "b3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
    });

    const show = setTupletBracketForNotes({
      noteIds: ["b1"],
      tuplets: created.tuplets,
      bracket: "show",
    });
    const hide = setTupletBracketForNotes({
      noteIds: ["b1"],
      tuplets: show.tuplets,
      bracket: "hide",
    });
    const auto = setTupletBracketForNotes({
      noteIds: ["b1"],
      tuplets: hide.tuplets,
      bracket: "auto",
    });
    expect(Object.values(show.tuplets.tuplets)[0]!.bracket).toBe("show");
    expect(Object.values(hide.tuplets.tuplets)[0]!.bracket).toBe("hide");
    expect(Object.values(auto.tuplets.tuplets)[0]!.bracket).toBe("auto");

    const ratio = setTupletNumberDisplayForNotes({
      noteIds: ["b1"],
      tuplets: auto.tuplets,
      numberDisplay: "ratio",
    });
    const number = setTupletNumberDisplayForNotes({
      noteIds: ["b1"],
      tuplets: ratio.tuplets,
      numberDisplay: "number",
    });
    expect(Object.values(ratio.tuplets.tuplets)[0]!.numberDisplay).toBe("ratio");
    expect(Object.values(number.tuplets.tuplets)[0]!.numberDisplay).toBe(
      "number"
    );

    expect(tupletDisplayToVexflowOptions(Object.values(show.tuplets.tuplets)[0]!))
      .toMatchObject({ bracketed: true, ratioed: false });
    expect(
      tupletDisplayToVexflowOptions({
        ...Object.values(ratio.tuplets.tuplets)[0]!,
        bracket: "hide",
        numberDisplay: "ratio",
      })
    ).toMatchObject({ bracketed: false, ratioed: true });
  });

  it("allows mixed notes and rests in a tuplet group", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "m1",
        pitch: "C4",
        duration: 1 / 3,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "m2",
        pitch: "C4",
        duration: 1 / 3,
        velocity: 0,
        time: 1 / 3,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "m3",
        pitch: "E4",
        duration: 1 / 3,
        velocity: 80,
        time: 2 / 3,
        instrument: "piano",
        writtenDuration: "8",
      })
    );
    const document = seedDocument();
    const result = createTripletGroup({
      noteIds: ["m1", "m2", "m3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
    });
    expect(result.changed).toBe(true);
    expect(Object.values(result.tuplets.tuplets)[0]!.noteIds.map(String)).toEqual(
      ["m1", "m2", "m3"]
    );
  });

  it("rejects different voices", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(...threeEighths("v"));
    const document = seedDocument();
    const voiceA = voiceIdUpper(1);
    const voiceB = voiceIdUpper(2);
    const voices = [
      ...catalog.voices,
      {
        id: voiceB,
        instrumentId: PIANO,
        homeStaffId: UPPER,
        ordinal: 2 as const,
        stemPolicy: "auto" as const,
        enabled: true,
      },
    ];
    const result = createTripletGroup({
      noteIds: ["v1", "v2", "v3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: {
        assignments: {
          v1: {
            noteId: asNoteId("v1"),
            voiceId: voiceA,
            origin: "explicit",
          },
          v2: {
            noteId: asNoteId("v2"),
            voiceId: voiceB,
            origin: "explicit",
          },
          v3: {
            noteId: asNoteId("v3"),
            voiceId: voiceA,
            origin: "explicit",
          },
        },
      },
      voiceDefinitions: voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "TUPLET_VOICE_MISMATCH")
    ).toBe(true);
  });

  it("rejects cross-measure members", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "x1",
        pitch: "C4",
        duration: 0.5,
        velocity: 80,
        time: 3.5,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "x2",
        pitch: "D4",
        duration: 0.5,
        velocity: 80,
        time: 4,
        instrument: "piano",
        writtenDuration: "8",
      })
    );
    const document = seedDocument();
    const result = createTupletGroup({
      noteIds: ["x1", "x2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
      ratio: { actualNotes: 2, normalNotes: 3 },
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "TUPLET_MEASURE_CONFLICT")
    ).toBe(true);
  });

  it("rejects overlapping and nested tuplets", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      ...[0, 1, 2, 3].map((i) =>
        createNote({
          id: `o${i + 1}`,
          pitch: "C4",
          duration: 0.25,
          velocity: 80,
          time: i * 0.25,
          instrument: "piano",
          writtenDuration: "16",
        })
      )
    );
    const document = seedDocument();
    const first = createTupletGroup({
      noteIds: ["o1", "o2", "o3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
      ratio: { actualNotes: 3, normalNotes: 2 },
    });
    expect(first.changed).toBe(true);

    const overlap = createTupletGroup({
      noteIds: ["o2", "o3", "o4"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: first.tuplets,
      document,
      measureBeats: 4,
      ratio: { actualNotes: 3, normalNotes: 2 },
    });
    expect(overlap.changed).toBe(false);
    expect(
      overlap.diagnostics.some((d) => d.code === "TUPLET_OVERLAP_UNSUPPORTED")
    ).toBe(true);

    const nested = createTupletGroup({
      noteIds: ["o1", "o2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: first.tuplets,
      document,
      measureBeats: 4,
      ratio: { actualNotes: 2, normalNotes: 3 },
    });
    expect(nested.changed).toBe(false);
    expect(
      nested.diagnostics.some((d) => d.code === "TUPLET_NESTING_UNSUPPORTED")
    ).toBe(true);
  });

  it("keeps measure duration valid under tuplet occupation", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    // Four beats of triplets: 12 eighths sounding as 8 eighths = 4 beats.
    for (let group = 0; group < 4; group += 1) {
      for (let i = 0; i < 3; i += 1) {
        tracks.strings.push(
          createNote({
            id: `f${group}${i}`,
            pitch: "C4",
            duration: 1 / 3,
            velocity: 80,
            time: group + i / 3,
            instrument: "piano",
            writtenDuration: "8",
          })
        );
      }
    }
    const document = seedDocument();
    let tuplets = emptyTupletGroupState();
    for (let group = 0; group < 4; group += 1) {
      const result = createTripletGroup({
        noteIds: [`f${group}0`, `f${group}1`, `f${group}2`],
        instrumentId: "piano",
        tracks,
        noteRouting: document.noteRouting,
        voiceRouting: emptyVoiceRoutingState(),
        voiceDefinitions: catalog.voices,
        tuplets,
        document,
        measureBeats: 4,
      });
      expect(result.changed).toBe(true);
      tuplets = result.tuplets;
    }

    const plan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: resolveLegacyPartStaffLayout({
        activeInstrument: "piano",
        orchestralDocument: document,
      }),
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets,
      document,
    });

    expect(plan.tuplets).toHaveLength(4);
    expect(
      plan.diagnostics.some(
        (d) =>
          d.code === "VOICE_DURATION_OVERFULL" ||
          d.code === "VOICE_DURATION_UNDERFULL"
      )
    ).toBe(false);
    expect(plan.voices.every((voice) => voice.durationValid)).toBe(true);
  });

  it("does not persist VexFlow tuplet objects in document metadata", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(...threeEighths("p"));
    const document = seedDocument();
    const result = createTripletGroup({
      noteIds: ["p1", "p2", "p3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
    });
    const tuplet = Object.values(result.tuplets.tuplets)[0]! as TupletGroup;
    const serialized = JSON.stringify(tuplet);
    expect(serialized).not.toMatch(/vexflow|getTicks|txtCanvas/i);
    expect(serialized).not.toContain("notes_occupied");
    expect(serialized).not.toContain("numNotes");
    expect(Object.keys(tuplet).sort()).toEqual(
      [
        "actualNotes",
        "bracket",
        "id",
        "instrumentId",
        "normalNotes",
        "noteIds",
        "numberDisplay",
        "origin",
        "relation",
        "voiceId",
      ].sort()
    );

    const plan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: resolveLegacyPartStaffLayout({
        activeInstrument: "piano",
        orchestralDocument: document,
      }),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: result.tuplets,
      document,
    });
    expect(JSON.stringify(plan.tuplets)).not.toMatch(/vexflow|getTicks/i);

    const prepareSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/preparePartMeasureVoices.ts"),
      "utf8"
    );
    expect(prepareSource).toContain("tuplets");
    expect(prepareSource).not.toContain("new Tuplet");

    expect(validateTupletRenderDuration(tuplet, 1.5)).toBeNull();
    expect(listTupletCommands().some((c) => c.kind === "createTriplet")).toBe(
      true
    );
  });

  it("store applyTupletCommand and shortcuts work", () => {
    const document = seedDocument();
    const notes = threeEighths("k");
    useMusicStore.setState({
      tracks: { ...emptyTracks(), strings: notes },
      selectedNoteIds: ["k1", "k2", "k3"],
      orchestralDocument: document,
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
    });

    const createMatch = matchScoreShortcut(
      {
        key: "u",
        ctrlKey: true,
        altKey: true,
        shiftKey: false,
        metaKey: false,
        code: "KeyU",
      } as KeyboardEvent,
      "select"
    );
    expect(createMatch?.action).toBe("createTriplet");

    useMusicStore.getState().applyTupletCommand("createTriplet");
    const tuplets = useMusicStore.getState().orchestralDocument?.tuplets;
    expect(Object.keys(tuplets?.tuplets ?? {})).toHaveLength(1);

    useMusicStore.getState().setSelectedTupletNumberDisplay("ratio");
    expect(
      Object.values(
        useMusicStore.getState().orchestralDocument!.tuplets!.tuplets
      )[0]!.numberDisplay
    ).toBe("ratio");

    useMusicStore.getState().applyTupletCommand("remove");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.tuplets?.tuplets ?? {}
      )
    ).toHaveLength(0);
  });
});
