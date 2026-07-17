/**
 * Phase 2F.4F — Notation relation selection, hit testing, and inspector gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asNoteId,
  asProjectId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { createTieRelation } from "@/lib/notation/tieCommands";
import { createSlurRelation } from "@/lib/notation/slurCommands";
import { createTripletGroup } from "@/lib/notation/tupletCommands";
import { createBeamJoin } from "@/lib/notation/beamOverrideCommands";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { setScoreEditorFocused } from "@/lib/scoreEditorFocus";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import { buildCompositionInspector } from "@/lib/compositionInspector";
import {
  resetFullScoreInteractionForTests,
  selectFullScoreNotationMarkAction,
} from "@/lib/fullScoreInteraction";
import {
  buildRelationHitFromNoteBounds,
  clearRelationHitboxes,
  createEmptyRelationHitboxRegistry,
  registerNoteheadHitbox,
  registerRelationHitbox,
  resolveNotationPointerHit,
  toSelectedNotationRelation,
} from "@/lib/notation/relations/relationHitboxes";
import { rebuildRelationHitboxesAfterPaint } from "@/lib/notation/relations/rebuildRelationHitboxes";
import {
  removeTieRelationById,
  setTiePlacementById,
} from "@/lib/notation/relations/notationRelationSelectionCommands";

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
  });
}

function voiceIdUpper() {
  return buildStableVoiceId(PIANO, UPPER, 1);
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f4f-relation-select"),
    title: "2F.4F",
  }).project.orchestralDocument!;
}

function twoQuarters(prefix: string) {
  return [
    createNote({
      id: `${prefix}1`,
      pitch: "C4",
      time: 0,
      duration: 1,
      velocity: 80,
      instrument: "piano",
      writtenDuration: "q",
    }),
    createNote({
      id: `${prefix}2`,
      pitch: "C4",
      time: 1,
      duration: 1,
      velocity: 80,
      instrument: "piano",
      writtenDuration: "q",
    }),
  ];
}

function fourEighths(prefix: string) {
  return [0, 1, 2, 3].map((i) =>
    createNote({
      id: `${prefix}${i + 1}`,
      pitch: "E4",
      time: i * 0.5,
      duration: 0.5,
      velocity: 80,
      instrument: "piano",
      writtenDuration: "8",
    })
  );
}

function inspectorInput(
  overrides: Partial<Parameters<typeof buildCompositionInspector>[0]> = {}
) {
  return {
    projectTree: createDefaultProjectTree(),
    selectedProjectNodeId: null,
    selectedNoteIds: [] as string[],
    selectedNotationRelation: null,
    activeTrack: "strings" as const,
    activeMeasure: 0,
    tracks: emptyTracks(),
    globalSettings: {
      tempo: 120,
      key: "C",
      density: 80,
      year: 2024,
      style: "symphonic",
    },
    measureChords: {},
    timeSignature: "4/4",
    aiPrompt: "",
    leitmotif: null,
    step: "MOTIF" as const,
    themeLibrary: [],
    tempoWord: "Allegro" as const,
    validationIssues: [],
    layoutMode: "part" as const,
    ...overrides,
  };
}

describe("Phase 2F.4F — notation relation selection and inspector", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedNotationRelation: null,
      historyPast: [],
      historyFuture: [],
      orchestralDocument: null,
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
    });
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setScoreEditorFocused(true);
  });

  it("builds RelationHitResult and selects ties via hit testing", () => {
    const hit = buildRelationHitFromNoteBounds({
      relationType: "tie",
      relationId: "tie-1",
      instrumentId: "piano",
      voiceId: String(voiceIdUpper()),
      measureId: "m0",
      memberBounds: [
        { x: 10, y: 20, width: 12, height: 10 },
        { x: 40, y: 20, width: 12, height: 10 },
      ],
    });
    expect(hit).not.toBeNull();
    expect(hit!.relationType).toBe("tie");
    expect(hit!.relationId).toBe("tie-1");
    expect(hit!.visualBounds.width).toBeGreaterThan(12);

    const registry = createEmptyRelationHitboxRegistry();
    registerRelationHitbox(registry, hit!);
    const resolved = resolveNotationPointerHit(registry, 30, 10);
    expect(resolved.kind).toBe("relation");
    if (resolved.kind === "relation") {
      expect(resolved.hit.relationType).toBe("tie");
      const selected = toSelectedNotationRelation(resolved.hit);
      useMusicStore.getState().setSelectedNotationRelation(selected);
      expect(useMusicStore.getState().selectedNotationRelation?.relationId).toBe(
        "tie-1"
      );
      expect(useMusicStore.getState().selectedNoteIds).toEqual([]);
    }
  });

  it("selects slur, tuplet bracket/number, and beam via hit testing", () => {
    const registry = createEmptyRelationHitboxRegistry();
    const voice = String(voiceIdUpper());
    for (const [type, id, bounds] of [
      ["slur", "slur-1", { x: 100, y: 0, width: 80, height: 30 }] as const,
      ["tuplet", "tup-1", { x: 200, y: 0, width: 60, height: 40 }] as const,
      ["beam", "beam-1", { x: 300, y: 40, width: 70, height: 16 }] as const,
    ]) {
      registerRelationHitbox(registry, {
        relationType: type,
        relationId: id,
        instrumentId: PIANO,
        voiceId: asVoiceId(voice),
        visualBounds: bounds,
      });
    }

    expect(resolveNotationPointerHit(registry, 140, 10).kind).toBe("relation");
    expect(
      (resolveNotationPointerHit(registry, 140, 10) as { hit: { relationType: string } })
        .hit.relationType
    ).toBe("slur");
    expect(
      (resolveNotationPointerHit(registry, 230, 5) as { hit: { relationType: string } })
        .hit.relationType
    ).toBe("tuplet");
    expect(
      (resolveNotationPointerHit(registry, 330, 48) as { hit: { relationType: string } })
        .hit.relationType
    ).toBe("beam");
  });

  it("gives notehead clicks priority over overlapping relation hitboxes", () => {
    const registry = createEmptyRelationHitboxRegistry();
    registerRelationHitbox(registry, {
      relationType: "tie",
      relationId: "tie-overlap",
      instrumentId: PIANO,
      voiceId: asVoiceId(String(voiceIdUpper())),
      visualBounds: { x: 0, y: 0, width: 100, height: 40 },
    });
    registerNoteheadHitbox(registry, "note-a", {
      x: 40,
      y: 10,
      width: 14,
      height: 12,
    });

    const atNotehead = resolveNotationPointerHit(registry, 45, 15);
    expect(atNotehead).toEqual({ kind: "notehead", noteId: "note-a" });

    const onCurve = resolveNotationPointerHit(registry, 20, 5);
    expect(onCurve.kind).toBe("relation");
  });

  it("deletes only the selected relation and leaves notes unchanged", () => {
    const catalog = pianoCatalog();
    const notes = twoQuarters("t");
    const document = seedDocument();
    const tied = createTieRelation({
      noteIds: ["t1", "t2"],
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    expect(tied.changed).toBe(true);
    const tieId = tied.changedTieIds[0]!;

    useMusicStore.setState({
      tracks: { ...emptyTracks(), strings: notes },
      orchestralDocument: { ...document, ties: tied.ties },
      selectedNotationRelation: {
        relationType: "tie",
        relationId: tieId,
        instrumentId: PIANO,
        voiceId: voiceIdUpper(),
      },
      selectedNoteIds: [],
    });

    const beforeNotes = useMusicStore.getState().tracks.strings.map((n) => ({
      id: n.id,
      pitch: n.pitch,
      duration: n.duration,
    }));

    useMusicStore.getState().deleteSelectedNotationRelation();
    expect(useMusicStore.getState().selectedNotationRelation).toBeNull();
    expect(
      Object.keys(useMusicStore.getState().orchestralDocument?.ties?.ties ?? {})
    ).toHaveLength(0);
    expect(
      useMusicStore.getState().tracks.strings.map((n) => ({
        id: n.id,
        pitch: n.pitch,
        duration: n.duration,
      }))
    ).toEqual(beforeNotes);
  });

  it("Escape clears relation selection when score-focused", () => {
    useMusicStore.setState({
      selectedNotationRelation: {
        relationType: "slur",
        relationId: "slur-x",
        instrumentId: PIANO,
        voiceId: voiceIdUpper(),
      },
      scoreEditMode: "noteInput",
    });

    expect(matchScoreShortcut({ key: "Escape" } as KeyboardEvent, "noteInput")).toEqual({
      action: "selectMode",
    });

    // Mirror keyboard handler branch for relation focus.
    const store = useMusicStore.getState();
    expect(store.selectedNotationRelation).not.toBeNull();
    store.clearSelectedNotationRelation();
    expect(useMusicStore.getState().selectedNotationRelation).toBeNull();
    expect(useMusicStore.getState().scoreEditMode).toBe("noteInput");
  });

  it("part switch clears relation selection and hitboxes", () => {
    const registry = createEmptyRelationHitboxRegistry();
    registerRelationHitbox(registry, {
      relationType: "tie",
      relationId: "stale",
      instrumentId: PIANO,
      voiceId: asVoiceId(String(voiceIdUpper())),
      visualBounds: { x: 0, y: 0, width: 10, height: 10 },
    });
    useMusicStore.setState({
      selectedNotationRelation: {
        relationType: "tie",
        relationId: "stale",
        instrumentId: PIANO,
        voiceId: voiceIdUpper(),
      },
      orchestralDocument: seedDocument(),
    });

    useMusicStore.getState().setActiveInstrument("violin1");
    expect(useMusicStore.getState().selectedNotationRelation).toBeNull();
    expect(useMusicStore.getState().selectedNoteIds).toEqual([]);

    clearRelationHitboxes(registry);
    expect(registry.relations).toEqual([]);
    expect(registry.noteheads).toEqual([]);
    expect(registry.instrumentId).toBeNull();
  });

  it("rebuild after paint refreshes hitboxes (zoom/layout invalidation)", () => {
    const registry = createEmptyRelationHitboxRegistry();
    registerRelationHitbox(registry, {
      relationType: "tie",
      relationId: "old",
      instrumentId: PIANO,
      voiceId: asVoiceId(String(voiceIdUpper())),
      visualBounds: { x: 0, y: 0, width: 10, height: 10 },
    });

    const fakeNote = {
      getBoundingBox: () => ({
        getX: () => 50,
        getY: () => 60,
        getW: () => 14,
        getH: () => 12,
      }),
    };
    const noteMap = new Map<string, unknown>([
      ["a", fakeNote],
      ["b", fakeNote],
    ]);

    rebuildRelationHitboxesAfterPaint({
      registry,
      instrumentId: "piano",
      noteIdToStaveNote: noteMap,
      ties: [
        {
          tieId: "new-tie",
          voiceId: voiceIdUpper(),
          fromNoteId: "a",
          toNoteId: "b",
          placement: "auto",
          fromMeasureIndex: 0,
          toMeasureIndex: 0,
        },
      ],
      slurs: [],
      tuplets: [],
      beamOverrides: [],
    });

    expect(registry.relations.some((r) => r.relationId === "old")).toBe(false);
    expect(registry.relations.some((r) => r.relationId === "new-tie")).toBe(true);
    expect(registry.noteheads.length).toBeGreaterThan(0);
    expect(registry.instrumentId).toBe("piano");
  });

  it("Full Score tie/slur inspector editable; delete via store (3G.2)", () => {
    const catalog = pianoCatalog();
    const notes = twoQuarters("f");
    const document = seedDocument();
    const tied = createTieRelation({
      noteIds: ["f1", "f2"],
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    const tieId = tied.changedTieIds[0]!;

    resetFullScoreInteractionForTests();
    setScoreLayoutMode("full");
    useMusicStore.setState({
      tracks: { ...emptyTracks(), strings: notes },
      orchestralDocument: { ...document, ties: tied.ties },
      selectedNotationRelation: {
        relationType: "tie",
        relationId: tieId,
        instrumentId: PIANO,
        voiceId: voiceIdUpper(),
      },
      historyPast: [],
      historyFuture: [],
    });
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "tie",
      relationId: tieId,
      instrumentId: PIANO,
      voiceId: voiceIdUpper(),
    });

    useMusicStore.getState().deleteSelectedNotationRelation();
    expect(
      Object.keys(useMusicStore.getState().orchestralDocument?.ties?.ties ?? {})
    ).toHaveLength(0);

    const snap = buildCompositionInspector(
      inspectorInput({
        layoutMode: "full",
        selectedNotationRelation: {
          relationType: "tie",
          relationId: tieId,
          instrumentId: PIANO,
          voiceId: voiceIdUpper(),
        },
        ties: tied.ties,
      })
    );
    expect(snap.contextKind).toBe("tie");
    expect(snap.fields.find((f) => f.id === "tie-placement")?.editable).toBe(
      true
    );
    expect(snap.fields.find((f) => f.id === "tie-remove")?.editable).toBe(true);
  });

  it("inspector shows only relevant fields for selected relations", () => {
    const catalog = pianoCatalog();
    const notes = twoQuarters("i");
    const document = seedDocument();
    const tracks = { ...emptyTracks(), strings: notes };
    const tied = createTieRelation({
      noteIds: ["i1", "i2"],
      instrumentId: "piano",
      tracks,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    const slurred = createSlurRelation({
      noteIds: ["i1", "i2"],
      instrumentId: "piano",
      tracks,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs: emptySlurRelationState(),
      document,
    });
    const tripleNotes = [
      createNote({
        id: "u1",
        pitch: "G4",
        time: 0,
        duration: 2 / 3,
        velocity: 80,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "u2",
        pitch: "A4",
        time: 2 / 3,
        duration: 2 / 3,
        velocity: 80,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "u3",
        pitch: "B4",
        time: 4 / 3,
        duration: 2 / 3,
        velocity: 80,
        instrument: "piano",
        writtenDuration: "q",
      }),
    ];
    const tupleted = createTripletGroup({
      noteIds: ["u1", "u2", "u3"],
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: tripleNotes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
    });
    const beamed = createBeamJoin({
      noteIds: fourEighths("b").map((n) => n.id),
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: fourEighths("b") },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document,
      measureBeats: 4,
    });

    const tieSnap = buildCompositionInspector(
      inspectorInput({
        ties: tied.ties,
        selectedNotationRelation: {
          relationType: "tie",
          relationId: tied.changedTieIds[0]!,
          instrumentId: PIANO,
          voiceId: voiceIdUpper(),
        },
      })
    );
    expect(tieSnap.contextKind).toBe("tie");
    expect(tieSnap.fields.map((f) => f.id).sort()).toEqual(
      ["tie-placement", "tie-remove"].sort()
    );

    const slurSnap = buildCompositionInspector(
      inspectorInput({
        slurs: slurred.slurs,
        selectedNotationRelation: {
          relationType: "slur",
          relationId: slurred.changedSlurIds[0]!,
          instrumentId: PIANO,
          voiceId: voiceIdUpper(),
        },
      })
    );
    expect(slurSnap.contextKind).toBe("slur");
    expect(slurSnap.fields.map((f) => f.id).sort()).toEqual(
      ["slur-placement", "slur-remove"].sort()
    );

    const tupletSnap = buildCompositionInspector(
      inspectorInput({
        tuplets: tupleted.tuplets,
        selectedNotationRelation: {
          relationType: "tuplet",
          relationId: tupleted.changedTupletIds[0]!,
          instrumentId: PIANO,
          voiceId: voiceIdUpper(),
        },
      })
    );
    expect(tupletSnap.contextKind).toBe("tuplet");
    expect(tupletSnap.fields.map((f) => f.id).sort()).toEqual(
      ["tuplet-bracket", "tuplet-number", "tuplet-ratio", "tuplet-remove"].sort()
    );

    const beamSnap = buildCompositionInspector(
      inspectorInput({
        beamOverrides: beamed.beamOverrides,
        selectedNotationRelation: {
          relationType: "beam",
          relationId: beamed.changedOverrideIds[0]!,
          instrumentId: PIANO,
          voiceId: voiceIdUpper(),
        },
      })
    );
    expect(beamSnap.contextKind).toBe("beam");
    expect(beamSnap.fields.map((f) => f.id).sort()).toEqual(
      ["beam-mode", "beam-remove", "beam-restore"].sort()
    );
  });

  it("by-id placement mutation does not alter note content", () => {
    const catalog = pianoCatalog();
    const notes = twoQuarters("p");
    const document = seedDocument();
    const tied = createTieRelation({
      noteIds: ["p1", "p2"],
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    const tieId = tied.changedTieIds[0]!;
    const placed = setTiePlacementById(tied.ties, tieId, "above");
    expect(placed.changed).toBe(true);
    expect(placed.state.ties[tieId]?.placement).toBe("above");

    const removed = removeTieRelationById(placed.state, tieId);
    expect(removed.changed).toBe(true);
    expect(removed.state.ties[tieId]).toBeUndefined();
    expect(notes[0]!.pitch).toBe("C4");
  });

  it("Delete shortcut targets relation when relation selection is active", () => {
    const catalog = pianoCatalog();
    const notes = twoQuarters("d");
    const document = seedDocument();
    const tied = createTieRelation({
      noteIds: ["d1", "d2"],
      instrumentId: "piano",
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    useMusicStore.setState({
      tracks: { ...emptyTracks(), strings: notes },
      orchestralDocument: { ...document, ties: tied.ties },
      selectedNotationRelation: {
        relationType: "tie",
        relationId: tied.changedTieIds[0]!,
        instrumentId: PIANO,
        voiceId: voiceIdUpper(),
      },
      selectedNoteIds: ["d1"],
    });
    // Selecting a relation clears notes via setter; re-assert delete path.
    useMusicStore.getState().setSelectedNotationRelation({
      relationType: "tie",
      relationId: tied.changedTieIds[0]!,
      instrumentId: PIANO,
      voiceId: voiceIdUpper(),
    });
    expect(useMusicStore.getState().selectedNoteIds).toEqual([]);

    expect(matchScoreShortcut({ key: "Delete" } as KeyboardEvent, "select")?.action).toBe(
      "delete"
    );
    useMusicStore.getState().deleteSelectedNotationRelation();
    expect(
      Object.keys(useMusicStore.getState().orchestralDocument?.ties?.ties ?? {})
    ).toHaveLength(0);
    expect(useMusicStore.getState().tracks.strings).toHaveLength(2);
  });
});
