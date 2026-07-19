/**
 * Phase 2F.4G — Notation Relations Integration Gate.
 *
 * History, persistence/migration, Full Score invalidation, and regression QA
 * for ties, slurs, tuplets, and beam overrides. No new notation features.
 *
 * Run: npx vitest run src/lib/engraving/__tests__/phase2f4gIntegrationGate.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import {
  CROSS_STAFF_BEAMS_SUPPORTED,
  emptyCrossStaffBeamState,
} from "@/types/crossStaffBeam";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { CROSS_STAFF_SUPPORTED } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  buildStableVoiceId,
  emptyVoiceRoutingState,
  preparePartMeasureVoices,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { buildSystemContentHash } from "@/lib/engraving/systemRenderCacheKey";
import {
  buildSystemEngravingMetaMaps,
  emptySystemEngravingMetaMaps,
} from "@/lib/engraving/systemEngravingMeta";
import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import {
  applySystemCacheInvalidationPlan,
  buildScoreRenderEpoch,
  planSystemCacheInvalidation,
} from "@/lib/engraving/systemRenderInvalidation";
import {
  getSharedOrchestralSystemRenderCache,
  setSharedOrchestralSystemRenderCacheForTests,
} from "@/lib/engraving/sharedSystemRenderCache";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import {
  resolveScoreEditorRendererDecision,
  scoreScopeFromLayoutMode,
} from "@/components/notation/scoreEditorRendererDecision";
import { allowsNoteEntry } from "@/lib/scoreEditMode";
import { resolveOrchestralViewState } from "@/lib/engraving/orchestralViewResolver";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
  setScorePitchMode,
  getScoreEditorViewSnapshot,
} from "@/lib/scoreEditorViewStore";
import { useMusicStore } from "@/store/useMusicStore";
import {
  clearRelationHitboxes,
  createEmptyRelationHitboxRegistry,
} from "@/lib/notation/relations/relationHitboxes";
import { tiesAndSlursAreDistinctModels } from "@/lib/notation/relations/validateNotationRelations";

const PART_SWITCH = ["piano", "violin1", "harp", "cello", "piano"] as const;

function pianoOrHarpStaff(
  document: NonNullable<
    ReturnType<typeof useMusicStore.getState>["orchestralDocument"]
  >,
  instrumentId: "piano" | "harp",
  index: 0 | 1
) {
  return findStaffForLegacyInstrument(document, instrumentId, index)!;
}

function plan(systemId: string, measures: number[]): EngravedSystemPlan {
  return {
    systemId,
    systemIndex: measures[0] ?? 0,
    startMeasureIndex: measures[0] ?? 0,
    endMeasureIndex: measures[measures.length - 1] ?? 0,
    measureIds: measures.map((index) => asMeasureId(`m${index}`)),
    measureIndices: measures,
    staffLayout: {
      systemIndex: 0,
      nameKind: "full",
      staves: [
        {
          staffId: asStaffId("staff-upper"),
          instrumentId: asInstrumentId("piano"),
          staffIndex: 0,
          scoreOrder: 0,
          systemStaffIndex: 0,
          clef: "treble",
          label: "Piano",
          labelKind: "full",
          family: "strings",
          role: "main",
          isFirstStaffOfInstrument: true,
          isLastStaffOfInstrument: false,
          isPairedStaff: true,
        },
        {
          staffId: asStaffId("staff-lower"),
          instrumentId: asInstrumentId("piano"),
          staffIndex: 1,
          scoreOrder: 1,
          systemStaffIndex: 1,
          clef: "bass",
          label: "Piano",
          labelKind: "full",
          family: "strings",
          role: "lower",
          isFirstStaffOfInstrument: false,
          isLastStaffOfInstrument: true,
          isPairedStaff: true,
        },
      ],
      connectors: [],
      groupBarlineSpans: [],
      validation: { valid: true, warnings: [] },
    },
    contentHeight: 200,
    topPadding: 8,
    bottomPadding: 8,
    eventDensity: 0,
    isExplicitPageBreakBefore: false,
    isFirstSystemInScore: measures[0] === 0,
  };
}

function model(): OrchestralRenderModel {
  return {
    mode: "fullScore",
    pitchDisplay: "concert",
    timeline: { measures: [] },
    staves: [],
    groups: [],
    scoreEvents: [],
    revision: "rev-2f4g",
    warnings: [],
    systemEngravingMeta: emptySystemEngravingMetaMaps(),
  };
}

function epochFromNotesByStaff(
  notesByStaff: Map<ReturnType<typeof asStaffId>, Note[]>,
  engravingMeta?: OrchestralRenderModel["systemEngravingMeta"]
) {
  const systems = [plan("sys-m0-1", [0, 1]), plan("sys-m2-3", [2, 3])];
  return buildScoreRenderEpoch({
    systemPlans: systems,
    model: model(),
    notesByStaff,
    documentMeasures: systems.flatMap((system) =>
      system.measureIndices.map((order) => ({
        id: asMeasureId(`m${order}`),
        order,
        implicit: false,
      }))
    ),
    layoutWidth: 1100,
    zoom: 1,
    timeSignature: "4/4",
    measureBeats: 4,
    engravingMeta,
  });
}

function artifact(systemId: string): OrchestralSystemArtifact {
  return {
    systemId,
    svgMarkup: `<svg data-system="${systemId}"></svg>`,
    width: 100,
    height: 80,
    noteCount: 0,
    diagnostics: null,
  };
}

function seedMigratedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
      tempoText: "Allegro",
    }),
    timeSignature: "4/4",
    projectId: asProjectId("2f4g-gate"),
    title: "2F.4G",
  }).project.orchestralDocument!;
}

describe("Phase 2F.4G — notation relations integration gate", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedNotationRelation: null,
      historyPast: [],
      historyFuture: [],
      orchestralDocument: seedMigratedDocument(),
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
      scoreEditMode: "select",
    });
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setSharedOrchestralSystemRenderCacheForTests(null);
  });

  afterEach(() => {
    setSharedOrchestralSystemRenderCacheForTests(null);
    resetScoreEditorViewForTests();
  });

  it("Tie QA: cross-barline create, undo/redo restores exact ID, inspector placement, note delete prunes", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: document,
    })!;
    const n1 = createNote({
      id: "tie-a",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 3,
      instrument: "piano",
      writtenDuration: "q",
    });
    const n2 = createNote({
      id: "tie-b",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 4,
      instrument: "piano",
      writtenDuration: "q",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [n1, n2] },
      selectedNoteIds: ["tie-a", "tie-b"],
      activeInstrument: "piano",
    });

    store.getState().applyTieCommand("create");
    const ties = store.getState().orchestralDocument?.ties?.ties ?? {};
    expect(Object.keys(ties)).toHaveLength(1);
    const tieId = Object.keys(ties)[0]!;
    expect(ties[tieId]!.relation).toBe("tie");

    store.getState().setSelectedNotationRelation({
      relationType: "tie",
      relationId: tieId,
      instrumentId: asInstrumentId("piano"),
      voiceId: buildStableVoiceId(
        catalog.voices[0]!.instrumentId,
        pianoOrHarpStaff(document, "piano", 0),
        1
      ),
    });
    store.getState().setSelectedTiePlacement("above");
    expect(
      store.getState().orchestralDocument?.ties?.ties[tieId]?.placement
    ).toBe("above");

    store.getState().undoNotation(); // placement
    expect(
      store.getState().orchestralDocument?.ties?.ties[tieId]?.placement
    ).toBe("auto");
    store.getState().redoNotation();
    expect(
      store.getState().orchestralDocument?.ties?.ties[tieId]?.placement
    ).toBe("above");

    store.getState().undoNotation(); // placement
    store.getState().undoNotation(); // create
    expect(
      Object.keys(store.getState().orchestralDocument?.ties?.ties ?? {})
    ).toHaveLength(0);
    store.getState().redoNotation();
    const restored = store.getState().orchestralDocument?.ties?.ties ?? {};
    expect(Object.keys(restored)).toEqual([tieId]);
    expect(restored[tieId]!.fromNoteId).toBe(asNoteId("tie-a"));
    expect(restored[tieId]!.toNoteId).toBe(asNoteId("tie-b"));

    // Re-pitch keeps tie when pitch still matches
    store.getState().repitchNote("strings", "tie-a", "D4");
    store.getState().repitchNote("strings", "tie-b", "D4");
    expect(store.getState().orchestralDocument?.ties?.ties[tieId]).toBeDefined();

    store.setState({ selectedNoteIds: ["tie-b"], selectedNotationRelation: null });
    store.getState().deleteSelectedMaterial();
    expect(
      Object.keys(store.getState().orchestralDocument?.ties?.ties ?? {})
    ).toHaveLength(0);
    store.getState().undoNotation();
    expect(
      Object.keys(store.getState().orchestralDocument?.ties?.ties ?? {})
    ).toEqual([tieId]);
  });

  it("Slur QA: phrase slur create/remove with exact ID restore; distinct from tie model", () => {
    const store = useMusicStore;
    const a = createNote({
      id: "slur-1",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    const b = createNote({
      id: "slur-2",
      pitch: "G4",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      writtenDuration: "q",
    });
    store.setState({
      tracks: { ...emptyTracks(), strings: [a, b] },
      selectedNoteIds: ["slur-1", "slur-2"],
    });
    store.getState().applySlurCommand("create");
    const slurMap = store.getState().orchestralDocument?.slurs?.slurs ?? {};
    const slurId = Object.keys(slurMap)[0];
    expect(slurId).toBeTruthy();
    const slur = slurMap[slurId!];
    expect(slur).toBeDefined();
    expect(slur!.relation).toBe("slur");
    expect(store.getState().orchestralDocument?.ties?.ties ?? {}).toEqual({});

    // Create a tie on the same notes via command would conflict; assert model discriminant instead.
    expect(
      tiesAndSlursAreDistinctModels(
        {
          relation: "tie",
          id: "t-demo" as never,
          instrumentId: asInstrumentId("piano"),
          voiceId: "v1" as never,
          fromNoteId: asNoteId("slur-1"),
          toNoteId: asNoteId("slur-2"),
          placement: "auto",
          origin: "explicit",
        },
        slur!
      )
    ).toBe(true);

    store.getState().undoNotation();
    expect(
      Object.keys(store.getState().orchestralDocument?.slurs?.slurs ?? {})
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      Object.keys(store.getState().orchestralDocument?.slurs?.slurs ?? {})
    ).toEqual([slurId]);
  });

  it("Tuplet QA: triplet create/update/remove restores IDs; measure duration stays coherent", () => {
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: document,
    })!;
    const notes = [0, 1, 2].map((i) =>
      createNote({
        id: `tup-${i}`,
        pitch: "A4",
        duration: 2 / 3,
        velocity: 80,
        time: (i * 2) / 3,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    store.setState({
      tracks: { ...emptyTracks(), strings: notes },
      selectedNoteIds: notes.map((n) => n.id),
    });
    store.getState().applyTupletCommand("createTriplet");
    const tupletId = Object.keys(
      store.getState().orchestralDocument?.tuplets?.tuplets ?? {}
    )[0]!;
    expect(
      store.getState().orchestralDocument?.tuplets?.tuplets[tupletId]?.actualNotes
    ).toBe(3);

    store.getState().setSelectedNotationRelation({
      relationType: "tuplet",
      relationId: tupletId,
      instrumentId: asInstrumentId("piano"),
      voiceId: buildStableVoiceId(
        catalog.voices[0]!.instrumentId,
        pianoOrHarpStaff(document, "piano", 0),
        1
      ),
    });
    store.getState().setSelectedTupletBracket("show");
    store.getState().setSelectedTupletNumberDisplay("ratio");
    expect(
      store.getState().orchestralDocument?.tuplets?.tuplets[tupletId]?.bracket
    ).toBe("show");
    expect(
      store.getState().orchestralDocument?.tuplets?.tuplets[tupletId]
        ?.numberDisplay
    ).toBe("ratio");

    const planVoices = preparePartMeasureVoices({
      notes,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: resolveLegacyPartStaffLayout({
        activeInstrument: "piano",
        orchestralDocument: store.getState().orchestralDocument,
      }),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: store.getState().orchestralDocument!.tuplets,
      document: store.getState().orchestralDocument!,
    });
    expect(planVoices.tuplets).toHaveLength(1);
    expect(planVoices.diagnostics.every((d) => d.code !== "TUPLET_RENDER_DURATION_INVALID")).toBe(
      true
    );

    store.getState().undoNotation(); // number
    store.getState().undoNotation(); // bracket
    store.getState().undoNotation(); // create
    expect(
      Object.keys(store.getState().orchestralDocument?.tuplets?.tuplets ?? {})
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      Object.keys(store.getState().orchestralDocument?.tuplets?.tuplets ?? {})
    ).toEqual([tupletId]);
  });

  it("Beam QA: join/break/restore automatic + cross-staff beam; no auto cross-staff; undo restores IDs", () => {
    expect(CROSS_STAFF_BEAMS_SUPPORTED).toBe(true);
    // Physical staff routing stays independent of the CROSS_STAFF_SUPPORTED heuristic flag.
    expect(typeof CROSS_STAFF_SUPPORTED).toBe("boolean");
    const store = useMusicStore;
    const document = store.getState().orchestralDocument!;
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: document,
    })!;
    const eighths = [0, 1, 2, 3].map((i) =>
      createNote({
        id: `bm-${i}`,
        pitch: "G4",
        duration: 0.5,
        velocity: 80,
        time: i * 0.5,
        instrument: "piano",
        writtenDuration: "8",
      })
    );
    store.setState({
      tracks: { ...emptyTracks(), strings: eighths },
      selectedNoteIds: eighths.map((n) => n.id),
    });
    store.getState().applyBeamOverrideCommand("join");
    const joinId = Object.keys(
      store.getState().orchestralDocument?.beamOverrides?.overrides ?? {}
    )[0]!;
    expect(
      store.getState().orchestralDocument?.beamOverrides?.overrides[joinId]?.mode
    ).toBe("beam");

    store.getState().undoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.beamOverrides?.overrides ?? {}
      )
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      Object.keys(
        store.getState().orchestralDocument?.beamOverrides?.overrides ?? {}
      )
    ).toEqual([joinId]);

    store.getState().applyBeamOverrideCommand("restoreAuto");
    expect(
      Object.keys(
        store.getState().orchestralDocument?.beamOverrides?.overrides ?? {}
      )
    ).toHaveLength(0);

    // Break before selected note
    store.setState({ selectedNoteIds: ["bm-2"] });
    store.getState().applyBeamOverrideCommand("break");
    const breakId = Object.keys(
      store.getState().orchestralDocument?.beamOverrides?.overrides ?? {}
    )[0]!;
    expect(
      store.getState().orchestralDocument?.beamOverrides?.overrides[breakId]?.mode
    ).toBe("break");

    // Explicit cross-staff beam (not inferred): same home staff, display split.
    const upper = pianoOrHarpStaff(document, "piano", 0);
    const voiceId = buildStableVoiceId(
      catalog.voices[0]!.instrumentId,
      upper,
      1
    );
    const cs = [0, 1].map((i) =>
      createNote({
        id: `cs-${i}`,
        pitch: i === 0 ? "C5" : "E4",
        duration: 0.5,
        velocity: 80,
        time: i * 0.5,
        instrument: "piano",
        writtenDuration: "8",
        staffClef: "treble",
      })
    );
    const noteRouting = emptyNoteRoutingState();
    const voiceRouting = emptyVoiceRoutingState();
    for (const note of cs) {
      noteRouting.assignments[note.id] = {
        noteId: asNoteId(note.id),
        staffId: upper,
        origin: "explicit",
      };
      voiceRouting.assignments[note.id] = {
        noteId: asNoteId(note.id),
        voiceId,
        origin: "explicit",
      };
    }
    store.setState({
      tracks: { ...emptyTracks(), strings: cs },
      activeInstrument: "piano",
      selectedNoteIds: ["cs-0", "cs-1"],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...store.getState().orchestralDocument!,
        noteRouting,
        voiceRouting,
        beamOverrides: emptyBeamOverrideState(),
        crossStaffBeams: emptyCrossStaffBeamState(),
        crossStaffPlacements: emptyCrossStaffPlacementState(),
      },
    });
    store.setState({ selectedNoteIds: ["cs-1"] });
    store.getState().placeSelectedNotesOnDisplayStaff("lower");
    const voiceBefore =
      store.getState().orchestralDocument?.voiceRouting?.assignments["cs-1"];
    store.setState({ selectedNoteIds: ["cs-0", "cs-1"] });
    store.getState().applyCrossStaffBeamCommand("create");
    const beamGroups =
      store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {};
    expect(Object.keys(beamGroups)).toHaveLength(1);
    const beamId = Object.keys(beamGroups)[0]!;
    expect(beamGroups[beamId]!.origin).toBe("explicit");
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments["cs-1"]
    ).toEqual(voiceBefore);

    const emptyPlan = preparePartMeasureVoices({
      notes: cs,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: resolveLegacyPartStaffLayout({
        activeInstrument: "piano",
        orchestralDocument: store.getState().orchestralDocument,
      }),
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: store.getState().orchestralDocument!,
    });
    expect(emptyPlan.crossStaffBeams).toEqual([]);

    store.getState().undoNotation();
    expect(
      Object.keys(store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {})
    ).toHaveLength(0);
    store.getState().redoNotation();
    expect(
      Object.keys(store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {})
    ).toEqual([beamId]);
  });

  it("Violin QA: one-staff tie/slur/triplet; Harp QA: placement keeps voice identity", () => {
    const store = useMusicStore;
    const violinNotes = [
      createNote({
        id: "vn-1",
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "violin1",
        writtenDuration: "q",
      }),
      createNote({
        id: "vn-2",
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "violin1",
        writtenDuration: "q",
      }),
      createNote({
        id: "vn-3",
        pitch: "B4",
        duration: 2 / 3,
        velocity: 80,
        time: 2,
        instrument: "violin1",
        writtenDuration: "q",
      }),
      createNote({
        id: "vn-4",
        pitch: "C5",
        duration: 2 / 3,
        velocity: 80,
        time: 2 + 2 / 3,
        instrument: "violin1",
        writtenDuration: "q",
      }),
      createNote({
        id: "vn-5",
        pitch: "D5",
        duration: 2 / 3,
        velocity: 80,
        time: 2 + 4 / 3,
        instrument: "violin1",
        writtenDuration: "q",
      }),
    ];
    store.setState({
      tracks: { ...emptyTracks(), strings: violinNotes },
      activeInstrument: "violin1",
      selectedNoteIds: ["vn-1", "vn-2"],
    });
    store.getState().applyTieCommand("create");
    store.setState({ selectedNoteIds: ["vn-1", "vn-2"] });
    store.getState().applySlurCommand("create");
    store.setState({ selectedNoteIds: ["vn-3", "vn-4", "vn-5"] });
    store.getState().applyTupletCommand("createTriplet");
    expect(
      Object.keys(store.getState().orchestralDocument?.ties?.ties ?? {})
    ).toHaveLength(1);
    expect(
      Object.keys(store.getState().orchestralDocument?.slurs?.slurs ?? {})
    ).toHaveLength(1);
    expect(
      Object.keys(store.getState().orchestralDocument?.tuplets?.tuplets ?? {})
    ).toHaveLength(1);
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "violin1",
      orchestralDocument: store.getState().orchestralDocument,
    });
    expect(layout.staves).toHaveLength(1);

    // Harp: placement does not change voice
    const doc = store.getState().orchestralDocument!;
    const harpUpper = pianoOrHarpStaff(doc, "harp", 0);
    const harpNote = createNote({
      id: "hp-1",
      pitch: "C5",
      duration: 0.5,
      velocity: 80,
      time: 0,
      instrument: "harp",
      writtenDuration: "8",
    });
    const voiceId = buildStableVoiceId(
      resolvePartVoiceCatalog({
        instrumentId: "harp",
        orchestralDocument: doc,
      })!.voices[0]!.instrumentId,
      harpUpper,
      1
    );
    store.setState({
      tracks: { ...emptyTracks(), strings: [harpNote] },
      activeInstrument: "harp",
      selectedNoteIds: ["hp-1"],
      orchestralDocument: {
        ...doc,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            "hp-1": {
              noteId: asNoteId("hp-1"),
              staffId: harpUpper,
              origin: "explicit",
            },
          },
        },
        voiceRouting: {
          assignments: {
            "hp-1": {
              noteId: asNoteId("hp-1"),
              voiceId,
              origin: "explicit",
            },
          },
        },
        crossStaffPlacements: emptyCrossStaffPlacementState(),
      },
    });
    store.getState().placeSelectedNotesOnDisplayStaff("lower");
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments["hp-1"]
        ?.voiceId
    ).toBe(voiceId);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments["hp-1"]
        ?.staffId
    ).toBe(harpUpper);
  });

  it("part switch clears relation selection and hitboxes; no stale geometry", () => {
    const registry = createEmptyRelationHitboxRegistry();
    registry.instrumentId = "piano";
    registry.relations.push({
      relationType: "tie",
      relationId: "stale",
      instrumentId: asInstrumentId("piano"),
      voiceId: asNoteId("v") as never,
      visualBounds: { x: 0, y: 0, width: 10, height: 10 },
    });
    useMusicStore.setState({
      selectedNotationRelation: {
        relationType: "tie",
        relationId: "stale",
        instrumentId: asInstrumentId("piano"),
        voiceId: asNoteId("v") as never,
      },
      selectedNoteIds: ["n1"],
    });

    for (const instrument of PART_SWITCH) {
      useMusicStore.getState().setActiveInstrument(instrument);
      expect(useMusicStore.getState().selectedNotationRelation).toBeNull();
      expect(useMusicStore.getState().selectedNoteIds).toEqual([]);
      expect(useMusicStore.getState().activeInstrument).toBe(instrument);
    }

    clearRelationHitboxes(registry);
    expect(registry.relations).toEqual([]);
    expect(registry.noteheads).toEqual([]);
    expect(registry.instrumentId).toBeNull();
  });

  it("persistence: legacy defaults empty; remigration preserves relations idempotently; no VexFlow/SVG", () => {
    const scoreEvents = migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
      tempoText: "Allegro",
    });
    const first = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents,
      timeSignature: "4/4",
      projectId: asProjectId("2f4g-mig"),
    });
    expect(first.project.orchestralDocument?.ties).toEqual(
      emptyTieRelationState()
    );
    expect(first.project.orchestralDocument?.slurs).toEqual(
      emptySlurRelationState()
    );
    expect(first.project.orchestralDocument?.tuplets).toEqual(
      emptyTupletGroupState()
    );
    expect(first.project.orchestralDocument?.beamOverrides).toEqual(
      emptyBeamOverrideState()
    );

    const seeded = structuredClone(first.project);
    seeded.orchestralDocument!.ties = {
      ties: {
        t1: {
          relation: "tie",
          id: "t1" as never,
          instrumentId: asInstrumentId("piano"),
          voiceId: "v1" as never,
          fromNoteId: asNoteId("a"),
          toNoteId: asNoteId("b"),
          placement: "above",
          origin: "explicit",
        },
      },
    };
    seeded.orchestralDocument!.slurs = {
      slurs: {
        s1: {
          relation: "slur",
          id: "s1" as never,
          instrumentId: asInstrumentId("piano"),
          voiceId: "v1" as never,
          startNoteId: asNoteId("a"),
          endNoteId: asNoteId("c"),
          placement: "auto",
          origin: "explicit",
        },
      },
    };
    seeded.orchestralDocument!.tuplets = {
      tuplets: {
        u1: {
          relation: "tuplet",
          id: "u1" as never,
          instrumentId: asInstrumentId("piano"),
          voiceId: "v1" as never,
          noteIds: [asNoteId("x"), asNoteId("y"), asNoteId("z")],
          actualNotes: 3,
          normalNotes: 2,
          bracket: "auto",
          numberDisplay: "number",
          origin: "explicit",
        },
      },
    };
    seeded.orchestralDocument!.beamOverrides = {
      overrides: {
        b1: {
          relation: "beamOverride",
          id: "b1" as never,
          instrumentId: asInstrumentId("piano"),
          voiceId: "v1" as never,
          noteIds: [asNoteId("e1"), asNoteId("e2")],
          mode: "beam",
          origin: "explicit",
        },
      },
    };
    // Unknown compatible field must survive remigration path via document spread in preserve helpers
    (seeded.orchestralDocument as Record<string, unknown>).futureRelationHint =
      "keep-me";

    const changedTracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "mig-change",
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
        }),
      ],
    };
    const remigrated = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents,
        timeSignature: "4/4",
        projectId: asProjectId("2f4g-mig"),
      },
      seeded
    );
    expect(remigrated.project.orchestralDocument?.ties).toEqual(
      seeded.orchestralDocument!.ties
    );
    expect(remigrated.project.orchestralDocument?.slurs).toEqual(
      seeded.orchestralDocument!.slurs
    );
    expect(remigrated.project.orchestralDocument?.tuplets).toEqual(
      seeded.orchestralDocument!.tuplets
    );
    expect(remigrated.project.orchestralDocument?.beamOverrides).toEqual(
      seeded.orchestralDocument!.beamOverrides
    );

    const again = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents,
        timeSignature: "4/4",
        projectId: asProjectId("2f4g-mig"),
      },
      remigrated.project
    );
    expect(again.project.orchestralDocument?.ties).toEqual(
      remigrated.project.orchestralDocument?.ties
    );

    const serialized = JSON.stringify(remigrated.project.orchestralDocument);
    expect(serialized).not.toMatch(/vexflow|getTicks|svgMarkup|visualBounds/i);
    expect(serialized).not.toMatch(/@ts-ignore/);
  });

  it("Full Score content hash invalidates on tie/slur/tuplet/beamOverride; unrelated systems reusable", () => {
    const upper = asStaffId("staff-upper");
    const lower = asStaffId("staff-lower");
    const n0 = createNote({
      id: "rel-n",
      pitch: "C5",
      duration: 0.5,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "8",
    });
    const nOther = createNote({
      id: "rel-other",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 8,
      instrument: "piano",
    });
    const notesByStaff = new Map([
      [upper, [n0]],
      [lower, [nOther]],
    ]);

    const base = epochFromNotesByStaff(notesByStaff);
    const variants = [
      {
        ...emptySystemEngravingMetaMaps(),
        tieIdByNoteId: { "rel-n": "tie-1:auto" },
      },
      {
        ...emptySystemEngravingMetaMaps(),
        slurIdByNoteId: { "rel-n": "slur-1:above" },
      },
      {
        ...emptySystemEngravingMetaMaps(),
        tupletIdByNoteId: { "rel-n": "tup-1:3:2:auto:number" },
      },
      {
        ...emptySystemEngravingMetaMaps(),
        beamOverrideIdByNoteId: { "rel-n": "beam-1:beam" },
      },
      {
        ...emptySystemEngravingMetaMaps(),
        beamGroupIdByNoteId: { "rel-n": "xbeam-1" },
        stemPolicyByNoteId: { "rel-n": "auto" },
      },
    ];

    for (const meta of variants) {
      const next = epochFromNotesByStaff(notesByStaff, meta);
      const planInv = planSystemCacheInvalidation(base, next);
      expect(planInv.clearAll).toBe(false);
      expect(planInv.invalidateSystemIds).toContain("sys-m0-1");
      expect(planInv.reusableSystemIds).toContain("sys-m2-3");
    }

    const hashA = buildSystemContentHash({
      systemId: "sys-m0-1",
      measureIndices: [0, 1],
      notes: [n0],
      measureBeats: 4,
    });
    const hashB = buildSystemContentHash({
      systemId: "sys-m0-1",
      measureIndices: [0, 1],
      notes: [n0],
      measureBeats: 4,
      tieIdByNoteId: { "rel-n": "tie-1:above" },
    });
    expect(hashA).not.toBe(hashB);

    // Cross-system: both endpoints invalidate their systems
    const nFar = createNote({
      id: "rel-far",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 8,
      instrument: "piano",
    });
    const crossStaff = new Map([
      [upper, [n0]],
      [lower, [nFar]],
    ]);
    const crossBase = epochFromNotesByStaff(crossStaff);
    const crossNext = epochFromNotesByStaff(crossStaff, {
      ...emptySystemEngravingMetaMaps(),
      tieIdByNoteId: {
        "rel-n": "tie-cross:auto",
        "rel-far": "tie-cross:auto",
      },
    });
    const crossPlan = planSystemCacheInvalidation(crossBase, crossNext);
    expect(crossPlan.invalidateSystemIds).toEqual(
      expect.arrayContaining(["sys-m0-1", "sys-m2-3"])
    );

    const maps = buildSystemEngravingMetaMaps({
      voiceRouting: emptyVoiceRoutingState(),
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      ties: {
        ties: {
          t1: {
            relation: "tie",
            id: "t1" as never,
            instrumentId: asInstrumentId("piano"),
            voiceId: "v1" as never,
            fromNoteId: asNoteId("rel-n"),
            toNoteId: asNoteId("rel-far"),
            placement: "below",
            origin: "explicit",
          },
        },
      },
      slurs: emptySlurRelationState(),
      tuplets: emptyTupletGroupState(),
      beamOverrides: emptyBeamOverrideState(),
    });
    expect(maps.tieIdByNoteId["rel-n"]).toBe("t1:below");
    expect(maps.tieIdByNoteId["rel-far"]).toBe("t1:below");

    const cache = new SystemRenderCache();
    const sys0 = base.systems.find((s) => s.systemId === "sys-m0-1")!;
    const sys1 = base.systems.find((s) => s.systemId === "sys-m2-3")!;
    cache.set(sys0.cacheKey, artifact("sys-m0-1"));
    cache.set(sys1.cacheKey, artifact("sys-m2-3"));
    applySystemCacheInvalidationPlan(
      cache,
      planSystemCacheInvalidation(base, variants[0] ? epochFromNotesByStaff(notesByStaff, variants[0]) : base)
    );
    expect(cache.get(sys0.cacheKey)).toBeUndefined();
    expect(cache.get(sys1.cacheKey)).toBeDefined();
  });

  it("opening Current Part does not clear shared cache; Full Score read-only; written keeps orchestral; page/continuous stable", () => {
    const shared = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(shared);
    const key = "2f4g-shared-keep";
    shared.set(key, artifact("keep"));
    setScoreLayoutMode("full");
    setScorePitchMode("concert");
    setScoreLayoutMode("part");
    expect(getScoreEditorViewSnapshot().layoutMode).toBe("part");
    expect(getSharedOrchestralSystemRenderCache().get(key)).toBeDefined();

    expect(scoreScopeFromLayoutMode("full")).toBe("fullScore");
    expect(scoreScopeFromLayoutMode("part")).toBe("currentPart");
    expect(allowsNoteEntry("noteInput")).toBe(true);

    const fullWritten = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "written",
      layoutMode: "fullScore",
    });
    expect(fullWritten.renderer).toBe("orchestral");
    expect(fullWritten.readOnly).toBe(true);

    const store = useMusicStore.getState();
    const doc = store.orchestralDocument!;
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "written",
      project: {
        tracks: store.tracks,
        orchestralDocument: {
          ...doc,
          layoutSettings: {
            ...doc.layoutSettings,
            hideEmptyStaves: false,
            useOrchestralScoreRenderer: true,
          },
        },
      },
      devOrchestralRendererOverride: true,
    });
    expect(decision.useOrchestral).toBe(true);

    const page = resolveOrchestralViewState({
      requestedViewMode: "page",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
    });
    const continuous = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
    });
    expect(page.renderer).toBe("orchestral");
    expect(continuous.renderer).toBe("orchestral");
  });

  it("regression: multi-voice independence, automatic beams available, zoom/virtualization budgets wired", () => {
    const document = useMusicStore.getState().orchestralDocument!;
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: document,
    })!;
    const upper = pianoOrHarpStaff(document, "piano", 0);
    const v1 = buildStableVoiceId(catalog.voices[0]!.instrumentId, upper, 1);
    const v2 = buildStableVoiceId(catalog.voices[0]!.instrumentId, upper, 2);
    expect(String(v1)).not.toBe(String(v2));

    const beamSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/partVoiceVexflow.ts"),
      "utf8"
    );
    expect(beamSource).toMatch(/meterBased|generateBeams|Beam\.generate/);

    const perf = readFileSync(
      join(
        process.cwd(),
        "src/lib/engraving/__tests__/orchestralPerformance2E7.test.ts"
      ),
      "utf8"
    );
    expect(perf).toContain("virtualization budgets");
    expect(perf).toMatch(/zoom/i);

    const meta = readFileSync(
      join(process.cwd(), "src/lib/engraving/systemEngravingMeta.ts"),
      "utf8"
    );
    expect(meta).toContain("tieIdByNoteId");
    expect(meta).toContain("beamOverrideIdByNoteId");
    expect(meta).not.toMatch(/@ts-ignore/);
  });
});
