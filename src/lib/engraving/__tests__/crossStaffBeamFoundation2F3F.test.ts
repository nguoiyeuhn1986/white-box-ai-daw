/**
 * Phase 2F.3F — Explicit cross-staff beam foundation gate.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { asNoteId, asProjectId } from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  emptyCrossStaffPlacementState,
} from "@/types/crossStaffPlacement";
import {
  CROSS_STAFF_BEAMS_SUPPORTED,
  emptyCrossStaffBeamState,
} from "@/types/crossStaffBeam";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import {
  CROSS_STAFF_SUPPORTED,
  findStaffForLegacyInstrument,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { placeNotesOnDisplayStaff } from "@/lib/notation/crossStaffPlacementCommands";
import {
  createCrossStaffBeam,
  removeCrossStaffBeamsForNotes,
} from "@/lib/notation/crossStaffBeamCommands";
import { buildStableCrossStaffBeamGroupId } from "@/lib/notation/crossStaffBeamIds";
import {
  buildStableVoiceId,
  emptyVoiceRoutingState,
  formatAndDrawPreparedMeasureVoices,
  preparePartMeasureVoices,
  resolvePartVoiceCatalog,
  type VoiceRoutingState,
} from "@/lib/notation/voices";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { Stave } from "vexflow";

const projectId = asProjectId("cross-staff-beam-2f3f");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function staffFor(instrument: "piano" | "harp", index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, instrument, index)!;
}

function catalogFor(instrument: "piano" | "harp") {
  return resolvePartVoiceCatalog({
    instrumentId: instrument,
    orchestralDocument: {
      ...documentSlice,
      timeline: { measures: [] },
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function layoutFor(instrument: "piano" | "harp") {
  return resolveLegacyPartStaffLayout({
    activeInstrument: instrument,
    orchestralDocument: {
      ...documentSlice,
      timeline: { measures: [] },
    } as never,
  });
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

function keyEvent(init: {
  key: string;
  code?: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): KeyboardEvent {
  return init as unknown as KeyboardEvent;
}

function makeEighthPair(input: {
  instrument: "piano" | "harp";
  voiceOrdinal?: 1 | 2;
  homeStaffIndex?: 0 | 1;
  ids?: [string, string];
  times?: [number, number];
}) {
  const instrument = input.instrument;
  const catalog = catalogFor(instrument);
  const home = staffFor(instrument, input.homeStaffIndex ?? 0);
  const ids = input.ids ?? ["a", "b"];
  const times = input.times ?? [0, 0.5];
  const notes = [
    createNote({
      id: ids[0],
      pitch: "C5",
      duration: 0.5,
      velocity: 80,
      time: times[0],
      instrument,
      writtenDuration: "8",
      staffClef: "treble",
    }),
    createNote({
      id: ids[1],
      pitch: "E4",
      duration: 0.5,
      velocity: 80,
      time: times[1],
      instrument,
      writtenDuration: "8",
      staffClef: "bass",
    }),
  ];
  const noteRouting = emptyNoteRoutingState();
  const voiceOrdinal = input.voiceOrdinal ?? 1;
  const voiceId = buildStableVoiceId(
    catalog.voices[0]!.instrumentId,
    home,
    voiceOrdinal
  );
  const voiceRouting: VoiceRoutingState = { assignments: {} };
  for (const note of notes) {
    noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: home,
      origin: "explicit",
    };
    voiceRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      voiceId,
      origin: "explicit",
    };
  }
  const tracks = { ...emptyTracks(), strings: notes };
  return {
    catalog,
    notes,
    noteRouting,
    voiceRouting,
    tracks,
    voiceId,
    home,
    layout: layoutFor(instrument),
  };
}

describe("Phase 2F.3F — explicit cross-staff beam groups", () => {
  it("creates a valid Piano cross-staff beam group", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    const lower = staffFor("piano", 1);
    const placed = placeNotesOnDisplayStaff({
      noteIds: [ctx.notes[1]!.id],
      displayStaffId: lower,
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    const result = createCrossStaffBeam({
      noteIds: [ctx.notes[1]!.id, ctx.notes[0]!.id],
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: placed.crossStaffPlacements,
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    expect(result.changed).toBe(true);
    const group = Object.values(result.crossStaffBeams.groups)[0]!;
    expect(group.origin).toBe("explicit");
    expect(group.noteIds.map(String)).toEqual([
      ctx.notes[0]!.id,
      ctx.notes[1]!.id,
    ]);
    expect(String(group.voiceId)).toBe(String(ctx.voiceId));
    expect(String(group.homeStaffId)).toBe(String(ctx.home));
    expect(group.stemDirection).toBe("auto");
  });

  it("creates a valid Harp cross-staff beam group", () => {
    const ctx = makeEighthPair({
      instrument: "harp",
      ids: ["h1", "h2"],
    });
    const result = createCrossStaffBeam({
      noteIds: ctx.notes.map((note) => note.id),
      instrumentId: "harp",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    expect(result.changed).toBe(true);
    expect(Object.values(result.crossStaffBeams.groups)).toHaveLength(1);
    expect(Object.values(result.crossStaffBeams.groups)[0]!.origin).toBe("explicit");
    expect(String(Object.values(result.crossStaffBeams.groups)[0]!.voiceId)).toBe(
      String(ctx.voiceId)
    );
  });

  it("requires the same voice", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    const otherVoice = buildStableVoiceId(
      ctx.catalog.voices[0]!.instrumentId,
      ctx.home,
      2
    );
    ctx.voiceRouting.assignments[ctx.notes[1]!.id] = {
      noteId: asNoteId(ctx.notes[1]!.id),
      voiceId: otherVoice,
      origin: "explicit",
    };
    const result = createCrossStaffBeam({
      noteIds: ctx.notes.map((note) => note.id),
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    expect(result.changed).toBe(false);
    expect(result.diagnostics.some((d) => d.code === "CROSS_STAFF_BEAM_VOICE_MISMATCH")).toBe(
      true
    );
  });

  it("requires the same instrument", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    ctx.notes[1]!.instrument = "violin1";
    const result = createCrossStaffBeam({
      noteIds: ctx.notes.map((note) => note.id),
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "CROSS_STAFF_BEAM_INSTRUMENT_MISMATCH")
    ).toBe(true);
  });

  it("requires at least two notes", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    const result = createCrossStaffBeam({
      noteIds: [ctx.notes[0]!.id],
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    expect(result.changed).toBe(false);
    expect(result.diagnostics[0]?.code).toBe("CROSS_STAFF_BEAM_TOO_FEW_NOTES");
  });

  it("rejects non-beamable durations", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    ctx.notes[0]!.duration = 1;
    ctx.notes[0]!.writtenDuration = "q";
    ctx.notes[1]!.duration = 1;
    ctx.notes[1]!.writtenDuration = "q";
    const result = createCrossStaffBeam({
      noteIds: ctx.notes.map((note) => note.id),
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "CROSS_STAFF_BEAM_DURATION_UNSUPPORTED")
    ).toBe(true);
  });

  it("rejects measure conflicts", () => {
    const ctx = makeEighthPair({
      instrument: "piano",
      times: [0, 4],
    });
    const result = createCrossStaffBeam({
      noteIds: ctx.notes.map((note) => note.id),
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "CROSS_STAFF_BEAM_MEASURE_CONFLICT")
    ).toBe(true);
  });

  it("supports explicit creation and removal", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    const created = createCrossStaffBeam({
      noteIds: ctx.notes.map((note) => note.id),
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    expect(created.changed).toBe(true);
    const removed = removeCrossStaffBeamsForNotes({
      noteIds: [ctx.notes[0]!.id],
      crossStaffBeams: created.crossStaffBeams,
    });
    expect(removed.changed).toBe(true);
    expect(Object.keys(removed.crossStaffBeams.groups)).toHaveLength(0);
  });

  it("preserves staff placements and voice assignments", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    const lower = staffFor("piano", 1);
    const placed = placeNotesOnDisplayStaff({
      noteIds: [ctx.notes[1]!.id],
      displayStaffId: lower,
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    const routingBefore = structuredClone(ctx.noteRouting);
    const voiceBefore = structuredClone(ctx.voiceRouting);
    const placementsBefore = structuredClone(placed.crossStaffPlacements);
    const tracksBefore = structuredClone(ctx.tracks);
    const result = createCrossStaffBeam({
      noteIds: ctx.notes.map((note) => note.id),
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: placed.crossStaffPlacements,
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    expect(result.changed).toBe(true);
    expect(ctx.noteRouting).toEqual(routingBefore);
    expect(ctx.voiceRouting).toEqual(voiceBefore);
    expect(placed.crossStaffPlacements).toEqual(placementsBefore);
    expect(ctx.tracks).toEqual(tracksBefore);
  });

  it("does not automatically generate beam groups", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    const lower = staffFor("piano", 1);
    const placed = placeNotesOnDisplayStaff({
      noteIds: [ctx.notes[1]!.id],
      displayStaffId: lower,
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice,
    });
    const plan = preparePartMeasureVoices({
      notes: ctx.notes,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: ctx.layout,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: placed.crossStaffPlacements,
      document: documentSlice,
    });
    expect(plan.crossStaffBeams).toEqual([]);
    expect(CROSS_STAFF_SUPPORTED).toBe(false);
    expect(CROSS_STAFF_BEAMS_SUPPORTED).toBe(true);

    const commandsSource = readFileSync(
      join(process.cwd(), "src/lib/notation/crossStaffBeamCommands.ts"),
      "utf8"
    );
    const vexSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/partVoiceVexflow.ts"),
      "utf8"
    );
    expect(commandsSource).not.toContain("generateBeams");
    expect(commandsSource).not.toContain("Beam.generate");
    // Meter-based same-staff auto beams live in meterBasedBeams (2F.4E).
    // Cross-staff beams remain explicit-only — never Beam.generate.
    expect(vexSource).not.toContain("Beam.generate");
    expect(vexSource).not.toMatch(
      /crossStaffBeams[\s\S]{0,200}createMeterBasedBeams/
    );
  });

  it("uses deterministic beam group IDs", () => {
    const ctx = makeEighthPair({ instrument: "piano", ids: ["z", "a"] });
    const first = createCrossStaffBeam({
      noteIds: ["z", "a"],
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    const second = createCrossStaffBeam({
      noteIds: ["a", "z"],
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    const expected = buildStableCrossStaffBeamGroupId(
      Object.values(first.crossStaffBeams.groups)[0]!.instrumentId,
      ctx.voiceId,
      ["a", "z"]
    );
    expect(String(Object.values(first.crossStaffBeams.groups)[0]!.id)).toBe(
      String(expected)
    );
    expect(String(Object.values(second.crossStaffBeams.groups)[0]!.id)).toBe(
      String(expected)
    );
  });

  it("emits CROSS_STAFF_BEAM_RENDER_UNSUPPORTED while preserving metadata", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    const created = createCrossStaffBeam({
      noteIds: ctx.notes.map((note) => note.id),
      instrumentId: "piano",
      tracks: ctx.tracks,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      document: documentSlice,
      measureBeats: 4,
    });
    const plan = preparePartMeasureVoices({
      notes: ctx.notes,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: ctx.layout,
      noteRouting: ctx.noteRouting,
      voiceRouting: ctx.voiceRouting,
      voiceDefinitions: ctx.catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      crossStaffBeams: created.crossStaffBeams,
      document: documentSlice,
    });
    expect(plan.crossStaffBeams).toHaveLength(1);

    const stave = new Stave(10, 40, 200);
    const fakeCtx = {
      openGroup: () => undefined,
      closeGroup: () => undefined,
      setFillStyle: () => undefined,
      setStrokeStyle: () => undefined,
      setLineWidth: () => undefined,
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      bezierCurveTo: () => undefined,
      stroke: () => undefined,
      fill: () => undefined,
      fillText: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      scale: () => undefined,
      clear: () => undefined,
      setFont: () => undefined,
      measureText: () => ({ width: 0 }),
    } as never;

    const { beamDiagnostics } = formatAndDrawPreparedMeasureVoices({
      voices: plan.voices.filter((voice) => voice.measureIndex === 0),
      staves: [stave, stave],
      clefs: ["treble", "bass"],
      measureMeter: "4/4",
      measureBeats: 4,
      formatWidth: 180,
      ctx: fakeCtx,
      crossStaffBeams: [
        {
          ...plan.crossStaffBeams[0]!,
          noteIds: ["missing-1", "missing-2"],
        },
      ],
    });
    expect(
      beamDiagnostics.some((d) => d.code === "CROSS_STAFF_BEAM_RENDER_UNSUPPORTED")
    ).toBe(true);
    expect(Object.keys(created.crossStaffBeams.groups)).toHaveLength(1);
  });

  it("does not mutate note content", () => {
    const ctx = makeEighthPair({ instrument: "piano" });
    const frozenTracks = freezeDeep(structuredClone(ctx.tracks));
    const frozenRouting = freezeDeep(structuredClone(ctx.noteRouting));
    const frozenVoice = freezeDeep(structuredClone(ctx.voiceRouting));
    const frozenPlacements = freezeDeep(emptyCrossStaffPlacementState());
    const frozenBeams = freezeDeep(emptyCrossStaffBeamState());
    const noteSnapshot = structuredClone(ctx.notes);
    const result = createCrossStaffBeam({
      noteIds: freezeDeep(ctx.notes.map((note) => note.id)),
      instrumentId: "piano",
      tracks: frozenTracks,
      noteRouting: frozenRouting,
      voiceRouting: frozenVoice,
      voiceDefinitions: freezeDeep(ctx.catalog.voices.slice()),
      crossStaffPlacements: frozenPlacements,
      crossStaffBeams: frozenBeams,
      document: freezeDeep(structuredClone(documentSlice)),
      measureBeats: 4,
    });
    expect(result.changed).toBe(true);
    expect(Object.keys(frozenBeams.groups)).toHaveLength(0);
    expect(frozenTracks.strings).toEqual(noteSnapshot);
  });

  it("matches Ctrl+Alt beam shortcuts", () => {
    expect(
      matchScoreShortcut(
        keyEvent({ key: "b", ctrlKey: true, altKey: true }),
        "select"
      )?.action
    ).toBe("createCrossStaffBeam");
    expect(
      matchScoreShortcut(
        keyEvent({ key: "b", ctrlKey: true, altKey: true, shiftKey: true }),
        "select"
      )?.action
    ).toBe("removeCrossStaffBeam");
  });

  it("store create/remove is one history transaction and preserves note content", () => {
    const store = useMusicStore;
    const before = store.getState();
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    const doc = structuredClone(before.orchestralDocument);
    const ctx = makeEighthPair({ instrument: "piano", ids: ["store-a", "store-b"] });
    store.setState({
      tracks: ctx.tracks,
      activeInstrument: "piano",
      activeTrack: "strings",
      selectedNoteIds: ctx.notes.map((note) => note.id),
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: ctx.noteRouting,
        voiceRouting: ctx.voiceRouting,
        crossStaffPlacements: emptyCrossStaffPlacementState(),
        crossStaffBeams: emptyCrossStaffBeamState(),
      },
    });

    store.getState().applyCrossStaffBeamCommand("create");
    expect(store.getState().historyPast).toHaveLength(1);
    expect(
      Object.keys(store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {})
    ).toHaveLength(1);
    expect(store.getState().tracks.strings[0]?.pitch).toBe("C5");
    expect(store.getState().tracks.strings[0]?.time).toBe(0);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[ctx.notes[0]!.id]
        ?.staffId
    ).toBe(ctx.home);
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[ctx.notes[0]!.id]
        ?.voiceId
    ).toBe(ctx.voiceId);

    store.getState().applyCrossStaffBeamCommand("remove");
    expect(store.getState().historyPast).toHaveLength(2);
    expect(
      Object.keys(store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {})
    ).toHaveLength(0);

    store.getState().undoNotation();
    expect(
      Object.keys(store.getState().orchestralDocument?.crossStaffBeams?.groups ?? {})
    ).toHaveLength(1);

    store.setState(before);
  });
});
