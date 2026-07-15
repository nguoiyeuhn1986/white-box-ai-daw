/**
 * Phase 3C.3 — INSERT_FULL_SCORE_CHORD_V1 pure handler tests.
 */
import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import {
  asEditCommandId,
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  dispatchEditCommand,
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  FULL_SCORE_CHORD_COMMAND_VERSION,
  INSERT_CHORD_DIAGNOSTIC_CODES,
  INSERT_FULL_SCORE_CHORD_V1,
  registerFullScoreInsertHandlers,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type InsertFullScoreChordNoteV1,
  type InsertFullScoreChordPayloadV1,
} from "@/lib/editing/commandBus";

const projectId = asProjectId("phase3c3-chord");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

const MEASURE_0 = asMeasureId("m-0");
const MEASURES = Object.freeze([{ id: MEASURE_0, order: 0 }] as const);

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function harpStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "harp", index)!;
}

function catalogFor(instrumentId: string) {
  return resolvePartVoiceCatalog({
    instrumentId,
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceForStaff(
  instrumentId: string,
  staffId: ReturnType<typeof pianoStaff>,
  ordinal = 1 as 1 | 2
) {
  const voice = catalogFor(instrumentId).voices.find(
    (v) =>
      v.ordinal === ordinal && String(v.homeStaffId) === String(staffId)
  );
  if (!voice) throw new Error(`missing voice ${ordinal} for ${staffId}`);
  return voice.id;
}

function snapshotFrom(input: {
  tracks?: CommandBusHistoryState["tracks"];
  noteRouting?: CommandBusHistoryState["noteRouting"];
  voiceRouting?: CommandBusHistoryState["voiceRouting"];
  crossStaffBeams?: CommandBusHistoryState["crossStaffBeams"];
  performanceMarks?: CommandBusHistoryState["performanceMarks"];
}): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: input.tracks ?? emptyTracks(),
      noteRouting: input.noteRouting ?? emptyNoteRoutingState(),
      voiceRouting: input.voiceRouting ?? emptyVoiceRoutingState(),
      crossStaffBeams: input.crossStaffBeams ?? empty.crossStaffBeams,
      performanceMarks: input.performanceMarks ?? empty.performanceMarks,
    },
    asEditRevision(0)
  );
}

function triadNotes(
  staffId: ReturnType<typeof pianoStaff>,
  voiceId: ReturnType<typeof voiceForStaff>,
  prefix = "c"
): InsertFullScoreChordNoteV1[] {
  return [
    {
      noteId: asNoteId(`${prefix}-1`),
      pitch: { step: "C", octave: 4 },
      staffId,
      voiceId,
    },
    {
      noteId: asNoteId(`${prefix}-2`),
      pitch: { step: "E", octave: 4 },
      staffId,
      voiceId,
    },
    {
      noteId: asNoteId(`${prefix}-3`),
      pitch: { step: "G", octave: 4 },
      staffId,
      voiceId,
    },
  ];
}

function basePayload(
  overrides: Partial<InsertFullScoreChordPayloadV1> = {}
): InsertFullScoreChordPayloadV1 {
  const upper = pianoStaff(0);
  const voiceId = voiceForStaff("piano", upper);
  return {
    instrumentId: asInstrumentId("piano"),
    defaultStaffId: upper,
    defaultVoiceId: voiceId,
    measureId: MEASURE_0,
    position: { numerator: 0, denominator: 1 },
    duration: { base: "quarter", dots: 0 },
    notes: triadNotes(upper, voiceId),
    ...overrides,
  };
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  expect(registerFullScoreInsertHandlers(registry).ok).toBe(true);
  return registry;
}

function headlessContext(
  overrides: Partial<Parameters<typeof createEditCommandContext>[0]> = {}
) {
  const instrumentId = String(overrides.activeInstrumentId ?? "piano");
  return createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "3c3" }),
    activeInstrumentId: asInstrumentId(instrumentId),
    scoreDocument: documentSlice,
    voiceDefinitions: catalogFor(instrumentId).voices,
    measures: [...MEASURES],
    measureBeats: 4,
    ...overrides,
  });
}

function dispatchChord(
  state: CommandBusHistoryState,
  payload: InsertFullScoreChordPayloadV1,
  context = headlessContext()
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId("chord-1"),
      type: INSERT_FULL_SCORE_CHORD_V1,
      version: FULL_SCORE_CHORD_COMMAND_VERSION,
      source: "fullScore",
      payload,
    }),
    context,
  });
}

describe("Phase 3C.3 INSERT_FULL_SCORE_CHORD_V1", () => {
  it("1. Basic same-staff chord", () => {
    const result = dispatchChord(snapshotFrom({}), basePayload());
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.tracks.strings).toHaveLength(3);
    expect(result.state.tracks.strings.every((n) => n.time === 0)).toBe(true);
    expect(result.state.tracks.strings.every((n) => n.duration === 1)).toBe(
      true
    );
  });

  it("2. Piano upper-staff chord", () => {
    const upper = pianoStaff(0);
    const result = dispatchChord(snapshotFrom({}), basePayload());
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    for (const id of ["c-1", "c-2", "c-3"]) {
      expect(result.state.noteRouting.assignments[id]?.staffId).toBe(upper);
      expect(result.state.tracks.strings.find((n) => n.id === id)?.staffClef).toBe(
        "treble"
      );
    }
  });

  it("3. Piano lower-staff chord", () => {
    const lower = pianoStaff(1);
    const voiceId = voiceForStaff("piano", lower);
    const result = dispatchChord(
      snapshotFrom({}),
      basePayload({
        defaultStaffId: lower,
        defaultVoiceId: voiceId,
        notes: [
          {
            noteId: asNoteId("bass-1"),
            pitch: { step: "C", octave: 3 },
            staffId: lower,
            voiceId,
          },
          {
            noteId: asNoteId("bass-2"),
            pitch: { step: "G", octave: 2 },
            staffId: lower,
            voiceId,
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["bass-1"]?.staffId).toBe(lower);
    expect(result.state.noteRouting.assignments["bass-2"]?.staffId).toBe(lower);
    expect(result.state.tracks.strings.every((n) => n.staffClef === "bass")).toBe(
      true
    );
  });

  it("4. Split-staff Piano chord", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const upperVoice = voiceForStaff("piano", upper);
    const lowerVoice = voiceForStaff("piano", lower);
    const result = dispatchChord(
      snapshotFrom({}),
      basePayload({
        defaultStaffId: upper,
        defaultVoiceId: upperVoice,
        notes: [
          {
            noteId: asNoteId("split-u"),
            pitch: { step: "E", octave: 5 },
            staffId: upper,
            voiceId: upperVoice,
          },
          {
            noteId: asNoteId("split-l"),
            pitch: { step: "C", octave: 3 },
            staffId: lower,
            voiceId: lowerVoice,
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["split-u"]?.staffId).toBe(upper);
    expect(result.state.noteRouting.assignments["split-l"]?.staffId).toBe(lower);
    expect(
      result.state.tracks.strings.find((n) => n.id === "split-u")?.staffClef
    ).toBe("treble");
    expect(
      result.state.tracks.strings.find((n) => n.id === "split-l")?.staffClef
    ).toBe("bass");
  });

  it("5. Harp split-staff chord", () => {
    const upper = harpStaff(0);
    const lower = harpStaff(1);
    const upperVoice = voiceForStaff("harp", upper);
    const lowerVoice = voiceForStaff("harp", lower);
    const result = dispatchChord(
      snapshotFrom({}),
      basePayload({
        instrumentId: asInstrumentId("harp"),
        defaultStaffId: upper,
        defaultVoiceId: upperVoice,
        notes: [
          {
            noteId: asNoteId("harp-u"),
            pitch: { step: "A", octave: 4 },
            staffId: upper,
            voiceId: upperVoice,
          },
          {
            noteId: asNoteId("harp-l"),
            pitch: { step: "D", octave: 3 },
            staffId: lower,
            voiceId: lowerVoice,
          },
        ],
      }),
      headlessContext({ activeInstrumentId: asInstrumentId("harp") })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["harp-u"]?.staffId).toBe(upper);
    expect(result.state.noteRouting.assignments["harp-l"]?.staffId).toBe(lower);
  });

  it("6. Explicit per-note voice", () => {
    const upper = pianoStaff(0);
    const v1 = voiceForStaff("piano", upper, 1);
    const v2 = voiceForStaff("piano", upper, 2);
    const result = dispatchChord(
      snapshotFrom({}),
      basePayload({
        defaultVoiceId: v1,
        notes: [
          {
            noteId: asNoteId("v1-n"),
            pitch: { step: "C", octave: 5 },
            staffId: upper,
            voiceId: v2,
          },
          {
            noteId: asNoteId("v1-m"),
            pitch: { step: "E", octave: 5 },
            staffId: upper,
            voiceId: v2,
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.voiceRouting?.assignments["v1-n"]?.voiceId).toBe(v2);
    expect(result.state.voiceRouting?.assignments["v1-m"]?.voiceId).toBe(v2);
  });

  it("7. Default voice fallback", () => {
    const upper = pianoStaff(0);
    const v1 = voiceForStaff("piano", upper);
    const result = dispatchChord(
      snapshotFrom({}),
      basePayload({
        defaultStaffId: upper,
        defaultVoiceId: v1,
        notes: [
          {
            noteId: asNoteId("def-1"),
            pitch: { step: "C", octave: 4 },
          },
          {
            noteId: asNoteId("def-2"),
            pitch: { step: "E", octave: 4 },
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.voiceRouting?.assignments["def-1"]?.voiceId).toBe(v1);
    expect(result.state.noteRouting.assignments["def-1"]?.staffId).toBe(upper);
  });

  it("8. Physical staff independent of pitch", () => {
    const lower = pianoStaff(1);
    const lowerVoice = voiceForStaff("piano", lower);
    const result = dispatchChord(
      snapshotFrom({}),
      basePayload({
        defaultStaffId: lower,
        defaultVoiceId: lowerVoice,
        notes: [
          {
            noteId: asNoteId("hi-low-1"),
            pitch: { step: "C", octave: 6 },
            staffId: lower,
            voiceId: lowerVoice,
          },
          {
            noteId: asNoteId("hi-low-2"),
            pitch: { step: "E", octave: 6 },
            staffId: lower,
            voiceId: lowerVoice,
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["hi-low-1"]?.staffId).toBe(lower);
    expect(
      result.state.tracks.strings.find((n) => n.id === "hi-low-1")?.staffClef
    ).toBe("bass");
  });

  it("9. Voice independent of staff", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const upperV2 = voiceForStaff("piano", upper, 2);
    const lowerV1 = voiceForStaff("piano", lower, 1);
    const result = dispatchChord(
      snapshotFrom({}),
      basePayload({
        defaultStaffId: upper,
        defaultVoiceId: upperV2,
        notes: [
          {
            noteId: asNoteId("ind-u"),
            pitch: { step: "C", octave: 2 },
            staffId: upper,
            voiceId: upperV2,
          },
          {
            noteId: asNoteId("ind-l"),
            pitch: { step: "C", octave: 6 },
            staffId: lower,
            voiceId: lowerV1,
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["ind-u"]?.staffId).toBe(upper);
    expect(result.state.voiceRouting?.assignments["ind-u"]?.voiceId).toBe(
      upperV2
    );
    expect(result.state.noteRouting.assignments["ind-l"]?.staffId).toBe(lower);
    expect(result.state.voiceRouting?.assignments["ind-l"]?.voiceId).toBe(
      lowerV1
    );
  });

  it("10. Duplicate note IDs rejected", () => {
    const state = snapshotFrom({});
    const upper = pianoStaff(0);
    const voiceId = voiceForStaff("piano", upper);
    const result = dispatchChord(
      state,
      basePayload({
        notes: [
          {
            noteId: asNoteId("dup"),
            pitch: { step: "C", octave: 4 },
            staffId: upper,
            voiceId,
          },
          {
            noteId: asNoteId("dup"),
            pitch: { step: "E", octave: 4 },
            staffId: upper,
            voiceId,
          },
        ],
      })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_NOTE_ID_DUPLICATE
      )
    ).toBe(true);
  });

  it("11. Too few notes rejected", () => {
    const state = snapshotFrom({});
    const upper = pianoStaff(0);
    const result = dispatchChord(
      state,
      basePayload({
        notes: [
          {
            noteId: asNoteId("only"),
            pitch: { step: "C", octave: 4 },
            staffId: upper,
            voiceId: voiceForStaff("piano", upper),
          },
        ],
      })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_TOO_FEW_NOTES
      )
    ).toBe(true);
  });

  it("12. Invalid one-note routing rolls back all", () => {
    const state = snapshotFrom({});
    const upper = pianoStaff(0);
    const violin = findStaffForLegacyInstrument(documentSlice, "violin1", 0)!;
    const voiceId = voiceForStaff("piano", upper);
    const result = dispatchChord(
      state,
      basePayload({
        notes: [
          {
            noteId: asNoteId("ok-1"),
            pitch: { step: "C", octave: 4 },
            staffId: upper,
            voiceId,
          },
          {
            noteId: asNoteId("bad-staff"),
            pitch: { step: "E", octave: 4 },
            staffId: violin,
            voiceId,
          },
        ],
      })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(result.state.tracks.strings).toHaveLength(0);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_STAFF_INVALID
      )
    ).toBe(true);
  });

  it("13. Overfull measure rolls back all", () => {
    const state = snapshotFrom({});
    const result = dispatchChord(
      state,
      basePayload({
        position: { numerator: 3, denominator: 4 },
        duration: { base: "half", dots: 0 },
      })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_MEASURE_OVERFULL
      )
    ).toBe(true);
  });

  it("14. One atomic result", () => {
    const result = dispatchChord(snapshotFrom({}), basePayload());
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.tracks.strings).toHaveLength(3);
    expect(Object.keys(result.state.noteRouting.assignments)).toHaveLength(3);
    expect(
      Object.keys(result.state.voiceRouting?.assignments ?? {})
    ).toHaveLength(3);
  });

  it("15. Precise merged ChangeSet", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const upperVoice = voiceForStaff("piano", upper);
    const lowerVoice = voiceForStaff("piano", lower);
    const result = dispatchChord(
      snapshotFrom({}),
      basePayload({
        notes: [
          {
            noteId: asNoteId("cs-u"),
            pitch: { step: "G", octave: 4 },
            staffId: upper,
            voiceId: upperVoice,
          },
          {
            noteId: asNoteId("cs-l"),
            pitch: { step: "C", octave: 3 },
            staffId: lower,
            voiceId: lowerVoice,
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.changeSet.noteIds).toEqual([
      asNoteId("cs-l"),
      asNoteId("cs-u"),
    ]);
    expect(result.changeSet.instrumentIds).toEqual([asInstrumentId("piano")]);
    expect(result.changeSet.staffIds).toEqual(
      [lower, upper].slice().sort((a, b) => (String(a) < String(b) ? -1 : 1))
    );
    expect(result.changeSet.measureIds).toEqual([MEASURE_0]);
    expect(result.changeSet.structuralChange).toBe(false);
    expect(result.changeSet.relationIds).toEqual([]);
    expect(result.changeSet.engravingMarkIds).toEqual([]);
  });

  it("16. No cross-staff beam metadata", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const state = snapshotFrom({});
    const beforeBeams = JSON.stringify(state.crossStaffBeams);
    const result = dispatchChord(
      state,
      basePayload({
        notes: [
          {
            noteId: asNoteId("beam-u"),
            pitch: { step: "C", octave: 5 },
            staffId: upper,
            voiceId: voiceForStaff("piano", upper),
          },
          {
            noteId: asNoteId("beam-l"),
            pitch: { step: "C", octave: 3 },
            staffId: lower,
            voiceId: voiceForStaff("piano", lower),
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(JSON.stringify(result.state.crossStaffBeams)).toBe(beforeBeams);
  });

  it("17. No arpeggio metadata", () => {
    const state = snapshotFrom({});
    const beforeMarks = JSON.stringify(state.performanceMarks);
    const result = dispatchChord(state, basePayload());
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(JSON.stringify(result.state.performanceMarks)).toBe(beforeMarks);
    expect(
      Object.keys(result.state.performanceMarks?.arpeggios ?? {})
    ).toHaveLength(0);
  });

  it("18. Input immutability", () => {
    const existing = createNote({
      id: "kept",
      pitch: "D4",
      duration: 1,
      velocity: 80,
      time: 2,
      instrument: "piano",
      track: "strings",
    });
    const state = snapshotFrom({
      tracks: { ...emptyTracks(), strings: [existing] },
      noteRouting: {
        ...emptyNoteRoutingState(),
        assignments: {
          kept: {
            noteId: asNoteId("kept"),
            staffId: pianoStaff(0),
            origin: "explicit",
          },
        },
      },
    });
    const before = JSON.stringify(state);
    const result = dispatchChord(state, basePayload());
    expect(result.status).toBe("applied");
    expect(JSON.stringify(state)).toBe(before);
    expect(result.state).not.toBe(state);
  });

  it("19. Full Score policy remains blocked", () => {
    const state = snapshotFrom({});
    const result = dispatchEditCommand({
      registry: makeRegistry(),
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("fs-blocked"),
        type: INSERT_FULL_SCORE_CHORD_V1,
        version: FULL_SCORE_CHORD_COMMAND_VERSION,
        source: "fullScore",
        payload: basePayload(),
      }),
      context: headlessContext({ surface: "fullScore" }),
    });
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
      )
    ).toBe(true);
  });

  it("20. No partial state escapes", () => {
    const adapter = createInMemoryEditHistoryAdapter();
    const state = snapshotFrom({});
    const upper = pianoStaff(0);
    const violin = findStaffForLegacyInstrument(documentSlice, "violin1", 0)!;
    const voiceId = voiceForStaff("piano", upper);
    const result = dispatchChord(
      state,
      basePayload({
        notes: [
          {
            noteId: asNoteId("partial-ok"),
            pitch: { step: "C", octave: 4 },
            staffId: upper,
            voiceId,
          },
          {
            noteId: asNoteId("partial-bad"),
            pitch: { step: "E", octave: 4 },
            staffId: asStaffId(String(violin)),
            voiceId: asVoiceId("not-a-voice"),
          },
        ],
      })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(result.state.tracks.strings).toHaveLength(0);
    expect(Object.keys(result.state.noteRouting.assignments)).toHaveLength(0);
    expect(adapter.getPastLength()).toBe(0);
  });
});
