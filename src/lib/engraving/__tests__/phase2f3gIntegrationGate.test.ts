/**
 * Phase 2F.3G — Multi-Voice and Cross-Staff Integration Gate.
 *
 * Undo/Redo, persistence/migration, Full Score invalidation, and regression QA
 * for Phase 2F.3. No new notation features.
 *
 * Run: npx vitest run src/lib/engraving/__tests__/phase2f3gIntegrationGate.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  emptyCrossStaffPlacementState,
} from "@/types/crossStaffPlacement";
import {
  CROSS_STAFF_BEAMS_SUPPORTED,
  emptyCrossStaffBeamState,
} from "@/types/crossStaffBeam";
import { CROSS_STAFF_SUPPORTED } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { noteUpdatesForPartRepitch } from "@/lib/notation/partStaffAwareRepitch";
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
import { asProjectId } from "@/types/orchestralScore";

const TOPOLOGY = [
  { id: "violin1", clef: "treble", paired: false, staves: 1 },
  { id: "viola", clef: "alto", paired: false, staves: 1 },
  { id: "cello", clef: "bass", paired: false, staves: 1 },
  { id: "contrabass", clef: "bass", paired: false, staves: 1 },
  { id: "timpani", clef: "percussion", paired: false, staves: 1 },
  { id: "piano", clef: "treble", paired: true, staves: 2 },
  { id: "harp", clef: "treble", paired: true, staves: 2 },
] as const;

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
    revision: "rev-2f3g",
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

function baseScoreEvents() {
  return migrateDefaultsToScoreEvents({
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
  });
}

describe("Phase 2F.3G — multi-voice and cross-staff integration gate", () => {
  beforeEach(() => {
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setScorePitchMode("concert");
  });

  afterEach(() => {
    setSharedOrchestralSystemRenderCacheForTests(null);
    resetScoreEditorViewForTests();
  });

  it("part topology: Violin treble, Viola alto, Cello/CB bass, Percussion, Piano/Harp paired", () => {
    for (const part of TOPOLOGY) {
      const layout = resolveLegacyPartStaffLayout({ activeInstrument: part.id });
      expect(layout.isPaired).toBe(part.paired);
      expect(layout.staves).toHaveLength(part.staves);
      expect(layout.staves[0]?.clef).toBe(part.clef);
      if (part.paired) {
        expect(layout.staves.map((s) => s.clef)).toEqual(["treble", "bass"]);
      }
    }
  });

  it("Piano QA path: voice assign, display placement, beam, undo/redo exact IDs", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = structuredClone(before.orchestralDocument);
    expect(doc).toBeTruthy();
    const upper = pianoOrHarpStaff(doc!, "piano", 0);
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: doc,
    })!;

    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "piano",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      selectedNoteIds: [],
      historyPast: [],
      historyFuture: [],
      inputCaret: {
        ...before.inputCaret,
        instrumentId: "piano",
        voice: 1,
        staffId: upper,
        staffIndex: 0,
        clef: "treble",
        measure: 0,
        beatInMeasure: 0,
      },
      orchestralDocument: {
        ...doc!,
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
        crossStaffPlacements: emptyCrossStaffPlacementState(),
        crossStaffBeams: emptyCrossStaffBeamState(),
      },
    });

    // Voice 1 eighths on upper staff
    store.getState().setInputVoice(1);
    store.getState().setNotationDuration("8");
    store.getState().addNotationAt(0, "C5", false, "treble", 0, upper);
    store.getState().addNotationAt(0.5, "D5", false, "treble", 0, upper);
    const v1Notes = store.getState().tracks.strings.slice();
    expect(v1Notes).toHaveLength(2);
    const v1Ids = v1Notes.map((n) => n.id);
    for (const id of v1Ids) {
      expect(
        store.getState().orchestralDocument?.noteRouting.assignments[id]?.staffId
      ).toBe(upper);
      expect(
        store.getState().orchestralDocument?.voiceRouting?.assignments[id]?.voiceId
      ).toBe(buildStableVoiceId(catalog.voices[0]!.instrumentId, upper, 1));
    }

    // Voice 2 on same staff
    store.getState().setInputVoice(2);
    store.getState().addNotationAt(0, "E4", false, "treble", 0, upper);
    store.getState().addNotationAt(0.5, "F4", false, "treble", 0, upper);
    const all = store.getState().tracks.strings;
    expect(all).toHaveLength(4);
    const v2Notes = all.filter((n) => !v1Ids.includes(n.id));
    expect(v2Notes).toHaveLength(2);
    for (const note of v2Notes) {
      expect(
        store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
      ).toBe(upper);
      expect(
        store.getState().orchestralDocument?.voiceRouting?.assignments[note.id]
          ?.voiceId
      ).toBe(buildStableVoiceId(catalog.voices[0]!.instrumentId, upper, 2));
    }

    const planVoices = preparePartMeasureVoices({
      notes: all,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: resolveLegacyPartStaffLayout({
        activeInstrument: "piano",
        orchestralDocument: store.getState().orchestralDocument,
      }),
      noteRouting: store.getState().orchestralDocument!.noteRouting,
      voiceRouting: store.getState().orchestralDocument!.voiceRouting!,
      voiceDefinitions: catalog.voices,
      document: store.getState().orchestralDocument!,
    });
    expect(planVoices.voices.filter((v) => v.measureIndex === 0).length).toBeGreaterThanOrEqual(
      2
    );
    expect(planVoices.crossStaffBeams).toEqual([]);

    // Explicit cross-staff display placement — voice unchanged
    store.setState({ selectedNoteIds: [v1Ids[1]!] });
    const voiceBeforePlacement =
      store.getState().orchestralDocument?.voiceRouting?.assignments[v1Ids[1]!];
    store.getState().placeSelectedNotesOnDisplayStaff("lower");
    expect(
      store.getState().orchestralDocument?.crossStaffPlacements?.placements[v1Ids[1]!]
        ?.displayStaffId
    ).toBe(pianoOrHarpStaff(doc!, "piano", 1));
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[v1Ids[1]!]
    ).toEqual(voiceBeforePlacement);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[v1Ids[1]!]?.staffId
    ).toBe(upper);

    // Explicit cross-staff beam
    store.setState({ selectedNoteIds: v1Ids });
    store.getState().applyCrossStaffBeamCommand("create");
    const beamGroups =
      store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {};
    expect(Object.keys(beamGroups)).toHaveLength(1);
    const beamId = Object.keys(beamGroups)[0]!;
    const beamNoteIds = beamGroups[beamId]!.noteIds.map(String);
    expect(beamNoteIds.sort()).toEqual([...v1Ids].sort());

    const snapshot = {
      tracks: structuredClone(store.getState().tracks),
      noteRouting: structuredClone(
        store.getState().orchestralDocument!.noteRouting
      ),
      voiceRouting: structuredClone(
        store.getState().orchestralDocument!.voiceRouting
      ),
      placements: structuredClone(
        store.getState().orchestralDocument!.crossStaffPlacements
      ),
      beams: structuredClone(store.getState().orchestralDocument!.crossStaffBeams),
    };

    // Undo beam
    store.getState().undoNotation();
    expect(
      Object.keys(store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {})
    ).toHaveLength(0);
    // Redo restores exact beam group id + note ids (no heuristic rerun)
    store.getState().redoNotation();
    const restoredBeams =
      store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {};
    expect(Object.keys(restoredBeams)).toEqual([beamId]);
    expect(restoredBeams[beamId]!.noteIds.map(String).sort()).toEqual(
      [...v1Ids].sort()
    );
    expect(store.getState().tracks.strings.map((n) => n.id).sort()).toEqual(
      snapshot.tracks.strings.map((n) => n.id).sort()
    );
    expect(store.getState().orchestralDocument?.voiceRouting).toEqual(
      snapshot.voiceRouting
    );
    expect(store.getState().orchestralDocument?.noteRouting.assignments).toEqual(
      snapshot.noteRouting.assignments
    );

    // Undo beam then placement; redo restores placement exactly
    store.getState().undoNotation(); // remove beam
    store.getState().undoNotation(); // remove placement
    expect(
      store.getState().orchestralDocument?.crossStaffPlacements?.placements[v1Ids[1]!]
    ).toBeUndefined();
    store.getState().redoNotation();
    expect(
      store.getState().orchestralDocument?.crossStaffPlacements?.placements[v1Ids[1]!]
        ?.displayStaffId
    ).toBe(pianoOrHarpStaff(doc!, "piano", 1));

    store.setState(before);
  });

  it("Harp QA path: voice, placement, beam create/remove with history", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = structuredClone(before.orchestralDocument);
    const upper = pianoOrHarpStaff(doc!, "harp", 0);
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "harp",
      orchestralDocument: doc,
    })!;

    const a = createNote({
      id: "harp-a",
      pitch: "C5",
      duration: 0.5,
      velocity: 80,
      time: 0,
      instrument: "harp",
      writtenDuration: "8",
      staffClef: "treble",
    });
    const b = createNote({
      id: "harp-b",
      pitch: "E4",
      duration: 0.5,
      velocity: 80,
      time: 0.5,
      instrument: "harp",
      writtenDuration: "8",
      staffClef: "treble",
    });
    const voiceId = buildStableVoiceId(
      catalog.voices[0]!.instrumentId,
      upper,
      1
    );
    const noteRouting = emptyNoteRoutingState();
    for (const note of [a, b]) {
      noteRouting.assignments[note.id] = {
        noteId: asNoteId(note.id),
        staffId: upper,
        origin: "explicit",
      };
    }

    store.setState({
      tracks: { ...emptyTracks(), strings: [a, b] },
      activeInstrument: "harp",
      activeTrack: "strings",
      selectedNoteIds: [a.id, b.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting,
        voiceRouting: {
          assignments: {
            [a.id]: { noteId: asNoteId(a.id), voiceId, origin: "explicit" },
            [b.id]: { noteId: asNoteId(b.id), voiceId, origin: "explicit" },
          },
        },
        crossStaffPlacements: emptyCrossStaffPlacementState(),
        crossStaffBeams: emptyCrossStaffBeamState(),
      },
    });

    store.getState().placeSelectedNotesOnDisplayStaff("lower");
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[a.id]?.voiceId
    ).toBe(voiceId);
    store.getState().applyCrossStaffBeamCommand("create");
    expect(
      Object.keys(store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {})
    ).toHaveLength(1);
    store.getState().applyCrossStaffBeamCommand("remove");
    expect(
      Object.keys(store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {})
    ).toHaveLength(0);
    store.getState().undoNotation();
    expect(
      Object.keys(store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {})
    ).toHaveLength(1);

    store.setState(before);
  });

  it("staff assignment is independent of voice; voice independent of staff; repitch preserves both", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = structuredClone(before.orchestralDocument);
    const upper = pianoOrHarpStaff(doc!, "piano", 0);
    const lower = pianoOrHarpStaff(doc!, "piano", 1);
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: doc,
    })!;
    const note = createNote({
      id: "indep",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      staffClef: "treble",
    });
    const voice2 = buildStableVoiceId(
      catalog.voices[0]!.instrumentId,
      upper,
      2
    );
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeInstrument: "piano",
      activeTrack: "strings",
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
              staffId: upper,
              origin: "explicit",
            },
          },
        },
        voiceRouting: {
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              voiceId: voice2,
              origin: "explicit",
            },
          },
        },
        crossStaffPlacements: emptyCrossStaffPlacementState(),
        crossStaffBeams: emptyCrossStaffBeamState(),
      },
    });

    store.getState().moveSelectedNotesToPartStaff("lower");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[note.id]?.voiceId
    ).toBe(voice2);

    store.getState().assignSelectedNotesToVoice(1);
    const voice1 = buildStableVoiceId(
      catalog.voices[0]!.instrumentId,
      lower,
      1
    );
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[note.id]?.voiceId
    ).toBe(voice1);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);

    const updates = noteUpdatesForPartRepitch({
      note: store.getState().tracks.strings[0]!,
      nextPitch: "G5",
      noteRouting: store.getState().orchestralDocument!.noteRouting,
    });
    expect(updates.notePatch).toEqual({ pitch: "G5" });
    expect(updates.notePatch).not.toHaveProperty("staffClef");
    store.getState().repitchNote("strings", note.id, "G5");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[note.id]?.voiceId
    ).toBe(voice1);

    store.setState(before);
  });

  it("cross-staff placement and beams are explicit only; no automatic beams", () => {
    expect(CROSS_STAFF_SUPPORTED).toBe(false);
    expect(CROSS_STAFF_BEAMS_SUPPORTED).toBe(true);
    const commands = readFileSync(
      join(process.cwd(), "src/lib/notation/crossStaffBeamCommands.ts"),
      "utf8"
    );
    const vex = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/partVoiceVexflow.ts"),
      "utf8"
    );
    expect(commands).not.toContain("generateBeams");
    expect(vex).not.toContain("Beam.generate");
  });

  it("migration defaults Voice 1 empty routing / no placement / no beams; remigration preserves fields; idempotent", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "mig-n1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const scoreEvents = baseScoreEvents();
    const first = migrateLegacyToPersistedProject({
      tracks,
      scoreEvents,
      timeSignature: "4/4",
      projectId: asProjectId("2f3g-mig"),
    });
    expect(first.project.orchestralDocument?.voiceRouting?.assignments).toEqual(
      {}
    );
    expect(
      first.project.orchestralDocument?.crossStaffPlacements?.placements
    ).toEqual({});
    expect(first.project.orchestralDocument?.crossStaffBeams?.groups).toEqual({});

    // Inject explicit 2F.3 fields then remigrate with changed content → preserve
    const withFields = structuredClone(first.project);
    const upper = findStaffForLegacyInstrument(
      withFields.orchestralDocument!,
      "piano",
      0
    )!;
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: withFields.orchestralDocument,
    })!;
    const voiceId = buildStableVoiceId(
      catalog.voices[0]!.instrumentId,
      upper,
      2
    );
    withFields.orchestralDocument!.voiceRouting = {
      assignments: {
        "mig-n1": {
          noteId: asNoteId("mig-n1"),
          voiceId,
          origin: "explicit",
        },
      },
    };
    withFields.orchestralDocument!.crossStaffPlacements = {
      placements: {
        "mig-n1": {
          noteId: asNoteId("mig-n1"),
          voiceId,
          homeStaffId: upper,
          displayStaffId: findStaffForLegacyInstrument(
            withFields.orchestralDocument!,
            "piano",
            1
          )!,
          origin: "explicit",
        },
      },
    };
    withFields.orchestralDocument!.crossStaffBeams = {
      groups: {
        beam1: {
          id: "beam1" as never,
          instrumentId: catalog.voices[0]!.instrumentId,
          voiceId,
          noteIds: [asNoteId("mig-n1"), asNoteId("mig-n2")],
          homeStaffId: upper,
          stemDirection: "auto",
          origin: "explicit",
        },
      },
    };

    const changedTracks = emptyTracks();
    changedTracks.strings.push(
      ...tracks.strings,
      createNote({
        id: "mig-n2",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const remigrated = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents,
        timeSignature: "4/4",
        projectId: asProjectId("2f3g-mig"),
      },
      withFields
    );
    expect(
      remigrated.project.orchestralDocument?.voiceRouting?.assignments["mig-n1"]
        ?.voiceId
    ).toBe(voiceId);
    expect(
      remigrated.project.orchestralDocument?.crossStaffPlacements?.placements[
        "mig-n1"
      ]?.origin
    ).toBe("explicit");
    expect(
      remigrated.project.orchestralDocument?.crossStaffBeams?.groups.beam1?.origin
    ).toBe("explicit");

    // Idempotent reload with same content hash
    const again = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents,
        timeSignature: "4/4",
        projectId: asProjectId("2f3g-mig"),
      },
      remigrated.project
    );
    expect(again.project.orchestralDocument?.voiceRouting).toEqual(
      remigrated.project.orchestralDocument?.voiceRouting
    );
    expect(again.project.orchestralDocument?.crossStaffPlacements).toEqual(
      remigrated.project.orchestralDocument?.crossStaffPlacements
    );
    expect(again.project.orchestralDocument?.crossStaffBeams).toEqual(
      remigrated.project.orchestralDocument?.crossStaffBeams
    );
  });

  it("Full Score content hash invalidates on voice / placement / beam; unrelated systems reusable", () => {
    const upper = asStaffId("staff-upper");
    const lower = asStaffId("staff-lower");
    const n0 = createNote({
      id: "fs-v",
      pitch: "C5",
      duration: 0.5,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "8",
    });
    const nOther = createNote({
      id: "fs-other",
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
    const voiceChanged = epochFromNotesByStaff(notesByStaff, {
      ...emptySystemEngravingMetaMaps(),
      voiceIdByNoteId: { "fs-v": "voice-2" },
    });
    const placementChanged = epochFromNotesByStaff(notesByStaff, {
      ...emptySystemEngravingMetaMaps(),
      displayStaffIdByNoteId: { "fs-v": String(lower) },
    });
    const beamChanged = epochFromNotesByStaff(notesByStaff, {
      ...emptySystemEngravingMetaMaps(),
      beamGroupIdByNoteId: { "fs-v": "beam-x" },
      stemPolicyByNoteId: { "fs-v": "auto" },
    });

    for (const next of [voiceChanged, placementChanged, beamChanged]) {
      const sys0Prev = base.systems.find((s) => s.systemId === "sys-m0-1")!;
      const sys0Next = next.systems.find((s) => s.systemId === "sys-m0-1")!;
      expect(sys0Prev.contentHash).not.toBe(sys0Next.contentHash);
      const planInv = planSystemCacheInvalidation(base, next);
      expect(planInv.clearAll).toBe(false);
      expect(planInv.invalidateSystemIds).toContain("sys-m0-1");
      expect(planInv.reusableSystemIds).toContain("sys-m2-3");
    }

    // Direct content hash also moves with meta
    const hashA = buildSystemContentHash({
      systemId: "sys-m0-1",
      measureIndices: [0, 1],
      notes: [n0],
      measureBeats: 4,
      staffIdByNoteId: { "fs-v": String(upper) },
    });
    const hashB = buildSystemContentHash({
      systemId: "sys-m0-1",
      measureIndices: [0, 1],
      notes: [n0],
      measureBeats: 4,
      staffIdByNoteId: { "fs-v": String(upper) },
      voiceIdByNoteId: { "fs-v": "v2" },
    });
    expect(hashA).not.toBe(hashB);

    const cache = new SystemRenderCache();
    const sys0 = base.systems.find((s) => s.systemId === "sys-m0-1")!;
    const sys1 = base.systems.find((s) => s.systemId === "sys-m2-3")!;
    cache.set(sys0.cacheKey, artifact("sys-m0-1"));
    cache.set(sys1.cacheKey, artifact("sys-m2-3"));
    applySystemCacheInvalidationPlan(
      cache,
      planSystemCacheInvalidation(base, voiceChanged)
    );
    expect(cache.get(sys0.cacheKey)).toBeUndefined();
    expect(cache.get(sys1.cacheKey)).toBeDefined();
  });

  it("opening Current Part does not clear shared Full Score cache; Full Score stays read-only; written keeps orchestral", () => {
    const shared = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(shared);
    const key = "2f3g-shared-keep";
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
    expect(decision.scope).toBe("fullScore");
  });

  it("part switch Piano→Violin→Harp→Cello→Piano clears selection and resets caret / voice context", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument!;

    store.setState({
      tracks: {
        ...emptyTracks(),
        strings: [
          createNote({
            id: "stale-sel",
            pitch: "C4",
            duration: 1,
            velocity: 80,
            time: 0,
            instrument: "piano",
            track: "strings",
            staffClef: "treble",
          }),
        ],
      },
      activeInstrument: "piano",
      activeTrack: "strings",
      selectedNoteIds: ["stale-sel"],
      inputCaret: {
        measure: 3,
        beatInMeasure: 2,
        clef: "bass",
        pitch: "C3",
        voice: 2,
        staffId: pianoOrHarpStaff(doc, "piano", 1),
        staffIndex: 1,
        instrumentId: "piano",
      },
    });

    const expectedClefs: Record<(typeof PART_SWITCH)[number], string> = {
      piano: "treble",
      violin1: "treble",
      harp: "treble",
      cello: "bass",
    };

    for (const instrumentId of PART_SWITCH) {
      store.getState().setActiveInstrument(instrumentId);
      const state = store.getState();
      expect(state.activeInstrument).toBe(instrumentId);
      expect(state.selectedNoteIds).toEqual([]);
      expect(state.inputCaret.instrumentId).toBe(instrumentId);
      expect(state.inputCaret.clef).toBe(expectedClefs[instrumentId]);
      expect(state.inputCaret.staffIndex).toBe(0);
      expect(state.inputCaret.measure).toBe(0);
      expect(state.inputCaret.beatInMeasure).toBe(0);
      expect(state.inputCaret.voice).toBe(1);
      if (instrumentId === "piano" || instrumentId === "harp") {
        expect(state.inputCaret.staffId).toBe(
          pianoOrHarpStaff(doc, instrumentId, 0)
        );
      } else {
        expect(state.inputCaret.staffId).toBe(
          findStaffForLegacyInstrument(doc, instrumentId, 0)
        );
      }
    }

    store.setState(before);
  });

  it("buildSystemEngravingMetaMaps projects document voice/placement/beam state", () => {
    const maps = buildSystemEngravingMetaMaps({
      voiceRouting: {
        assignments: {
          n1: {
            noteId: asNoteId("n1"),
            voiceId: "v1" as never,
            origin: "explicit",
          },
        },
      },
      crossStaffPlacements: {
        placements: {
          n1: {
            noteId: asNoteId("n1"),
            voiceId: "v1" as never,
            homeStaffId: asStaffId("home"),
            displayStaffId: asStaffId("display"),
            origin: "explicit",
          },
        },
      },
      crossStaffBeams: {
        groups: {
          g1: {
            id: "g1" as never,
            instrumentId: asInstrumentId("piano"),
            voiceId: "v1" as never,
            noteIds: [asNoteId("n1")],
            homeStaffId: asStaffId("home"),
            stemDirection: "down",
            origin: "explicit",
          },
        },
      },
    });
    expect(maps.voiceIdByNoteId.n1).toBe("v1");
    expect(maps.displayStaffIdByNoteId.n1).toBe("display");
    expect(maps.beamGroupIdByNoteId.n1).toBe("g1");
    expect(maps.stemPolicyByNoteId.n1).toBe("down");
  });

  it("virtualization / cache budget modules remain wired", () => {
    const perf = readFileSync(
      join(process.cwd(), "src/lib/engraving/__tests__/orchestralPerformance2E7.test.ts"),
      "utf8"
    );
    expect(perf).toContain("virtualization budgets");
    const surface = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/VirtualizedContinuousScoreSurface.tsx"
      ),
      "utf8"
    );
    expect(surface).toContain("engravingMeta: model.systemEngravingMeta");
  });
});
