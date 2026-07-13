/**
 * Phase 2F.4C — Explicit slur editing and rendering gate.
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
  emptySlurRelationState,
  type SlurRelation,
} from "@/types/notationSlur";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import {
  createSlurRelation,
  removeSlurRelationsForNotes,
  setSlurPlacementForNotes,
} from "@/lib/notation/slurCommands";
import { createTieRelation } from "@/lib/notation/tieCommands";
import { listSlurCommands } from "@/lib/notation/slurCommandPolicy";
import { segmentSlurForMountedNotes } from "@/lib/notation/slurRender";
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
    projectId: asProjectId("2f4c-slur"),
    title: "2F.4C",
  }).project.orchestralDocument!;
}

describe("Phase 2F.4C — explicit slur editing and rendering", () => {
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

  it("creates a two-note slur with different pitches without changing duration", () => {
    const catalog = pianoCatalog();
    const n1 = createNote({
      id: "s1",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const n2 = createNote({
      id: "s2",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
    });
    const tracks = emptyTracks();
    tracks.strings.push(n1, n2);
    const document = seedDocument();
    const frozen = freezeDeep(structuredClone(tracks));

    const result = createSlurRelation({
      noteIds: ["s2", "s1"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs: emptySlurRelationState(),
      document,
    });

    expect(result.changed).toBe(true);
    const slur = Object.values(result.slurs.slurs)[0]!;
    expect(slur.relation).toBe("slur");
    expect(String(slur.startNoteId)).toBe("s1");
    expect(String(slur.endNoteId)).toBe("s2");
    expect(tracks).toEqual(frozen);
    expect(n1.duration).toBe(1);
    expect(n2.duration).toBe(1);
  });

  it("creates a multi-note phrase slur using only start/end as canonical", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "p1",
        pitch: "C4",
        duration: 0.5,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "p2",
        pitch: "D4",
        duration: 0.5,
        velocity: 80,
        time: 0.5,
        instrument: "piano",
      }),
      createNote({
        id: "p3",
        pitch: "E4",
        duration: 0.5,
        velocity: 80,
        time: 1,
        instrument: "piano",
      }),
      createNote({
        id: "p4",
        pitch: "G4",
        duration: 0.5,
        velocity: 80,
        time: 1.5,
        instrument: "piano",
      })
    );
    const document = seedDocument();
    const result = createSlurRelation({
      noteIds: ["p1", "p2", "p3", "p4"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs: emptySlurRelationState(),
      document,
    });
    expect(result.changed).toBe(true);
    const slur = Object.values(result.slurs.slurs)[0]!;
    expect(String(slur.startNoteId)).toBe("p1");
    expect(String(slur.endNoteId)).toBe("p4");
    expect(Object.keys(slur)).not.toContain("noteIds");
  });

  it("creates a cross-bar slur and prepares measure span", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "xb1",
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 3,
        instrument: "piano",
      }),
      createNote({
        id: "xb2",
        pitch: "B4",
        duration: 1,
        velocity: 80,
        time: 4,
        instrument: "piano",
      })
    );
    const document = seedDocument();
    const result = createSlurRelation({
      noteIds: ["xb1", "xb2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs: emptySlurRelationState(),
      document,
    });
    expect(result.changed).toBe(true);

    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "piano",
      orchestralDocument: document,
    });
    const plan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: layout,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs: result.slurs,
      document,
    });
    expect(plan.slurs).toHaveLength(1);
    expect(plan.slurs[0]!.startMeasureIndex).toBe(0);
    expect(plan.slurs[0]!.endMeasureIndex).toBe(1);
  });

  it("segments cross-system slur fragments", () => {
    const slur: SlurRelation = {
      relation: "slur",
      id: "slur-frag" as never,
      instrumentId: PIANO,
      voiceId: asVoiceId("v1"),
      startNoteId: asNoteId("a"),
      endNoteId: asNoteId("b"),
      placement: "auto",
      origin: "explicit",
    };
    expect(segmentSlurForMountedNotes(slur, new Set(["a"])).fragment?.kind).toBe(
      "start"
    );
    expect(segmentSlurForMountedNotes(slur, new Set(["b"])).fragment?.kind).toBe(
      "end"
    );
    expect(segmentSlurForMountedNotes(slur, new Set(["a", "b"])).fragment?.kind).toBe(
      "full"
    );
    expect(
      segmentSlurForMountedNotes(slur, new Set()).diagnostic?.code
    ).toBe("SLUR_RENDER_FRAGMENT_UNAVAILABLE");
  });

  it("rejects different voices and allows different pitches", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "v1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "v2",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = seedDocument();
    const sameVoice = createSlurRelation({
      noteIds: ["v1", "v2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs: emptySlurRelationState(),
      document,
    });
    expect(sameVoice.changed).toBe(true);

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
    const mismatch = createSlurRelation({
      noteIds: ["v1", "v2"],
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
        },
      },
      voiceDefinitions: voices,
      slurs: emptySlurRelationState(),
      document,
    });
    expect(mismatch.changed).toBe(false);
    expect(
      mismatch.diagnostics.some((d) => d.code === "SLUR_VOICE_MISMATCH")
    ).toBe(true);
  });

  it("sets placement above/below and removes slur", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "pl1",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "pl2",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = seedDocument();
    const created = createSlurRelation({
      noteIds: ["pl1", "pl2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs: emptySlurRelationState(),
      document,
    });
    const above = setSlurPlacementForNotes({
      noteIds: ["pl1"],
      slurs: created.slurs,
      placement: "above",
    });
    expect(Object.values(above.slurs.slurs)[0]!.placement).toBe("above");
    const below = setSlurPlacementForNotes({
      noteIds: ["pl1"],
      slurs: above.slurs,
      placement: "below",
    });
    expect(Object.values(below.slurs.slurs)[0]!.placement).toBe("below");
    const removed = removeSlurRelationsForNotes({
      noteIds: ["pl2"],
      slurs: below.slurs,
    });
    expect(Object.keys(removed.slurs.slurs)).toHaveLength(0);
  });

  it("keeps ties independent from slurs", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "i1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "i2",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      }),
      createNote({
        id: "i3",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 2,
        instrument: "piano",
      })
    );
    const document = seedDocument();
    const tie = createTieRelation({
      noteIds: ["i1", "i2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    const slur = createSlurRelation({
      noteIds: ["i2", "i3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs: emptySlurRelationState(),
      document,
    });
    expect(tie.changed).toBe(true);
    expect(slur.changed).toBe(true);
    expect(Object.keys(tie.ties.ties)).toHaveLength(1);
    expect(Object.keys(slur.slurs.slurs)).toHaveLength(1);
    expect(Object.values(tie.ties.ties)[0]!.relation).toBe("tie");
    expect(Object.values(slur.slurs.slurs)[0]!.relation).toBe("slur");
  });

  it("does not automatically create slurs during preparation", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "a1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "a2",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = seedDocument();
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "piano",
      orchestralDocument: document,
    });
    const plan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: layout,
      noteRouting: document.noteRouting ?? emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      document,
    });
    expect(plan.slurs).toEqual([]);
    const source = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/preparePartMeasureVoices.ts"),
      "utf8"
    );
    expect(source).toContain("Explicit slurs only — never inferred");
  });

  it("store applySlurCommand and shortcuts work", () => {
    const document = seedDocument();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "st1",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "st2",
        pitch: "D5",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["st1", "st2"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });

    useMusicStore.getState().applySlurCommand("create");
    expect(
      Object.keys(useMusicStore.getState().orchestralDocument?.slurs?.slurs ?? {})
    ).toHaveLength(1);
    useMusicStore.getState().setSelectedSlurPlacement("above");
    expect(
      Object.values(useMusicStore.getState().orchestralDocument!.slurs!.slurs)[0]!
        .placement
    ).toBe("above");
    useMusicStore.getState().applySlurCommand("remove");
    expect(
      Object.keys(useMusicStore.getState().orchestralDocument?.slurs?.slurs ?? {})
    ).toHaveLength(0);

    expect(
      matchScoreShortcut(
        {
          key: "s",
          ctrlKey: true,
          metaKey: false,
          altKey: true,
          shiftKey: false,
          code: "KeyS",
        } as KeyboardEvent,
        "select"
      )?.action
    ).toBe("createSlur");
    expect(listSlurCommands().map((c) => c.kind)).toEqual(["create", "remove"]);
  });

  it("rejects selections shorter than two notes", () => {
    const catalog = pianoCatalog();
    const document = seedDocument();
    const result = createSlurRelation({
      noteIds: ["only"],
      instrumentId: "piano",
      tracks: emptyTracks(),
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs: emptySlurRelationState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "SLUR_REQUIRES_NOTE_RANGE")
    ).toBe(true);
  });
});
