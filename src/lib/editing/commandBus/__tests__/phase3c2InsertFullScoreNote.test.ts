/**
 * Phase 3C.2 — INSERT_FULL_SCORE_NOTE_V1 pure handler tests.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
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
  FULL_SCORE_INSERT_COMMAND_VERSION,
  INSERT_FULL_SCORE_NOTE_V1,
  INSERT_NOTE_DIAGNOSTIC_CODES,
  registerFullScoreInsertHandlers,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type InsertFullScoreNotePayloadV1,
} from "@/lib/editing/commandBus";

const projectId = asProjectId("phase3c2-insert");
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

function voiceCatalog() {
  return resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceForStaff(staffId: ReturnType<typeof pianoStaff>) {
  const voice = voiceCatalog().voices.find(
    (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
  );
  if (!voice) throw new Error(`missing voice for ${staffId}`);
  return voice.id;
}

function snapshotFrom(input: {
  tracks?: CommandBusHistoryState["tracks"];
  noteRouting?: CommandBusHistoryState["noteRouting"];
  voiceRouting?: CommandBusHistoryState["voiceRouting"];
}): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: input.tracks ?? emptyTracks(),
      noteRouting: input.noteRouting ?? emptyNoteRoutingState(),
      voiceRouting: input.voiceRouting ?? emptyVoiceRoutingState(),
    },
    asEditRevision(0)
  );
}

function basePayload(
  overrides: Partial<InsertFullScoreNotePayloadV1> = {}
): InsertFullScoreNotePayloadV1 {
  const upper = pianoStaff(0);
  return {
    instrumentId: asInstrumentId("piano"),
    staffId: upper,
    measureId: MEASURE_0,
    position: { numerator: 0, denominator: 1 },
    voiceId: voiceForStaff(upper),
    pitch: { step: "C", octave: 5 },
    duration: { base: "quarter", dots: 0 },
    noteId: asNoteId("fs-note-1"),
    ...overrides,
  };
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  const registered = registerFullScoreInsertHandlers(registry);
  expect(registered.ok).toBe(true);
  return registry;
}

function headlessContext(
  overrides: Partial<Parameters<typeof createEditCommandContext>[0]> = {}
) {
  return createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "3c2" }),
    activeInstrumentId: asInstrumentId("piano"),
    scoreDocument: documentSlice,
    voiceDefinitions: voiceCatalog().voices,
    measures: [...MEASURES],
    measureBeats: 4,
    ...overrides,
  });
}

function dispatchInsert(
  state: CommandBusHistoryState,
  payload: InsertFullScoreNotePayloadV1,
  context = headlessContext()
) {
  const registry = makeRegistry();
  return dispatchEditCommand({
    registry,
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId("insert-1"),
      type: INSERT_FULL_SCORE_NOTE_V1,
      version: FULL_SCORE_INSERT_COMMAND_VERSION,
      source: "fullScore",
      payload,
    }),
    context,
  });
}

describe("Phase 3C.2 INSERT_FULL_SCORE_NOTE_V1", () => {
  it("1. Insert valid note", () => {
    const state = snapshotFrom({});
    const result = dispatchInsert(state, basePayload());
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    const note = result.state.tracks.strings.find((n) => n.id === "fs-note-1");
    expect(note).toMatchObject({
      pitch: "C5",
      duration: 1,
      time: 0,
      instrument: "piano",
    });
  });

  it("2. Explicit upper Piano staff", () => {
    const upper = pianoStaff(0);
    const result = dispatchInsert(
      snapshotFrom({}),
      basePayload({ staffId: upper, voiceId: voiceForStaff(upper), pitch: { step: "C", octave: 5 } })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["fs-note-1"]?.staffId).toBe(upper);
    expect(result.state.tracks.strings[0]?.staffClef).toBe("treble");
  });

  it("3. Explicit lower Piano staff", () => {
    const lower = pianoStaff(1);
    const result = dispatchInsert(
      snapshotFrom({}),
      basePayload({
        staffId: lower,
        voiceId: voiceForStaff(lower),
        pitch: { step: "C", octave: 3 },
        noteId: asNoteId("fs-lower"),
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["fs-lower"]?.staffId).toBe(lower);
    expect(result.state.tracks.strings[0]?.staffClef).toBe("bass");
  });

  it("4. High note remains lower when explicitly targeted", () => {
    const lower = pianoStaff(1);
    const result = dispatchInsert(
      snapshotFrom({}),
      basePayload({
        staffId: lower,
        voiceId: voiceForStaff(lower),
        pitch: { step: "C", octave: 6 },
        noteId: asNoteId("high-on-lower"),
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["high-on-lower"]?.staffId).toBe(
      lower
    );
    expect(result.state.tracks.strings[0]?.staffClef).toBe("bass");
  });

  it("5. Low note remains upper when explicitly targeted", () => {
    const upper = pianoStaff(0);
    const result = dispatchInsert(
      snapshotFrom({}),
      basePayload({
        staffId: upper,
        voiceId: voiceForStaff(upper),
        pitch: { step: "C", octave: 2 },
        noteId: asNoteId("low-on-upper"),
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["low-on-upper"]?.staffId).toBe(
      upper
    );
    expect(result.state.tracks.strings[0]?.staffClef).toBe("treble");
  });

  it("6. Voice assignment created", () => {
    const upper = pianoStaff(0);
    const voiceId = voiceForStaff(upper);
    const result = dispatchInsert(
      snapshotFrom({}),
      basePayload({ voiceId, noteId: asNoteId("v-assign") })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.voiceRouting?.assignments["v-assign"]?.voiceId).toBe(
      voiceId
    );
    expect(result.state.voiceRouting?.assignments["v-assign"]?.origin).toBe(
      "inputContext"
    );
  });

  it("7. Staff assignment created", () => {
    const upper = pianoStaff(0);
    const result = dispatchInsert(
      snapshotFrom({}),
      basePayload({ noteId: asNoteId("s-assign") })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    const assignment = result.state.noteRouting.assignments["s-assign"];
    expect(assignment?.staffId).toBe(upper);
    expect(assignment?.origin).toBe("explicit");
  });

  it("8. Duplicate note ID rejected", () => {
    const existing = createNote({
      id: "dup-id",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const state = snapshotFrom({
      tracks: { ...emptyTracks(), strings: [existing] },
    });
    const result = dispatchInsert(
      state,
      basePayload({ noteId: asNoteId("dup-id") })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) => d.code === INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_ID_DUPLICATE
      )
    ).toBe(true);
  });

  it("9. Missing instrument rejected", () => {
    const state = snapshotFrom({});
    const missing = asInstrumentId("not-a-real-instrument");
    const result = dispatchInsert(
      state,
      basePayload({ instrumentId: missing }),
      headlessContext({ activeInstrumentId: missing })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_INSTRUMENT_MISSING
      )
    ).toBe(true);
  });

  it("10. Wrong staff rejected", () => {
    const violinStaff = findStaffForLegacyInstrument(documentSlice, "violin1", 0)!;
    const state = snapshotFrom({});
    const result = dispatchInsert(
      state,
      basePayload({ staffId: violinStaff })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) => d.code === INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_STAFF_INVALID
      )
    ).toBe(true);
  });

  it("11. Wrong voice rejected", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const wrongVoice = voiceForStaff(lower);
    const state = snapshotFrom({});
    const result = dispatchInsert(
      state,
      basePayload({ staffId: upper, voiceId: wrongVoice })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) => d.code === INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_VOICE_INVALID
      )
    ).toBe(true);
  });

  it("12. Invalid onset rejected", () => {
    const state = snapshotFrom({});
    const result = dispatchInsert(
      state,
      basePayload({
        position: { numerator: 5, denominator: 4 },
        noteId: asNoteId("bad-onset"),
      })
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_POSITION_INVALID
      )
    ).toBe(true);
  });

  it("13. Invalid duration rejected", () => {
    const state = snapshotFrom({});
    const result = dispatchInsert(
      state,
      basePayload({
        duration: { base: "quarter", dots: 9 as 0 },
        noteId: asNoteId("bad-dur"),
      })
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_DURATION_INVALID
      )
    ).toBe(true);
  });

  it("14. Overfull measure rejected", () => {
    const state = snapshotFrom({});
    const result = dispatchInsert(
      state,
      basePayload({
        position: { numerator: 3, denominator: 4 },
        duration: { base: "half", dots: 0 },
        noteId: asNoteId("overfull"),
      })
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_MEASURE_OVERFULL
      )
    ).toBe(true);
  });

  it("15. Existing state not mutated", () => {
    const existing = createNote({
      id: "keep-me",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [existing.id]: {
          noteId: asNoteId(existing.id),
          staffId: pianoStaff(0),
          origin: "explicit" as const,
        },
      },
    };
    const state = snapshotFrom({
      tracks: { ...emptyTracks(), strings: [existing] },
      noteRouting,
    });
    const before = JSON.stringify(state);
    const result = dispatchInsert(
      state,
      basePayload({
        position: { numerator: 0, denominator: 1 },
        noteId: asNoteId("new-immutable"),
      })
    );
    expect(result.status).toBe("applied");
    expect(JSON.stringify(state)).toBe(before);
    expect(result.state).not.toBe(state);
  });

  it("16. Unrelated routing unchanged", () => {
    const other = createNote({
      id: "other-note",
      pitch: "G4",
      duration: 1,
      velocity: 80,
      time: 2,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const upper = pianoStaff(0);
    const voiceId = voiceForStaff(upper);
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [other.id]: {
          noteId: asNoteId(other.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const voiceRouting = {
      assignments: {
        [other.id]: {
          noteId: asNoteId(other.id),
          voiceId,
          origin: "explicit" as const,
        },
      },
    };
    const state = snapshotFrom({
      tracks: { ...emptyTracks(), strings: [other] },
      noteRouting,
      voiceRouting,
    });
    const result = dispatchInsert(
      state,
      basePayload({
        position: { numerator: 0, denominator: 1 },
        noteId: asNoteId("peer"),
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments[other.id]).toEqual(
      noteRouting.assignments[other.id]
    );
    expect(result.state.voiceRouting?.assignments[other.id]).toEqual(
      voiceRouting.assignments[other.id]
    );
  });

  it("17. Precise ChangeSet", () => {
    const upper = pianoStaff(0);
    const result = dispatchInsert(
      snapshotFrom({}),
      basePayload({ noteId: asNoteId("cs-note") })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.changeSet).toMatchObject({
      noteIds: [asNoteId("cs-note")],
      instrumentIds: [asInstrumentId("piano")],
      staffIds: [upper],
      measureIds: [MEASURE_0],
      structuralChange: false,
    });
    expect(result.changeSet.relationIds).toEqual([]);
    expect(result.changeSet.engravingMarkIds).toEqual([]);
  });

  it("18. Handler imports no UI/render/store dependencies", () => {
    const src = readFileSync(
      join(
        process.cwd(),
        "src/lib/editing/commandBus/fullScoreInsertCommands.ts"
      ),
      "utf8"
    );
    const forbidden =
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/;
    expect(src).not.toMatch(forbidden);
    expect(src).not.toMatch(/from ["']react["']/);
    expect(src).not.toMatch(/from ["']@\/components/);
    expect(src).not.toMatch(/from ["']@\/store/);
    expect(src).not.toMatch(/engraving\//);
  });

  it("19. Full Score policy still rejects command", () => {
    const registry = makeRegistry();
    const state = snapshotFrom({});
    const result = dispatchEditCommand({
      registry,
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("fs-surface"),
        type: INSERT_FULL_SCORE_NOTE_V1,
        version: FULL_SCORE_INSERT_COMMAND_VERSION,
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

  it("20. No history before orchestration adapter executes it", () => {
    const adapter = createInMemoryEditHistoryAdapter();
    expect(adapter.getPastLength()).toBe(0);
    const result = dispatchInsert(snapshotFrom({}), basePayload());
    expect(result.status).toBe("applied");
    expect(adapter.getPastLength()).toBe(0);
    expect(adapter.getFutureLength()).toBe(0);
  });
});
