import { beforeEach, describe, expect, it } from "vitest";
import {
  createInMemoryEditHistoryAdapter,
  getCurrentPartPilotEditRevision,
  resetCurrentPartPilotDevMetadataForTests,
} from "@/lib/editing/commandBus";
import { createVisibleFullScoreCaret } from "@/lib/fullScoreInteraction/caretNavigation";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";
import type { FullScoreSelectionAuthority } from "@/lib/fullScoreInteraction/selectionAuthority";
import { resolveFullScoreInputSelectionAuthority } from "@/lib/fullScoreInteraction/selectionAuthority";
import { selectFullScoreEntity } from "@/lib/fullScoreInteraction";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { emptyVoiceRoutingState, resolvePartVoiceCatalog } from "@/lib/notation/voices";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyTracks, createNote } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
  type OrchestralScoreDocument,
} from "@/types/orchestralScore";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import {
  commitFullScoreNoteInput,
  createFullScoreEditSession,
  enterFullScoreInputMode,
  getFullScoreInputUiSnapshot,
  resetFullScoreInputUiForTests,
  resolveFullScoreInputAuthorityTarget,
  setFullScoreInputDuration,
  setFullScoreInputEntryMode,
  syncFullScoreInputSessionFromCaret,
} from "@/lib/fullScoreInput";

const template = buildSymphonyStandardTemplate(asProjectId("phase-17-2a"));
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

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(document, "piano", index)!;
}

function voiceFor(staffId: ReturnType<typeof pianoStaff>) {
  return resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: document,
  })!.voices.find(
    (voice) => voice.ordinal === 1 && String(voice.homeStaffId) === String(staffId)
  )!.id;
}

function caret(staffId: ReturnType<typeof pianoStaff>, numerator = 0) {
  return createVisibleFullScoreCaret({
    instrumentId: asInstrumentId("piano"),
    staffId,
    measureId: MEASURE,
    systemId: SYSTEM,
    position: { numerator, denominator: 4 },
  });
}

function authorityAt(staffId: ReturnType<typeof pianoStaff>, numerator = 0): FullScoreSelectionAuthority {
  return {
    kind: "caret",
    eventId: null,
    noteId: null,
    instrumentId: "piano",
    staffId: String(staffId),
    voiceId: null,
    measureId: String(MEASURE),
    position: { numerator, denominator: 4 },
    selectionCount: 0,
  };
}

function meterMap(): EffectiveMeterMap {
  return new Map([[MEASURE, { numerator: 4, denominator: 4 }]]);
}

function commit(input: {
  staffId: ReturnType<typeof pianoStaff>;
  noteId: string;
  eventKind?: "note" | "rest";
  tracks?: ReturnType<typeof emptyTracks>;
}) {
  const targetCaret = caret(input.staffId);
  const history = createInMemoryEditHistoryAdapter();
  const result = commitFullScoreNoteInput({
    snapshot: {
      tracks: input.tracks ?? emptyTracks(),
      scoreEvents: {
        tempoEvents: [],
        keySignatureEvents: [],
        timeSignatureEvents: [],
        clefEvents: [],
        rehearsalMarkEvents: [],
      },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
    },
    document,
    voiceDefinitions: resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: document,
    })!.voices,
    measures: [{ id: MEASURE, order: 0 }],
    measureCatalog: [{ id: MEASURE, order: 0, systemId: SYSTEM }],
    timeline: document.timeline,
    meterMap: meterMap(),
    session: createFullScoreEditSession({
      caret: targetCaret,
      voiceId: voiceFor(input.staffId),
      mode: input.eventKind ?? "note",
      duration: { base: "quarter", dots: 0 },
    }),
    caret: targetCaret,
    selection: createEmptyFullScoreSelection(),
    pitch: { step: "C", octave: input.staffId === pianoStaff(0) ? 5 : 3 },
    noteId: asNoteId(input.noteId),
    activeInstrumentId: asInstrumentId("piano"),
    historyAdapter: history,
    eventKind: input.eventKind,
  });
  return { result, history };
}

beforeEach(() => {
  resetCurrentPartPilotDevMetadataForTests();
  resetFullScoreInputUiForTests();
});

describe("Phase 17.2A transactional Full Score note/rest input", () => {
  it.each([0, 1] as const)(
    "derives piano staff %i input identity from selection authority",
    (staffIndex) => {
      const staffId = pianoStaff(staffIndex);
      const resolved = resolveFullScoreInputAuthorityTarget({
        authority: authorityAt(staffId),
        caret: caret(staffId),
        document,
      });
      expect(resolved).toMatchObject({
        instrumentId: "piano",
        staffId,
        voiceId: voiceFor(staffId),
        measureId: MEASURE,
        position: { numerator: 0, denominator: 4 },
      });
    }
  );

  it("commits one canonical note with exactly one revision/history entry", () => {
    const before = getCurrentPartPilotEditRevision();
    const { result, history } = commit({ staffId: pianoStaff(0), noteId: "note-1" });
    expect(result.status).toBe("applied");
    expect(result.execution).toMatchObject({
      historyEntryCreated: true,
      revisionIncremented: true,
    });
    expect(getCurrentPartPilotEditRevision()).toBe(before + 1);
    expect(history.getPastLength()).toBe(1);
    expect(result.execution?.state.tracks.strings).toEqual([
      expect.objectContaining({ id: "note-1", pitch: "C5", velocity: 80 }),
    ]);
  });

  it("commits one canonical rest on the requested bass staff transactionally", () => {
    const before = getCurrentPartPilotEditRevision();
    const { result, history } = commit({
      staffId: pianoStaff(1),
      noteId: "rest-1",
      eventKind: "rest",
    });
    expect(result.status).toBe("applied");
    expect(result.execution?.state.tracks.strings).toEqual([
      expect.objectContaining({ id: "rest-1", velocity: 0, staffClef: "bass" }),
    ]);
    expect(result.post.selection.selectedEntities[0]).toMatchObject({
      type: "rest",
      eventId: "rest:rest-1",
      staffId: pianoStaff(1),
      voiceId: voiceFor(pianoStaff(1)),
    });
    expect(getCurrentPartPilotEditRevision()).toBe(before + 1);
    expect(history.getPastLength()).toBe(1);
  });

  it("rejects a duplicate identity without mutation, revision, or history", () => {
    const existing = createNote({
      id: "duplicate",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const tracks = emptyTracks();
    tracks.strings.push(existing);
    const before = getCurrentPartPilotEditRevision();
    const { result, history } = commit({
      staffId: pianoStaff(0),
      noteId: "duplicate",
      tracks,
    });
    expect(result.status).toBe("rejected");
    expect(result.execution?.state.tracks).toEqual(tracks);
    expect(result.execution?.historyEntryCreated).toBe(false);
    expect(result.execution?.revisionIncremented).toBe(false);
    expect(getCurrentPartPilotEditRevision()).toBe(before);
    expect(history.getPastLength()).toBe(0);
  });

  it("rejects contradictory authority/caret identity", () => {
    expect(
      resolveFullScoreInputAuthorityTarget({
        authority: authorityAt(pianoStaff(0)),
        caret: caret(pianoStaff(1)),
        document,
      })
    ).toBeNull();
  });

  it("uses the advanced caret as input authority after selecting the inserted note", () => {
    const staffId = pianoStaff(0);
    const advanced = caret(staffId, 1);
    const authority = resolveFullScoreInputSelectionAuthority({
      selection: selectFullScoreEntity(createEmptyFullScoreSelection(), {
        type: "note",
        eventId: "note:note-1",
        noteId: asNoteId("note-1"),
        instrumentId: asInstrumentId("piano"),
        staffId,
        voiceId: voiceFor(staffId),
        measureId: MEASURE,
        systemId: SYSTEM,
        position: { numerator: 0, denominator: 1 },
      }),
      caret: advanced,
    });
    expect(authority).toMatchObject({
      kind: "caret",
      staffId,
      voiceId: voiceFor(staffId),
      position: { numerator: 1, denominator: 4 },
    });
  });

  it("keeps caret, duration, and input-mode changes outside musical history", () => {
    const history = createInMemoryEditHistoryAdapter();
    const before = getCurrentPartPilotEditRevision();
    const staffId = pianoStaff(0);
    expect(
      enterFullScoreInputMode({
        caret: caret(staffId),
        voiceId: voiceFor(staffId),
        mode: "note",
      })
    ).toBe(true);
    setFullScoreInputDuration({ base: "half", dots: 0 });
    setFullScoreInputEntryMode("rest");
    syncFullScoreInputSessionFromCaret(caret(staffId, 1), voiceFor(staffId));
    expect(getFullScoreInputUiSnapshot().session).toMatchObject({
      mode: "rest",
      duration: { base: "half", dots: 0 },
      position: { numerator: 1, denominator: 4 },
    });
    expect(getCurrentPartPilotEditRevision()).toBe(before);
    expect(history.getPastLength()).toBe(0);
  });
});
