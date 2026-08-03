import { beforeEach, describe, expect, it } from "vitest";
import {
  getCurrentPartPilotEditRevision,
  resetCurrentPartPilotDevMetadataForTests,
} from "@/lib/editing/commandBus";
import {
  getFullScoreInteractionSnapshot,
  resetFullScoreInteractionForTests,
  selectFullScoreRangeAction,
  setFullScoreRangeUniverse,
  type FullScoreMusicalPosition,
  type FullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction";
import {
  deleteFullScoreSelectionViaStore,
  resolveFullScoreRepitchKeyboardIntent,
  transposeFullScoreSelectionViaStore,
  type FullScoreEditStoreHooks,
  type FullScoreSelectionTransposeInterval,
} from "@/lib/fullScoreEdit";
import { emptyVoiceRoutingState, resolvePartVoiceCatalog } from "@/lib/notation/voices";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  resetScoreEditorViewForTests,
  setScorePitchMode,
} from "@/lib/scoreEditorViewStore";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
  type OrchestralScoreDocument,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";

const template = buildSymphonyStandardTemplate(asProjectId("phase-17-3a"));
const templateDocument = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};
const measureId = asMeasureId("measure-1");
const systemId = asSystemId("system-1");
const instrumentId = asInstrumentId("piano");
const upper = findStaffForLegacyInstrument(templateDocument, "piano", 0)!;
const lower = findStaffForLegacyInstrument(templateDocument, "piano", 1)!;

function voiceFor(staffId: StaffId): VoiceId {
  return resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: template as never,
  })!.voices.find(
    (voice) => voice.ordinal === 1 && String(voice.homeStaffId) === String(staffId)
  )!.id;
}

function position(staffId: StaffId): FullScoreMusicalPosition {
  return {
    instrumentId,
    staffId,
    measureId,
    systemId,
    position: { numerator: 0, denominator: 1 },
  };
}

function setup(options?: { invalidSelectedPitch?: boolean; omitVoiceRouting?: boolean }) {
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  const selected = [
    { id: "upper-note", staffId: upper, pitch: "C5" },
    { id: "lower-note", staffId: lower, pitch: options?.invalidSelectedPitch ? "invalid" : "E3" },
  ];
  for (const note of selected) {
    noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: note.staffId,
      origin: "explicit",
    };
    if (!options?.omitVoiceRouting) {
      voiceRouting.assignments[note.id] = {
        noteId: asNoteId(note.id),
        voiceId: voiceFor(note.staffId),
        origin: "explicit",
      };
    }
  }
  const document = {
    instruments: template.instruments,
    staves: template.staves,
    staffTrackMappings: template.mappings,
    timeline: { measures: [{ id: measureId, order: 0 }] },
    noteRouting,
    voiceRouting,
  } as OrchestralScoreDocument;
  let tracks: Tracks = {
    ...emptyTracks(),
    strings: [
      ...selected.map((note) =>
        createNote({
          id: note.id,
          pitch: note.pitch,
          duration: 1,
          time: 0,
          instrument: "piano",
          velocity: 80,
        })
      ),
      createNote({
        id: "outside-note",
        pitch: "G4",
        duration: 1,
        time: 1,
        instrument: "piano",
        velocity: 80,
      }),
    ],
  };
  let liveDocument = document;
  let historyCount = 0;
  const hooks: FullScoreEditStoreHooks = {
    getTracks: () => tracks,
    getScoreEvents: () => ({}) as never,
    getDocument: () => liveDocument,
    pushHistory: () => { historyCount += 1; },
    setScoreState: (patch) => {
      tracks = patch.tracks;
      liveDocument = patch.orchestralDocument;
    },
    runValidation: () => undefined,
  };
  const universe: FullScoreRangeUniverse = {
    staffTopology: [
      { staffId: upper, instrumentId, scoreOrder: 0, visible: true },
      { staffId: lower, instrumentId, scoreOrder: 1, visible: true },
    ],
    visibleInstrumentIds: [String(instrumentId)],
    measureOrderById: new Map([[String(measureId), 0]]),
    notes: selected.map((note) => ({
      noteId: asNoteId(note.id),
      eventId: `event:${note.id}`,
      voiceId: voiceFor(note.staffId),
      instrumentId,
      staffId: note.staffId,
      measureId,
      systemId,
      position: { numerator: 0, denominator: 1 },
    })),
  };
  setFullScoreRangeUniverse(universe);
  selectFullScoreRangeAction({
    start: position(upper),
    end: position(lower),
    instrumentIds: [instrumentId],
    staffIds: [upper, lower],
  });
  return {
    hooks,
    tracks: () => tracks,
    history: () => historyCount,
  };
}

beforeEach(() => {
  resetCurrentPartPilotDevMetadataForTests();
  resetFullScoreInteractionForTests();
  resetScoreEditorViewForTests();
});

describe("Phase 17.3A atomic multi-staff editing", () => {
  it("builds a two-staff semantic range with complete stable identities", () => {
    setup();
    const selection = getFullScoreInteractionSnapshot().selection;
    expect(selection.mode).toBe("range");
    expect(selection.selectedEntities).toHaveLength(2);
    expect(selection.selectedEntities.map((entity) => String(entity.staffId))).toEqual([
      String(upper),
      String(lower),
    ]);
    expect(selection.selectedEntities.every((entity) =>
      entity.type === "note" && Boolean(entity.eventId && entity.noteId && entity.voiceId && entity.position)
    )).toBe(true);
    expect(JSON.stringify(selection)).not.toMatch(/clientX|clientY|bounds|svg|arrayIndex/);
  });

  it("deletes both staffs in one transaction and leaves unrelated notes intact", () => {
    const state = setup();
    const before = getCurrentPartPilotEditRevision();
    const result = deleteFullScoreSelectionViaStore(state.hooks);
    expect(result?.status).toBe("applied");
    expect(result?.execution).toMatchObject({ historyEntryCreated: true, revisionIncremented: true });
    expect(state.tracks().strings.map((note) => note.id)).toEqual(["outside-note"]);
    expect(getCurrentPartPilotEditRevision()).toBe(before + 1);
    expect(state.history()).toBe(1);
  });

  it.each<[{ label: string; interval: FullScoreSelectionTransposeInterval; pitches: string[] }]>([
    [{ label: "chromatic up", interval: { type: "chromatic", semitones: 1 }, pitches: ["C#5", "F3"] }],
    [{ label: "chromatic down", interval: { type: "chromatic", semitones: -1 }, pitches: ["B4", "D#3"] }],
    [{ label: "diatonic up", interval: { type: "diatonic", steps: 1, direction: "up" }, pitches: ["D5", "F3"] }],
    [{ label: "diatonic down", interval: { type: "diatonic", steps: 1, direction: "down" }, pitches: ["B4", "D3"] }],
    [{ label: "octave up", interval: { type: "chromatic", semitones: 12 }, pitches: ["C6", "E4"] }],
    [{ label: "octave down", interval: { type: "chromatic", semitones: -12 }, pitches: ["C4", "E2"] }],
  ])("repitches $label atomically while preserving routing and rhythm", ({ interval, pitches }) => {
    const state = setup();
    const routingBefore = structuredClone(state.hooks.getDocument()!.noteRouting);
    const before = getCurrentPartPilotEditRevision();
    const result = transposeFullScoreSelectionViaStore(state.hooks, interval);
    expect(result?.status).toBe("applied");
    expect(state.tracks().strings.slice(0, 2).map((note) => note.pitch)).toEqual(pitches);
    expect(state.tracks().strings.map((note) => [note.id, note.time, note.duration])).toEqual([
      ["upper-note", 0, 1], ["lower-note", 0, 1], ["outside-note", 1, 1],
    ]);
    expect(state.hooks.getDocument()!.noteRouting).toEqual(routingBefore);
    expect(getCurrentPartPilotEditRevision()).toBe(before + 1);
    expect(state.history()).toBe(1);
  });

  it("rejects every target when one selected pitch is invalid without selection drift", () => {
    const state = setup({ invalidSelectedPitch: true });
    const beforeTracks = structuredClone(state.tracks());
    const beforeSelection = getFullScoreInteractionSnapshot().selection;
    const before = getCurrentPartPilotEditRevision();
    const result = transposeFullScoreSelectionViaStore(state.hooks, {
      type: "chromatic",
      semitones: 1,
    });
    expect(result).toBeNull();
    expect(state.tracks()).toEqual(beforeTracks);
    expect(getCurrentPartPilotEditRevision()).toBe(before);
    expect(state.history()).toBe(0);
    expect(getFullScoreInteractionSnapshot().selection).toEqual(beforeSelection);
  });

  it("deletes a legacy range after consecutive repitches with fallback voice routing", () => {
    const state = setup({ omitVoiceRouting: true });
    for (const interval of [
      { type: "chromatic", semitones: 1 },
      { type: "diatonic", steps: 1, direction: "up" },
      { type: "chromatic", semitones: -12 },
    ] as FullScoreSelectionTransposeInterval[]) {
      expect(transposeFullScoreSelectionViaStore(state.hooks, interval)?.status).toBe("applied");
    }
    const result = deleteFullScoreSelectionViaStore(state.hooks);
    expect(result?.status, JSON.stringify(result?.diagnostics)).toBe("applied");
  });

  it("treats Written/Concert as projection only for canonical transpose", () => {
    const state = setup();
    const before = getCurrentPartPilotEditRevision();
    setScorePitchMode("written");
    expect(
      transposeFullScoreSelectionViaStore(state.hooks, {
        type: "chromatic",
        semitones: 1,
      })?.status
    ).toBe("applied");
    expect(state.tracks().strings.slice(0, 2).map((note) => note.pitch)).toEqual([
      "C#5",
      "F3",
    ]);
    setScorePitchMode("concert");
    expect(getCurrentPartPilotEditRevision()).toBe(before + 1);
    expect(state.history()).toBe(1);
  });

  it("maps chromatic, diatonic and octave command priority explicitly", () => {
    const base = { key: "ArrowUp", ctrlKey: true, metaKey: false };
    expect(resolveFullScoreRepitchKeyboardIntent({ ...base, altKey: false, shiftKey: false })?.kind).toBe("chromatic");
    expect(resolveFullScoreRepitchKeyboardIntent({ ...base, altKey: true, shiftKey: false })?.kind).toBe("diatonic");
    expect(resolveFullScoreRepitchKeyboardIntent({ ...base, altKey: false, shiftKey: true })).toEqual({
      kind: "octave",
      interval: { type: "chromatic", semitones: 12 },
    });
    expect(resolveFullScoreRepitchKeyboardIntent({ ...base, altKey: true, shiftKey: true })).toBeNull();
  });
});
