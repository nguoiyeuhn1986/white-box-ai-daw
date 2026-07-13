/**
 * Phase 2F.4B — Explicit tie editing and rendering gate.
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
  emptyTieRelationState,
  type TieRelation,
} from "@/types/notationTie";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import {
  createTieRelation,
  removeTieRelationsForNotes,
  setTiePlacementForNotes,
} from "@/lib/notation/tieCommands";
import { listTieCommands } from "@/lib/notation/tieCommandPolicy";
import { segmentTieForMountedNotes } from "@/lib/notation/tieRender";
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

function seedPianoDocument(_noteIds: string[]) {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f4b-tie"),
    title: "2F.4B",
  });
  return migrated.project.orchestralDocument!;
}

describe("Phase 2F.4B — explicit tie editing and rendering", () => {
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

  it("creates a valid same-measure tie without mutating note content", () => {
    const catalog = pianoCatalog();
    const n1 = createNote({
      id: "t1",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    const n2 = createNote({
      id: "t2",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      writtenDuration: "q",
    });
    const tracks = emptyTracks();
    tracks.strings.push(n1, n2);
    const document = seedPianoDocument(["t1", "t2"]);
    const frozenTracks = freezeDeep(structuredClone(tracks));
    const frozenRouting = freezeDeep(structuredClone(document.noteRouting));

    const result = createTieRelation({
      noteIds: ["t2", "t1"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });

    expect(result.changed).toBe(true);
    expect(result.diagnostics).toEqual([]);
    const tie = Object.values(result.ties.ties)[0]!;
    expect(String(tie.fromNoteId)).toBe("t1");
    expect(String(tie.toNoteId)).toBe("t2");
    expect(tie.origin).toBe("explicit");
    expect(tie.placement).toBe("auto");
    expect(tracks).toEqual(frozenTracks);
    expect(document.noteRouting).toEqual(frozenRouting);
    expect(n1.duration).toBe(1);
    expect(n2.duration).toBe(1);
  });

  it("creates a valid cross-bar tie", () => {
    const catalog = pianoCatalog();
    const n1 = createNote({
      id: "xb1",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 3,
      instrument: "piano",
    });
    const n2 = createNote({
      id: "xb2",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 4,
      instrument: "piano",
    });
    const tracks = emptyTracks();
    tracks.strings.push(n1, n2);
    const document = seedPianoDocument(["xb1", "xb2"]);

    const ok = createTieRelation({
      noteIds: ["xb1", "xb2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    expect(ok.changed).toBe(true);
    expect(ok.diagnostics.some((d) => d.code === "TIE_TIME_NOT_CONTIGUOUS")).toBe(
      false
    );
    const tie = Object.values(ok.ties.ties)[0]!;
    expect(String(tie.fromNoteId)).toBe("xb1");
    expect(String(tie.toNoteId)).toBe("xb2");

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
      ties: ok.ties,
      document,
    });
    expect(plan.ties).toHaveLength(1);
    expect(plan.ties[0]!.fromMeasureIndex).toBe(0);
    expect(plan.ties[0]!.toMeasureIndex).toBe(1);
  });

  it("segments cross-system ties into start/end fragments", () => {
    const tie: TieRelation = {
      relation: "tie",
      id: "tie-frag" as never,
      instrumentId: PIANO,
      voiceId: asVoiceId("v1"),
      fromNoteId: asNoteId("a"),
      toNoteId: asNoteId("b"),
      placement: "auto",
      origin: "explicit",
    };

    const startOnly = segmentTieForMountedNotes(tie, new Set(["a"]));
    expect(startOnly.fragment?.kind).toBe("start");
    expect(startOnly.diagnostic).toBeNull();

    const endOnly = segmentTieForMountedNotes(tie, new Set(["b"]));
    expect(endOnly.fragment?.kind).toBe("end");

    const none = segmentTieForMountedNotes(tie, new Set());
    expect(none.fragment).toBeNull();
    expect(none.diagnostic?.code).toBe("TIE_RENDER_ENDPOINT_UNAVAILABLE");

    const full = segmentTieForMountedNotes(tie, new Set(["a", "b"]));
    expect(full.fragment?.kind).toBe("full");
  });

  it("rejects different pitch", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "p1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "p2",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = seedPianoDocument(["p1", "p2"]);
    const result = createTieRelation({
      noteIds: ["p1", "p2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(result.diagnostics.some((d) => d.code === "TIE_PITCH_MISMATCH")).toBe(
      true
    );
  });

  it("rejects different voice", () => {
    const catalog = pianoCatalog();
    const v1 = voiceIdUpper(1);
    const v2 = voiceIdUpper(2);
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "vA",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "vB",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = seedPianoDocument(["vA", "vB"]);
    const voiceRouting = {
      assignments: {
        vA: { noteId: asNoteId("vA"), voiceId: v1, origin: "explicit" as const },
        vB: { noteId: asNoteId("vB"), voiceId: v2, origin: "explicit" as const },
      },
    };
    // Ensure voice 2 exists in catalog
    const voices = [
      ...catalog.voices,
      {
        id: v2,
        instrumentId: PIANO,
        homeStaffId: UPPER,
        ordinal: 2 as const,
        stemPolicy: "auto" as const,
        enabled: true,
      },
    ];
    const result = createTieRelation({
      noteIds: ["vA", "vB"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting,
      voiceDefinitions: voices,
      ties: emptyTieRelationState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(result.diagnostics.some((d) => d.code === "TIE_VOICE_MISMATCH")).toBe(
      true
    );
  });

  it("rejects non-contiguous onsets", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "g1",
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "g2",
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 2,
        instrument: "piano",
      })
    );
    const document = seedPianoDocument(["g1", "g2"]);
    const result = createTieRelation({
      noteIds: ["g1", "g2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "TIE_TIME_NOT_CONTIGUOUS")
    ).toBe(true);
  });

  it("allows cross-staff display with the same voice", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    const n1 = createNote({
      id: "cs1",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const n2 = createNote({
      id: "cs2",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
    });
    tracks.strings.push(n1, n2);
    const document = seedPianoDocument(["cs1", "cs2"]);
    const voiceId = voiceIdUpper(1);
    document.crossStaffPlacements = {
      placements: {
        cs2: {
          noteId: asNoteId("cs2"),
          voiceId,
          homeStaffId: UPPER,
          displayStaffId: LOWER,
          origin: "explicit",
        },
      },
    };
    const result = createTieRelation({
      noteIds: ["cs1", "cs2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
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
      crossStaffPlacements: document.crossStaffPlacements,
      ties: result.ties,
      document,
    });
    expect(plan.ties).toHaveLength(1);
    expect(plan.ties[0]!.fromNoteId).toBe("cs1");
    expect(plan.ties[0]!.toNoteId).toBe("cs2");
  });

  it("sets explicit placement and removes ties", () => {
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
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = seedPianoDocument(["pl1", "pl2"]);
    const created = createTieRelation({
      noteIds: ["pl1", "pl2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    const placed = setTiePlacementForNotes({
      noteIds: ["pl1"],
      ties: created.ties,
      placement: "above",
    });
    expect(placed.changed).toBe(true);
    expect(Object.values(placed.ties.ties)[0]!.placement).toBe("above");

    const removed = removeTieRelationsForNotes({
      noteIds: ["pl2"],
      ties: placed.ties,
    });
    expect(removed.changed).toBe(true);
    expect(Object.keys(removed.ties.ties)).toHaveLength(0);
  });

  it("does not automatically create ties during preparation", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "auto1",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "auto2",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = seedPianoDocument(["auto1", "auto2"]);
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
    expect(plan.ties).toEqual([]);

    const prepareSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/preparePartMeasureVoices.ts"),
      "utf8"
    );
    expect(prepareSource).not.toMatch(/infer.*tie|auto.*tie|Beam\.generate/i);
    expect(prepareSource).toContain("never inferred");
  });

  it("store applyTieCommand is one history transaction and shortcuts match", () => {
    const migrated = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: EMPTY_SCORE_EVENTS,
      timeSignature: "4/4",
      projectId: asProjectId("2f4b-store"),
    });
    const document = migrated.project.orchestralDocument!;
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "s1",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "s2",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    useMusicStore.setState({
      tracks,
      orchestralDocument: document,
      selectedNoteIds: ["s1", "s2"],
      activeInstrument: "piano",
      activeTrack: "strings",
      historyPast: [],
      historyFuture: [],
    });

    useMusicStore.getState().applyTieCommand("create");
    expect(
      Object.keys(useMusicStore.getState().orchestralDocument?.ties?.ties ?? {})
    ).toHaveLength(1);
    expect(useMusicStore.getState().historyPast).toHaveLength(1);
    expect(tracks.strings[0]!.duration).toBe(1);

    useMusicStore.getState().setSelectedTiePlacement("below");
    expect(
      Object.values(useMusicStore.getState().orchestralDocument!.ties!.ties)[0]!
        .placement
    ).toBe("below");

    useMusicStore.getState().applyTieCommand("remove");
    expect(
      Object.keys(useMusicStore.getState().orchestralDocument?.ties?.ties ?? {})
    ).toHaveLength(0);

    const createEvent = {
      key: "t",
      ctrlKey: true,
      metaKey: false,
      altKey: true,
      shiftKey: false,
      code: "KeyT",
    } as KeyboardEvent;
    expect(matchScoreShortcut(createEvent, "select")?.action).toBe("createTie");
    const removeEvent = {
      key: "t",
      ctrlKey: true,
      metaKey: false,
      altKey: true,
      shiftKey: true,
      code: "KeyT",
    } as KeyboardEvent;
    expect(matchScoreShortcut(removeEvent, "select")?.action).toBe("removeTie");
    expect(listTieCommands().map((c) => c.kind)).toEqual(["create", "remove"]);
  });

  it("rejects selections that are not exactly two notes", () => {
    const catalog = pianoCatalog();
    const document = seedPianoDocument([]);
    const result = createTieRelation({
      noteIds: ["only-one"],
      instrumentId: "piano",
      tracks: emptyTracks(),
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "TIE_REQUIRES_TWO_NOTES")
    ).toBe(true);
  });
});
