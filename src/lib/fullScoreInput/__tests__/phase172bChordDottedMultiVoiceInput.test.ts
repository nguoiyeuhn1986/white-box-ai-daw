import { beforeEach, describe, expect, it } from "vitest";
import {
  asEditRevision,
  createInMemoryEditHistoryAdapter,
  getCurrentPartPilotEditRevision,
  resetCurrentPartPilotDevMetadataForTests,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { createVisibleFullScoreCaret } from "@/lib/fullScoreInteraction/caretNavigation";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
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
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import {
  commitFullScoreChordInput,
  commitFullScoreNoteInput,
  createFullScoreEditSession,
  fullScoreDurationFitsWithinCapacity,
  resolveFullScoreInputAuthorityTarget,
  type FullScoreInputDuration,
  type FullScorePitchInput,
} from "@/lib/fullScoreInput";

const template = buildSymphonyStandardTemplate(asProjectId("phase-17-2b"));
const MEASURE = asMeasureId("measure-1");
const SYSTEM = asSystemId("system-1");
const document = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
  noteRouting: emptyNoteRoutingState(),
  voiceRouting: emptyVoiceRoutingState(),
  timeline: {
    measures: [
      {
        id: MEASURE,
        order: 0,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
    ],
  },
} as OrchestralScoreDocument;

const pianoStaff = (index: 0 | 1) =>
  findStaffForLegacyInstrument(document, "piano", index)!;

function voiceFor(staffId: StaffId, ordinal: 1 | 2): VoiceId {
  const voice = resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: document,
  })!.voices.find(
    (candidate) =>
      candidate.enabled &&
      candidate.ordinal === ordinal &&
      String(candidate.homeStaffId) === String(staffId)
  );
  if (!voice) throw new Error(`Voice ${ordinal} unavailable for ${staffId}`);
  return voice.id;
}

function caret(staffId: StaffId, numerator = 0, denominator = 4) {
  return createVisibleFullScoreCaret({
    instrumentId: asInstrumentId("piano"),
    staffId,
    measureId: MEASURE,
    systemId: SYSTEM,
    position: { numerator, denominator },
  });
}

function emptySnapshot(): CommandBusHistoryState {
  return {
    editRevision: asEditRevision(getCurrentPartPilotEditRevision()),
    engravingMetaFingerprint: "phase-17-2b-empty",
    tracks: emptyTracks(),
    scoreEvents: {
      tempoEvents: [],
      keySignatureEvents: [],
      timeSignatureEvents: [],
      clefEvents: [],
      rehearsalMarkEvents: [],
    },
    noteRouting: emptyNoteRoutingState(),
    voiceRouting: emptyVoiceRoutingState(),
  };
}

const measures = [{ id: MEASURE, order: 0 }];
const measureCatalog = [{ id: MEASURE, order: 0, systemId: SYSTEM }];
const meterMap = new Map([
  [MEASURE, { numerator: 4, denominator: 4 }],
]);
const voiceDefinitions = resolvePartVoiceCatalog({
  instrumentId: "piano",
  orchestralDocument: document,
})!.voices;

function commitNote(input: {
  state: CommandBusHistoryState;
  staffId: StaffId;
  voiceId: VoiceId;
  noteId: string;
  position?: { numerator: number; denominator: number };
  duration?: FullScoreInputDuration;
  eventKind?: "note" | "rest";
  pitch?: FullScorePitchInput;
}) {
  const position = input.position ?? { numerator: 0, denominator: 4 };
  const targetCaret = caret(
    input.staffId,
    position.numerator,
    position.denominator
  );
  const history = createInMemoryEditHistoryAdapter();
  const result = commitFullScoreNoteInput({
    snapshot: input.state,
    document,
    voiceDefinitions,
    measures,
    measureCatalog,
    measureBeats: 4,
    timeline: document.timeline,
    meterMap,
    session: createFullScoreEditSession({
      caret: targetCaret,
      voiceId: input.voiceId,
      mode: input.eventKind ?? "note",
      duration: input.duration ?? { base: "quarter", dots: 0 },
    }),
    caret: targetCaret,
    selection: createEmptyFullScoreSelection(),
    pitch: input.pitch ?? { step: "C", octave: 4 },
    noteId: asNoteId(input.noteId),
    activeInstrumentId: asInstrumentId("piano"),
    historyAdapter: history,
    eventKind: input.eventKind,
  });
  return { result, history };
}

function commitChord(input: {
  state: CommandBusHistoryState;
  staffId: StaffId;
  voiceId: VoiceId;
  noteIds: readonly string[];
  pitches: readonly FullScorePitchInput[];
  position?: { numerator: number; denominator: number };
  duration?: FullScoreInputDuration;
}) {
  const position = input.position ?? { numerator: 0, denominator: 4 };
  const targetCaret = caret(
    input.staffId,
    position.numerator,
    position.denominator
  );
  const history = createInMemoryEditHistoryAdapter();
  const result = commitFullScoreChordInput({
    snapshot: input.state,
    document,
    voiceDefinitions,
    measures,
    measureCatalog,
    measureBeats: 4,
    timeline: document.timeline,
    meterMap,
    session: createFullScoreEditSession({
      caret: targetCaret,
      voiceId: input.voiceId,
      mode: "chord",
      duration: input.duration ?? { base: "quarter", dots: 0 },
    }),
    caret: targetCaret,
    selection: createEmptyFullScoreSelection(),
    pitches: input.pitches,
    noteIds: input.noteIds.map(asNoteId),
    activeInstrumentId: asInstrumentId("piano"),
    historyAdapter: history,
  });
  return { result, history };
}

beforeEach(() => {
  resetCurrentPartPilotDevMetadataForTests();
});

describe("Phase 17.2B chord, dotted-duration, and multi-voice input", () => {
  it("commits a dotted chord atomically with one revision and one history entry", () => {
    const before = getCurrentPartPilotEditRevision();
    const { result, history } = commitChord({
      state: emptySnapshot(),
      staffId: pianoStaff(0),
      voiceId: voiceFor(pianoStaff(0), 1),
      noteIds: ["chord-c", "chord-e", "chord-g"],
      pitches: [
        { step: "C", octave: 5 },
        { step: "E", octave: 5 },
        { step: "G", octave: 5 },
      ],
      position: { numerator: 1, denominator: 4 },
      duration: { base: "quarter", dots: 1 },
    });

    expect(result.status).toBe("applied");
    expect(result.commandCount).toBe(1);
    expect(result.execution).toMatchObject({
      historyEntryCreated: true,
      revisionIncremented: true,
    });
    expect(result.execution?.state.tracks.strings).toHaveLength(3);
    expect(
      result.execution?.state.tracks.strings.every(
        (note) => note.time === 1 && note.duration === 1.5 && note.dotted
      )
    ).toBe(true);
    expect(result.post.selection.selectedEntities[0]).toMatchObject({
      type: "chord",
      voiceId: voiceFor(pianoStaff(0), 1),
      position: { numerator: 1, denominator: 4 },
    });
    expect(getCurrentPartPilotEditRevision()).toBe(before + 1);
    expect(history.getPastLength()).toBe(1);
  });

  it("rejects an invalid chord member without partial state, revision, history, or caret movement", () => {
    const state = emptySnapshot();
    const targetCaret = caret(pianoStaff(0));
    const before = getCurrentPartPilotEditRevision();
    const { result, history } = commitChord({
      state,
      staffId: pianoStaff(0),
      voiceId: voiceFor(pianoStaff(0), 1),
      noteIds: ["valid", "invalid"],
      pitches: [
        { step: "D", octave: 5 },
        { step: "H" as "C", octave: 5 },
      ],
    });

    expect(result.status).toBe("rejected");
    expect(result.execution?.state.tracks).toEqual(state.tracks);
    expect(result.execution?.state.noteRouting).toEqual(state.noteRouting);
    expect(result.execution?.state.voiceRouting).toEqual(state.voiceRouting);
    expect(result.execution?.state.tracks.strings).toHaveLength(0);
    expect(result.post.caret).toEqual(targetCaret);
    expect(result.post.selection).toEqual(createEmptyFullScoreSelection());
    expect(getCurrentPartPilotEditRevision()).toBe(before);
    expect(history.getPastLength()).toBe(0);
  });

  it("uses exact rational dotted capacity and rejects overfill before execution", () => {
    expect(
      fullScoreDurationFitsWithinCapacity({
        position: { numerator: 5, denominator: 8 },
        duration: { base: "quarter", dots: 1 },
        capacity: { numerator: 1, denominator: 1 },
      })
    ).toBe(true);
    expect(
      fullScoreDurationFitsWithinCapacity({
        position: { numerator: 3, denominator: 4 },
        duration: { base: "quarter", dots: 1 },
        capacity: { numerator: 1, denominator: 1 },
      })
    ).toBe(false);

    const before = getCurrentPartPilotEditRevision();
    const { result, history } = commitChord({
      state: emptySnapshot(),
      staffId: pianoStaff(0),
      voiceId: voiceFor(pianoStaff(0), 1),
      noteIds: ["over-a", "over-b"],
      pitches: [
        { step: "D", octave: 5 },
        { step: "F", octave: 5 },
      ],
      position: { numerator: 3, denominator: 4 },
      duration: { base: "quarter", dots: 1 },
    });
    expect(result.status).toBe("rejected");
    expect(result.execution).toBeNull();
    expect(result.diagnostics[0]?.code).toBe("INSERT_CHORD_MEASURE_OVERFULL");
    expect(getCurrentPartPilotEditRevision()).toBe(before);
    expect(history.getPastLength()).toBe(0);
  });

  it("keeps note, rest, and chord routing isolated between Voice 1 and Voice 2", () => {
    const upper = pianoStaff(0);
    const voice1 = voiceFor(upper, 1);
    const voice2 = voiceFor(upper, 2);
    let state = emptySnapshot();

    const operations = [
      () => commitNote({ state, staffId: upper, voiceId: voice1, noteId: "v1-note" }),
      () => commitNote({ state, staffId: upper, voiceId: voice2, noteId: "v2-note", pitch: { step: "E", octave: 4 } }),
      () => commitNote({ state, staffId: upper, voiceId: voice2, noteId: "v2-rest", position: { numerator: 1, denominator: 4 }, eventKind: "rest" }),
      () => commitChord({ state, staffId: upper, voiceId: voice1, noteIds: ["v1-a", "v1-b"], pitches: [{ step: "G", octave: 4 }, { step: "B", octave: 4 }], position: { numerator: 2, denominator: 4 } }),
      () => commitChord({ state, staffId: upper, voiceId: voice2, noteIds: ["v2-a", "v2-b"], pitches: [{ step: "A", octave: 4 }, { step: "C", octave: 5 }], position: { numerator: 2, denominator: 4 } }),
    ];

    for (const operation of operations) {
      const before = getCurrentPartPilotEditRevision();
      const { result, history } = operation();
      expect(result.status).toBe("applied");
      expect(getCurrentPartPilotEditRevision()).toBe(before + 1);
      expect(history.getPastLength()).toBe(1);
      state = result.execution!.state;
    }

    for (const id of ["v1-note", "v1-a", "v1-b"]) {
      expect(state.voiceRouting?.assignments[id]?.voiceId).toBe(voice1);
    }
    for (const id of ["v2-note", "v2-rest", "v2-a", "v2-b"]) {
      expect(state.voiceRouting?.assignments[id]?.voiceId).toBe(voice2);
    }
    expect(state.tracks.strings).toHaveLength(7);
  });

  it.each([0, 1] as const)(
    "resolves selected Voice 2 authority on piano staff %i without voice fallback",
    (staffIndex) => {
      const staffId = pianoStaff(staffIndex);
      const selectedVoice = voiceFor(staffId, 2);
      expect(
        resolveFullScoreInputAuthorityTarget({
          authority: {
            kind: "note",
            eventId: "note:selected",
            noteId: "selected",
            instrumentId: "piano",
            staffId: String(staffId),
            voiceId: String(selectedVoice),
            measureId: String(MEASURE),
            position: { numerator: 0, denominator: 1 },
            selectionCount: 1,
          },
          caret: caret(staffId, 0, 1),
          document,
        })
      ).toMatchObject({ staffId, voiceId: selectedVoice });
    }
  );

  it("fails closed instead of silently replacing an invalid selected voice with Voice 1", () => {
    const staffId = pianoStaff(0);
    expect(
      resolveFullScoreInputAuthorityTarget({
        authority: {
          kind: "note",
          eventId: "note:bad-voice",
          noteId: "bad-voice",
          instrumentId: "piano",
          staffId: String(staffId),
          voiceId: "missing-voice",
          measureId: String(MEASURE),
          position: { numerator: 0, denominator: 1 },
          selectionCount: 1,
        },
        caret: caret(staffId, 0, 1),
        document,
      })
    ).toBeNull();
  });
});
