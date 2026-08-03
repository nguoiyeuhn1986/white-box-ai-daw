import { beforeEach, describe, expect, it } from "vitest";
import {
  getCurrentPartPilotEditRevision,
  resetCurrentPartPilotDevMetadataForTests,
} from "@/lib/editing/commandBus";
import {
  resetFullScoreInteractionForTests,
  selectFullScoreRangeAction,
  setFullScoreCaretAction,
  setFullScoreRangeUniverse,
  type FullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction";
import {
  copyFullScoreSelectionViaStore,
  cutFullScoreSelectionViaStore,
  duplicateFullScoreRangeViaStore,
  getFullScoreClipboardFragmentStore,
  pasteFullScoreClipboardViaStore,
  resetFullScoreClipboardFragmentStoreForTests,
  type FullScoreEditStoreHooks,
} from "@/lib/fullScoreEdit";
import { emptyVoiceRoutingState, resolvePartVoiceCatalog } from "@/lib/notation/voices";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { createNote, emptyTracks, type Note, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asSystemId,
  type InstrumentId,
  type MeasureId,
  type OrchestralScoreDocument,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";

const template = buildSymphonyStandardTemplate(asProjectId("phase-17-3b"));
const piano = template.instruments.find((instrument) => instrument.templateKey === "piano")!;
const upper = template.staves.find(
  (staff) => staff.instrumentId === piano.id && staff.staffIndex === 0
)!.id;
const lower = template.staves.find(
  (staff) => staff.instrumentId === piano.id && staff.staffIndex === 1
)!.id;
const measures = [asMeasureId("m1"), asMeasureId("m2"), asMeasureId("m3")];
const systemId = asSystemId("system-clipboard");

function voiceFor(instrumentId: InstrumentId, staffId: StaffId): VoiceId {
  return resolvePartVoiceCatalog({
    instrumentId: String(instrumentId),
    orchestralDocument: template as never,
  })!.voices.find(
    (voice) => voice.ordinal === 1 && String(voice.homeStaffId) === String(staffId)
  )!.id;
}

type ClipboardFixture = {
  hooks: FullScoreEditStoreHooks;
  tracks(): Tracks;
  history(): number;
  document(): OrchestralScoreDocument;
};

function setup(
  notes: Array<Note & { staffId: StaffId; voiceId: VoiceId }>,
  timelineMeasures: readonly MeasureId[] = measures
): ClipboardFixture {
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const note of notes) {
    noteRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      staffId: note.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[note.id] = {
      noteId: asNoteId(note.id),
      voiceId: note.voiceId,
      origin: "explicit",
    };
  }
  let tracks: Tracks = {
    ...emptyTracks(),
    strings: notes.map((note) => createNote(note)),
  };
  let document = {
    schemaVersion: 1,
    id: asProjectId("phase-17-3b"),
    title: "Phase 17.3B",
    instruments: template.instruments,
    staves: template.staves,
    groups: template.groups,
    staffTrackMappings: template.mappings,
    timeline: {
      measures: timelineMeasures.map((id, order) => ({ id, order })),
    },
    noteRouting,
    voiceRouting,
  } as unknown as OrchestralScoreDocument;
  let history = 0;
  const hooks: FullScoreEditStoreHooks = {
    getTracks: () => tracks,
    getScoreEvents: () => ({}) as never,
    getDocument: () => document,
    pushHistory: () => { history += 1; },
    setScoreState: (patch) => {
      tracks = patch.tracks;
      document = patch.orchestralDocument;
    },
    runValidation: () => undefined,
  };
  return { hooks, tracks: () => tracks, history: () => history, document: () => document };
}

function pianoNotes(): Array<Note & { staffId: StaffId; voiceId: VoiceId }> {
  const upperVoice = voiceFor(piano.id, upper);
  const lowerVoice = voiceFor(piano.id, lower);
  return [
    { ...createNote({ id: "chord-c", pitch: "C4", duration: 1, velocity: 80, time: 0, instrument: "piano", writtenDuration: "q" }), staffId: upper, voiceId: upperVoice },
    { ...createNote({ id: "chord-f-sharp", pitch: "F#4", duration: 1, velocity: 80, time: 0, instrument: "piano", writtenDuration: "q" }), staffId: upper, voiceId: upperVoice },
    { ...createNote({ id: "upper-rest", pitch: "B4", duration: 1, velocity: 0, time: 1, instrument: "piano", writtenDuration: "q" }), staffId: upper, voiceId: upperVoice },
    { ...createNote({ id: "bass-note", pitch: "E3", duration: 1, velocity: 80, time: 0, instrument: "piano", writtenDuration: "q" }), staffId: lower, voiceId: lowerVoice },
  ];
}

function selectAll(notes: Array<Note & { staffId: StaffId; voiceId: VoiceId }>): void {
  const universe: FullScoreRangeUniverse = {
    staffTopology: [
      { staffId: upper, instrumentId: piano.id, scoreOrder: 0, visible: true },
      { staffId: lower, instrumentId: piano.id, scoreOrder: 1, visible: true },
    ],
    visibleInstrumentIds: [String(piano.id)],
    measureOrderById: new Map([[String(measures[0]), 0]]),
    notes: notes.map((note) => ({
      noteId: asNoteId(note.id),
      eventId: `${note.velocity <= 0 ? "rest" : "note"}:${note.id}`,
      voiceId: note.voiceId,
      instrumentId: piano.id,
      staffId: note.staffId,
      measureId: measures[0],
      systemId,
      position: { numerator: note.time, denominator: 4 },
    })),
  };
  setFullScoreRangeUniverse(universe);
  selectFullScoreRangeAction({
    start: { instrumentId: piano.id, staffId: upper, measureId: measures[0], systemId, position: { numerator: 0, denominator: 1 } },
    end: { instrumentId: piano.id, staffId: lower, measureId: measures[0], systemId, position: { numerator: 1, denominator: 4 } },
    instrumentIds: [piano.id],
    staffIds: [upper, lower],
  });
}

function placeCaret(instrumentId: InstrumentId, staffId: StaffId, measureId: MeasureId, position = { numerator: 0, denominator: 1 }): void {
  setFullScoreCaretAction({ instrumentId, staffId, measureId, systemId, position, affinity: "nearest", visible: true });
}

beforeEach(() => {
  resetCurrentPartPilotDevMetadataForTests();
  resetFullScoreInteractionForTests();
  resetFullScoreClipboardFragmentStoreForTests();
});

describe("Phase 17.3B transactional Full Score clipboard", () => {
  it("copies chord, accidental, rest, voice and relative time by value with +0/+0", () => {
    const notes = pianoNotes();
    const state = setup(notes);
    selectAll(notes);
    const revision = getCurrentPartPilotEditRevision();
    expect(copyFullScoreSelectionViaStore(state.hooks)?.status).toBe("applied");
    const firstRead = getFullScoreClipboardFragmentStore().read()!;
    expect(firstRead.notes).toHaveLength(4);
    expect(firstRead.notes.filter((entry) => entry.relativePosition.numerator === 0)).toHaveLength(3);
    expect(firstRead.notes.find((entry) => entry.note.pitch === "F#4")?.note.pitch).toBe("F#4");
    expect(firstRead.notes.find((entry) => entry.sourceNoteId === "upper-rest")?.note.velocity).toBe(0);
    expect(new Set(firstRead.notes.map((entry) => String(entry.sourceVoiceId))).size).toBe(2);
    firstRead.notes[0]!.note.pitch = "A0";
    expect(getFullScoreClipboardFragmentStore().read()!.notes[0]!.note.pitch).not.toBe("A0");
    expect(getCurrentPartPilotEditRevision()).toBe(revision);
    expect(state.history()).toBe(0);
  });

  it("cuts only after a successful copy in one musical transaction", () => {
    const notes = pianoNotes();
    const state = setup(notes);
    selectAll(notes);
    const revision = getCurrentPartPilotEditRevision();
    const cut = cutFullScoreSelectionViaStore(state.hooks);
    expect(cut?.status, JSON.stringify(cut?.diagnostics)).toBe("applied");
    expect(state.tracks().strings).toHaveLength(0);
    expect(getFullScoreClipboardFragmentStore().read()!.notes).toHaveLength(4);
    expect(getCurrentPartPilotEditRevision()).toBe(revision + 1);
    expect(state.history()).toBe(1);
  });

  it("pastes atomically with new IDs while preserving chord/rest/rhythm topology", () => {
    const notes = pianoNotes();
    const state = setup(notes);
    selectAll(notes);
    copyFullScoreSelectionViaStore(state.hooks);
    placeCaret(piano.id, upper, measures[1]);
    const revision = getCurrentPartPilotEditRevision();
    const paste = pasteFullScoreClipboardViaStore(state.hooks);
    expect(paste?.status, JSON.stringify(paste?.diagnostics)).toBe("applied");
    const pasted = state.tracks().strings.filter((note) => !notes.some((source) => source.id === note.id));
    expect(pasted).toHaveLength(4);
    expect(pasted.every((note) => !notes.some((source) => source.id === note.id))).toBe(true);
    expect(pasted.filter((note) => note.time === 4).map((note) => note.pitch).sort()).toEqual(["C4", "E3", "F#4"]);
    expect(pasted.find((note) => note.velocity === 0)).toMatchObject({ time: 5, velocity: 0 });
    expect(getCurrentPartPilotEditRevision()).toBe(revision + 1);
    expect(state.history()).toBe(1);
  });

  it("duplicates through the same typed projection in one transaction", () => {
    const notes = pianoNotes();
    const state = setup(notes);
    selectAll(notes);
    placeCaret(piano.id, upper, measures[1]);
    const revision = getCurrentPartPilotEditRevision();
    const duplicate = duplicateFullScoreRangeViaStore(state.hooks);
    expect(duplicate?.status, JSON.stringify(duplicate?.diagnostics)).toBe("applied");
    expect(state.tracks().strings).toHaveLength(8);
    expect(getCurrentPartPilotEditRevision()).toBe(revision + 1);
    expect(state.history()).toBe(1);
  });

  it("keeps canonical sounding pitch when pasting to a transposing instrument", () => {
    const clarinet = template.instruments.find((instrument) => instrument.templateKey.includes("clarinet"))!;
    const flute = template.instruments.find((instrument) => instrument.templateKey.includes("flute"))!;
    const clarinetStaff = template.staves.find((staff) => staff.instrumentId === clarinet.id)!;
    const fluteStaff = template.staves.find((staff) => staff.instrumentId === flute.id)!;
    const source = [{
      ...createNote({ id: "clarinet-sounding", pitch: "C4", duration: 1, velocity: 80, time: 0, instrument: clarinet.templateKey, writtenDuration: "q" }),
      staffId: clarinetStaff.id,
      voiceId: voiceFor(clarinet.id, clarinetStaff.id),
    }];
    const state = setup(source);
    setFullScoreRangeUniverse({
      staffTopology: [{ staffId: clarinetStaff.id, instrumentId: clarinet.id, scoreOrder: 0, visible: true }],
      visibleInstrumentIds: [String(clarinet.id)],
      measureOrderById: new Map([[String(measures[0]), 0]]),
      notes: [{ noteId: asNoteId(source[0].id), eventId: `note:${source[0].id}`, voiceId: source[0].voiceId, instrumentId: clarinet.id, staffId: clarinetStaff.id, measureId: measures[0], systemId, position: { numerator: 0, denominator: 1 } }],
    });
    selectFullScoreRangeAction({
      start: { instrumentId: clarinet.id, staffId: clarinetStaff.id, measureId: measures[0], systemId, position: { numerator: 0, denominator: 1 } },
      end: { instrumentId: clarinet.id, staffId: clarinetStaff.id, measureId: measures[0], systemId, position: { numerator: 0, denominator: 1 } },
      instrumentIds: [clarinet.id], staffIds: [clarinetStaff.id],
    });
    copyFullScoreSelectionViaStore(state.hooks);
    placeCaret(flute.id, fluteStaff.id, measures[1]);
    const paste = pasteFullScoreClipboardViaStore(state.hooks);
    expect(paste?.status, JSON.stringify(paste?.diagnostics)).toBe("applied");
    expect(state.tracks().strings.find((note) => note.id !== source[0].id)?.pitch).toBe("C4");
  });

  it.each([
    ["missing target topology", asStaffId("missing-staff"), measures[1], { numerator: 0, denominator: 1 }],
    ["measure overfill", upper, measures[0], { numerator: 7, denominator: 8 }],
  ] as const)("rejects %s without partial mutation or history", (_label, staffId, measureId, position) => {
    const notes = pianoNotes().map((note) => ({ ...note, duration: 2, writtenDuration: "h" as const }));
    const state = setup(notes, [measures[0]]);
    selectAll(notes);
    copyFullScoreSelectionViaStore(state.hooks);
    const before = structuredClone(state.tracks());
    const revision = getCurrentPartPilotEditRevision();
    placeCaret(piano.id, staffId, measureId, position);
    expect(pasteFullScoreClipboardViaStore(state.hooks)?.status).toBe("rejected");
    expect(state.tracks()).toEqual(before);
    expect(getCurrentPartPilotEditRevision()).toBe(revision);
    expect(state.history()).toBe(0);
  });
});
