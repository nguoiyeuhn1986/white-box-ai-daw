import { beforeEach, describe, expect, it } from "vitest";
import {
  getCurrentPartPilotEditRevision,
  resetCurrentPartPilotDevMetadataForTests,
} from "@/lib/editing/commandBus";
import {
  getFullScoreInteractionSnapshot,
  resetFullScoreInteractionForTests,
  setFullScoreCaretAction,
} from "@/lib/fullScoreInteraction";
import {
  deleteFullScoreMeasureViaStore,
  duplicateFullScoreMeasureViaStore,
  insertFullScoreMeasureAfterViaStore,
  insertFullScoreMeasureBeforeViaStore,
} from "@/lib/fullScoreStructural";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit";
import { emptyVoiceRoutingState, resolvePartVoiceCatalog } from "@/lib/notation/voices";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { EMPTY_SCORE_EVENTS, type ScoreEventsState } from "@/types/scoreEvents";
import {
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
  type OrchestralScoreDocument,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";

const template = buildSymphonyStandardTemplate(asProjectId("phase-17-4a"));
const piano = template.instruments.find((instrument) => instrument.templateKey === "piano")!;
const upper = template.staves.find(
  (staff) => staff.instrumentId === piano.id && staff.staffIndex === 0
)!.id;
const lower = template.staves.find(
  (staff) => staff.instrumentId === piano.id && staff.staffIndex === 1
)!.id;
const m1 = asMeasureId("phase174a-m1");
const m2 = asMeasureId("phase174a-m2");
const systemId = asSystemId("phase174a-system");

function voiceFor(staffId: StaffId): VoiceId {
  return resolvePartVoiceCatalog({
    instrumentId: String(piano.id),
    orchestralDocument: template as never,
  })!.voices.find(
    (voice) => voice.ordinal === 1 && voice.homeStaffId === staffId
  )!.id;
}

function setup(options?: { singleMeasure?: boolean }) {
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  const notes = [
    { id: "upper-source", pitch: "C5", time: 0, staffId: upper, voiceId: voiceFor(upper) },
    { id: "lower-source", pitch: "E3", time: 0, staffId: lower, voiceId: voiceFor(lower) },
    ...(!options?.singleMeasure
      ? [{ id: "later-note", pitch: "G4", time: 4, staffId: upper, voiceId: voiceFor(upper) }]
      : []),
  ];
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
    strings: notes.map((note) =>
      createNote({
        id: note.id,
        pitch: note.pitch,
        duration: 1,
        velocity: 80,
        time: note.time,
        instrument: "piano",
        track: "strings",
        writtenDuration: "q",
      })
    ),
  };
  let scoreEvents: ScoreEventsState = structuredClone(EMPTY_SCORE_EVENTS);
  let document = {
    schemaVersion: 1,
    id: asProjectId("phase-17-4a"),
    title: "Phase 17.4A",
    timeline: {
      measures: options?.singleMeasure
        ? [{ id: m1, order: 0 }]
        : [{ id: m1, order: 0 }, { id: m2, order: 1 }],
    },
    instruments: template.instruments,
    staves: template.staves,
    groups: template.groups,
    staffTrackMappings: template.mappings,
    noteRouting,
    voiceRouting,
  } as unknown as OrchestralScoreDocument;
  let history = 0;
  const hooks: FullScoreEditStoreHooks = {
    getTracks: () => tracks,
    getScoreEvents: () => scoreEvents,
    getDocument: () => document,
    pushHistory: () => { history += 1; },
    setScoreState: (patch) => {
      tracks = patch.tracks;
      document = patch.orchestralDocument;
      if (patch.scoreEvents) scoreEvents = patch.scoreEvents;
    },
    runValidation: () => undefined,
  };
  setFullScoreCaretAction({
    instrumentId: piano.id,
    staffId: upper,
    measureId: m1,
    systemId,
    position: { numerator: 0, denominator: 1 },
    affinity: "nearest",
    visible: true,
  });
  return {
    hooks,
    tracks: () => tracks,
    document: () => document,
    history: () => history,
  };
}

beforeEach(() => {
  resetCurrentPartPilotDevMetadataForTests();
  resetFullScoreInteractionForTests();
});

describe("Phase 17.4A atomic measure structure", () => {
  it.each([
    ["before", insertFullScoreMeasureBeforeViaStore],
    ["after", insertFullScoreMeasureAfterViaStore],
  ] as const)("inserts a measure %s across the complete score topology", (_label, command) => {
    const state = setup();
    const beforeIds = state.document().timeline.measures.map((measure) => String(measure.id));
    const revision = getCurrentPartPilotEditRevision();
    const result = command(state.hooks);
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("applied");
    const timeline = state.document().timeline.measures;
    expect(timeline).toHaveLength(3);
    expect(timeline.map((measure) => measure.order)).toEqual([0, 1, 2]);
    const created = timeline.find((measure) => !beforeIds.includes(String(measure.id)))!;
    expect(created).toBeTruthy();
    expect(state.document().staves).toHaveLength(template.staves.length);
    expect(getCurrentPartPilotEditRevision()).toBe(revision + 1);
    expect(state.history()).toBe(1);
    expect(getFullScoreInteractionSnapshot().caret?.measureId).toBeTruthy();
  });

  it("duplicates a multi-staff measure with new identities in one transaction", () => {
    const state = setup();
    const revision = getCurrentPartPilotEditRevision();
    const result = duplicateFullScoreMeasureViaStore(state.hooks);
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("applied");
    const timeline = state.document().timeline.measures;
    expect(timeline).toHaveLength(3);
    const duplicateId = timeline.find((measure) => measure.order === 1)!.id;
    expect(duplicateId).not.toBe(m1);
    const duplicated = state.tracks().strings.filter((note) => note.time === 4);
    expect(duplicated.map((note) => note.pitch).sort()).toEqual(["C5", "E3"]);
    expect(duplicated.every((note) => !["upper-source", "lower-source"].includes(note.id))).toBe(true);
    expect(new Set(duplicated.map((note) => String(state.document().noteRouting.assignments[note.id]?.staffId)))).toEqual(
      new Set([String(upper), String(lower)])
    );
    expect(state.tracks().strings.find((note) => note.id === "later-note")?.time).toBe(8);
    expect(getFullScoreInteractionSnapshot().caret?.measureId).toBe(duplicateId);
    expect(getCurrentPartPilotEditRevision()).toBe(revision + 1);
    expect(state.history()).toBe(1);
  });

  it("deletes a contentful measure atomically and removes every dependent route", () => {
    const state = setup();
    const revision = getCurrentPartPilotEditRevision();
    const result = deleteFullScoreMeasureViaStore(state.hooks, {
      contentPolicy: "deleteContents",
      confirmDestructive: true,
    });
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("applied");
    expect(state.document().timeline.measures).toHaveLength(1);
    expect(state.document().timeline.measures[0]!.id).toBe(m2);
    expect(state.tracks().strings.map((note) => [note.id, note.time])).toEqual([
      ["later-note", 0],
    ]);
    expect(state.document().noteRouting.assignments["upper-source"]).toBeUndefined();
    expect(state.document().voiceRouting?.assignments["lower-source"]).toBeUndefined();
    expect(getFullScoreInteractionSnapshot().caret?.measureId).toBe(m2);
    expect(getCurrentPartPilotEditRevision()).toBe(revision + 1);
    expect(state.history()).toBe(1);
  });

  it("rejects duplicate atomically when any source identity is incomplete", () => {
    const state = setup();
    const invalid = state.tracks().strings.find((note) => note.id === "lower-source")!;
    invalid.instrument = "missing-instrument";
    delete state.document().noteRouting.assignments[invalid.id];
    delete state.document().voiceRouting!.assignments[invalid.id];
    const beforeDocument = structuredClone(state.document());
    const beforeTracks = structuredClone(state.tracks());
    const beforeCaret = getFullScoreInteractionSnapshot().caret;
    const revision = getCurrentPartPilotEditRevision();

    const result = duplicateFullScoreMeasureViaStore(state.hooks);

    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (entry) => entry.code === "DUPLICATE_MEASURE_IDENTITY_INCOMPLETE"
      )
    ).toBe(true);
    expect(state.document()).toEqual(beforeDocument);
    expect(state.tracks()).toEqual(beforeTracks);
    expect(getFullScoreInteractionSnapshot().caret).toEqual(beforeCaret);
    expect(getCurrentPartPilotEditRevision()).toBe(revision);
    expect(state.history()).toBe(0);
  });

  it("rejects deleting the final measure with +0/+0 and no partial mutation", () => {
    const state = setup({ singleMeasure: true });
    const beforeDocument = structuredClone(state.document());
    const beforeTracks = structuredClone(state.tracks());
    const beforeCaret = getFullScoreInteractionSnapshot().caret;
    const revision = getCurrentPartPilotEditRevision();
    const result = deleteFullScoreMeasureViaStore(state.hooks, {
      contentPolicy: "deleteContents",
      confirmDestructive: true,
    });
    expect(result.status).toBe("rejected");
    expect(result.diagnostics.some((entry) => entry.code === "DELETE_MEASURE_LAST_MEASURE")).toBe(true);
    expect(state.document()).toEqual(beforeDocument);
    expect(state.tracks()).toEqual(beforeTracks);
    expect(getFullScoreInteractionSnapshot().caret).toEqual(beforeCaret);
    expect(getCurrentPartPilotEditRevision()).toBe(revision);
    expect(state.history()).toBe(0);
  });
});
