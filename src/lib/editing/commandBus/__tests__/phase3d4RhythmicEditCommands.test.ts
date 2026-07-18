import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3D.4 — Full Score duration + time-move command tests.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks, type Note } from "@/types/music";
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
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import { asTupletGroupId, emptyTupletGroupState } from "@/types/notationTuplet";
import { asBeamOverrideId, emptyBeamOverrideState } from "@/types/beamOverride";
import {
  asArpeggioId,
  asGlissandoId,
  asTremoloId,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
import {
  asArticulationId,
  asDynamicMarkId,
  emptyExpressiveMarkState,
} from "@/types/expressiveMarks";
import {
  asEditCommandId,
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEmptyCommandBusHistoryState,
  createSequentialEditingIdFactory,
  dispatchEditCommand,
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
  registerFullScoreRhythmicHandlers,
  RHYTHMIC_EDIT_DIAGNOSTIC_CODES,
  SET_FULL_SCORE_NOTE_DURATION_V1,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type MoveFullScoreNotesInTimePayloadV1,
  type SetFullScoreNoteDurationPayloadV1,
} from "@/lib/editing/commandBus";

const HANDLER_FILE = join(
  process.cwd(),
  "src/lib/editing/commandBus/fullScoreRhythmicCommands.ts"
);

const projectId = asProjectId("phase3d4-rhythmic");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

const MEASURE_0 = asMeasureId("m-0");
const MEASURE_1 = asMeasureId("m-1");
const MEASURES = Object.freeze([
  { id: MEASURE_0, order: 0 },
  { id: MEASURE_1, order: 1 },
] as const);
const PIANO = asInstrumentId("piano");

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
  return voiceCatalog().voices.find(
    (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function makeNote(
  id: string,
  overrides: Partial<Note> & { staffIndex?: 0 | 1 } = {}
) {
  const staffIndex = overrides.staffIndex ?? 0;
  const staffId = pianoStaff(staffIndex);
  const voiceId = voiceForStaff(staffId);
  const note = createNote({
    id,
    pitch: overrides.pitch ?? (staffIndex === 0 ? "C5" : "C3"),
    duration: overrides.duration ?? 1,
    velocity: overrides.velocity ?? 80,
    time: overrides.time ?? 0,
    instrument: "piano",
    track: "strings",
    staffClef: staffIndex === 0 ? "treble" : "bass",
    writtenDuration: overrides.writtenDuration ?? "q",
    dotted: overrides.dotted ?? false,
  });
  return { note, staffId, voiceId };
}

function snapshotFrom(input: {
  notes?: Note[];
  routing?: Array<{
    noteId: string;
    staffId: ReturnType<typeof pianoStaff>;
    voiceId: ReturnType<typeof voiceForStaff>;
  }>;
  ties?: CommandBusHistoryState["ties"];
  tuplets?: CommandBusHistoryState["tuplets"];
  beamOverrides?: CommandBusHistoryState["beamOverrides"];
  expressiveMarks?: CommandBusHistoryState["expressiveMarks"];
  performanceMarks?: CommandBusHistoryState["performanceMarks"];
}): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const entry of input.routing ?? []) {
    noteRouting.assignments[entry.noteId] = {
      noteId: asNoteId(entry.noteId),
      staffId: entry.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[entry.noteId] = {
      noteId: asNoteId(entry.noteId),
      voiceId: entry.voiceId,
      origin: "explicit",
    };
  }
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: { ...emptyTracks(), strings: input.notes ?? [] },
      noteRouting,
      voiceRouting,
      ties: input.ties ?? emptyTieRelationState(),
      tuplets: input.tuplets ?? emptyTupletGroupState(),
      beamOverrides: input.beamOverrides ?? emptyBeamOverrideState(),
      expressiveMarks: input.expressiveMarks ?? emptyExpressiveMarkState(),
      performanceMarks: input.performanceMarks ?? emptyPerformanceMarkState(),
    },
    asEditRevision(0)
  );
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  expect(registerFullScoreRhythmicHandlers(registry).ok).toBe(true);
  return registry;
}

function ctx(surface: "fullScore" | "headless" = "headless") {
  return createEditCommandContext({
    surface,
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "r4" }),
    activeInstrumentId: PIANO,
    scoreDocument: documentSlice,
    voiceDefinitions: voiceCatalog().voices,
    measures: [...MEASURES],
    measureBeats: 4,
  });
}

function dispatchDuration(
  state: CommandBusHistoryState,
  payload: SetFullScoreNoteDurationPayloadV1,
  surface: "fullScore" | "headless" = "headless"
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(`dur-${payload.noteIds.join("-")}`),
      type: SET_FULL_SCORE_NOTE_DURATION_V1,
      version: FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
      source: "fullScore",
      payload,
    }),
    context: ctx(surface),
  });
}

function dispatchMove(
  state: CommandBusHistoryState,
  payload: MoveFullScoreNotesInTimePayloadV1,
  surface: "fullScore" | "headless" = "headless"
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(`move-${payload.moves.map((m) => m.noteId).join("-")}`),
      type: MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
      version: FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
      source: "fullScore",
      payload,
    }),
    context: ctx(surface),
  });
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("Phase 3D.4 Full Score rhythmic edit commands", () => {
  it("1. Change one note duration", () => {
    const a = makeNote("n1", { duration: 1, writtenDuration: "q" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "n1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("n1")],
      duration: { base: "half", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.duration).toBe(2);
    expect(result.state.tracks.strings[0]?.writtenDuration).toBe("h");
  });

  it("2. Change whole chord duration", () => {
    const c1 = makeNote("c1", { pitch: "C5", time: 0, duration: 1 });
    const c2 = makeNote("c2", { pitch: "E5", time: 0, duration: 1 });
    const state = snapshotFrom({
      notes: [c1.note, c2.note],
      routing: [
        { noteId: "c1", staffId: c1.staffId, voiceId: c1.voiceId },
        { noteId: "c2", staffId: c2.staffId, voiceId: c2.voiceId },
      ],
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("c1")],
      duration: { base: "half", dots: 0 },
      chordPolicy: "wholeChord",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.every((n) => n.duration === 2)).toBe(true);
  });

  it("3. Dotted duration", () => {
    const a = makeNote("dot", { duration: 1 });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "dot", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("dot")],
      duration: { base: "quarter", dots: 1 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.duration).toBe(1.5);
    expect(result.state.tracks.strings[0]?.dotted).toBe(true);
  });

  it("4. Overfull rejection", () => {
    const a = makeNote("ov", { time: 3, duration: 1 });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "ov", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("ov")],
      duration: { base: "half", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_MEASURE_OVERFULL
      )
    ).toBe(true);
  });

  it("5. Overlap rejection", () => {
    const a = makeNote("a", { time: 0, duration: 1 });
    const b = makeNote("b", { time: 1, duration: 1, pitch: "E5" });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "a", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "b", staffId: b.staffId, voiceId: b.voiceId },
      ],
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("a")],
      duration: { base: "half", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_OVERLAP_CONFLICT
      )
    ).toBe(true);
  });

  it("6. Staff/voice preserved", () => {
    const a = makeNote("sv");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "sv", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("sv")],
      duration: { base: "eighth", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.state.noteRouting).toBe(state.noteRouting);
    expect(result.state.voiceRouting).toBe(state.voiceRouting);
  });

  it("7. Tuplet-safe case", () => {
    const a = makeNote("tu1", { time: 0, duration: 2 / 3 });
    const b = makeNote("tu2", { time: 2 / 3, duration: 2 / 3 });
    const c = makeNote("tu3", { time: 4 / 3, duration: 2 / 3 });
    const state = snapshotFrom({
      notes: [a.note, b.note, c.note],
      routing: [
        { noteId: "tu1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "tu2", staffId: b.staffId, voiceId: b.voiceId },
        { noteId: "tu3", staffId: c.staffId, voiceId: c.voiceId },
      ],
      tuplets: {
        tuplets: {
          tup1: {
            relation: "tuplet",
            id: asTupletGroupId("tup1"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            noteIds: [asNoteId("tu1"), asNoteId("tu2"), asNoteId("tu3")],
            actualNotes: 3,
            normalNotes: 2,
            bracket: "auto",
            numberDisplay: "number",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("tu1"), asNoteId("tu2"), asNoteId("tu3")],
      duration: { base: "eighth", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("applied");
  });

  it("8. Tuplet conflict rejection", () => {
    const a = makeNote("tx1", { time: 0, duration: 2 / 3 });
    const b = makeNote("tx2", { time: 2 / 3, duration: 2 / 3 });
    const c = makeNote("tx3", { time: 4 / 3, duration: 2 / 3 });
    const state = snapshotFrom({
      notes: [a.note, b.note, c.note],
      routing: [
        { noteId: "tx1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "tx2", staffId: b.staffId, voiceId: b.voiceId },
        { noteId: "tx3", staffId: c.staffId, voiceId: c.voiceId },
      ],
      tuplets: {
        tuplets: {
          tupX: {
            relation: "tuplet",
            id: asTupletGroupId("tupX"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            noteIds: [asNoteId("tx1"), asNoteId("tx2"), asNoteId("tx3")],
            actualNotes: 3,
            normalNotes: 2,
            bracket: "auto",
            numberDisplay: "number",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("tx1")],
      duration: { base: "quarter", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_TUPLET_CONFLICT
      )
    ).toBe(true);
  });

  it("9. Tie conflict rejection", () => {
    const a = makeNote("t1", { pitch: "C5", time: 0, duration: 1 });
    const b = makeNote("t2", { pitch: "C5", time: 1, duration: 1 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "t1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "t2", staffId: b.staffId, voiceId: b.voiceId },
      ],
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            fromNoteId: asNoteId("t1"),
            toNoteId: asNoteId("t2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("t1")],
      duration: { base: "eighth", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_TIE_CONFLICT
      )
    ).toBe(true);
  });

  it("10. Beam revalidation", () => {
    // Distinct voices so collisionOk does not pre-empt beam revalidation.
    const staffId = pianoStaff(0);
    const voice1 = voiceCatalog().voices.find(
      (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
    )!.id;
    const voice2 = voiceCatalog().voices.find(
      (v) => v.ordinal === 2 && String(v.homeStaffId) === String(staffId)
    )!.id;
    const a = makeNote("b1", { time: 0, duration: 0.5 });
    const b = makeNote("b2", { time: 0.5, duration: 0.5, pitch: "E5" });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "b1", staffId, voiceId: voice1 },
        { noteId: "b2", staffId, voiceId: voice2 },
      ],
      beamOverrides: {
        overrides: {
          beam1: {
            relation: "beamOverride",
            id: asBeamOverrideId("beam1"),
            instrumentId: PIANO,
            voiceId: voice1,
            noteIds: [asNoteId("b1"), asNoteId("b2")],
            mode: "beam",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("b1")],
      duration: { base: "quarter", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_BEAM_CONFLICT
      )
    ).toBe(true);
  });

  it("11. Tremolo revalidation", () => {
    // Spaced so duration mismatch fails without voice-overlap pre-emption.
    const a = makeNote("tr1", { time: 0, duration: 1 });
    const b = makeNote("tr2", { time: 2, duration: 1, pitch: "G5" });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "tr1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "tr2", staffId: b.staffId, voiceId: b.voiceId },
      ],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        tremolos: {
          bt1: {
            mark: "betweenTremolo",
            id: asTremoloId("bt1"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            firstTarget: { type: "note", noteId: asNoteId("tr1") },
            secondTarget: { type: "note", noteId: asNoteId("tr2") },
            strokes: 2,
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDuration(state, {
      noteIds: [asNoteId("tr1")],
      duration: { base: "half", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_BEAM_CONFLICT
      )
    ).toBe(true);
  });

  it("12. Move within measure", () => {
    const a = makeNote("mw", { time: 0, duration: 1 });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "mw", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("mw"),
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: false,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.time).toBe(1);
  });

  it("13. Move across measures", () => {
    const a = makeNote("mx", { time: 0, duration: 1 });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "mx", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("mx"),
          measureId: MEASURE_1,
          position: { numerator: 0, denominator: 1 },
        },
      ],
      preserveRelativeOffsets: false,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.time).toBe(4);
    expect(result.changeSet.measureIds.map(String).sort()).toEqual(
      ["m-0", "m-1"].sort()
    );
  });

  it("14. Move complete chord", () => {
    const c1 = makeNote("mc1", { pitch: "C5", time: 0, duration: 1 });
    const c2 = makeNote("mc2", { pitch: "E5", time: 0, duration: 1 });
    const state = snapshotFrom({
      notes: [c1.note, c2.note],
      routing: [
        { noteId: "mc1", staffId: c1.staffId, voiceId: c1.voiceId },
        { noteId: "mc2", staffId: c2.staffId, voiceId: c2.voiceId },
      ],
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("mc1"),
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 4 },
        },
        {
          noteId: asNoteId("mc2"),
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: true,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.every((n) => n.time === 1)).toBe(true);
  });

  it("15. Preserve relative offsets", () => {
    const a = makeNote("pr1", { time: 0, duration: 0.5 });
    const b = makeNote("pr2", { time: 1, duration: 0.5, pitch: "E5" });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "pr1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "pr2", staffId: b.staffId, voiceId: b.voiceId },
      ],
    });
    const ok = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("pr1"),
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 4 },
        },
        {
          noteId: asNoteId("pr2"),
          measureId: MEASURE_0,
          position: { numerator: 2, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: true,
    });
    expect(ok.status).toBe("applied");

    const bad = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("pr1"),
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 4 },
        },
        {
          noteId: asNoteId("pr2"),
          measureId: MEASURE_0,
          position: { numerator: 3, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: true,
    });
    expect(bad.status).toBe("rejected");
  });

  it("16. Invalid position rejection", () => {
    const a = makeNote("ip");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "ip", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("ip"),
          measureId: MEASURE_0,
          position: { numerator: -1, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: false,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_POSITION_INVALID
      )
    ).toBe(true);
  });

  it("17. Destination measure missing", () => {
    const a = makeNote("dm");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "dm", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("dm"),
          measureId: asMeasureId("m-missing"),
          position: { numerator: 0, denominator: 1 },
        },
      ],
      preserveRelativeOffsets: false,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_DESTINATION_MISSING
      )
    ).toBe(true);
  });

  it("18. Destination overfull rollback", () => {
    const a = makeNote("dof", { duration: 2 });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "dof", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const before = JSON.stringify(state.tracks);
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("dof"),
          measureId: MEASURE_0,
          position: { numerator: 3, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: false,
    });
    expect(result.status).toBe("rejected");
    expect(JSON.stringify(result.state.tracks)).toBe(before);
  });

  it("19. Glissando ordering conflict", () => {
    const a = makeNote("g1", { pitch: "C5", time: 0, duration: 1 });
    const b = makeNote("g2", { pitch: "G5", time: 2, duration: 1 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "g1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "g2", staffId: b.staffId, voiceId: b.voiceId },
      ],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        glissandos: {
          gl1: {
            mark: "glissando",
            id: asGlissandoId("gl1"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            fromNoteId: asNoteId("g1"),
            toNoteId: asNoteId("g2"),
            kind: "glissando",
            lineStyle: "wavy",
            text: "gliss.",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("g1"),
          measureId: MEASURE_0,
          position: { numerator: 3, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: false,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT
      )
    ).toBe(true);
  });

  it("20. Arpeggio onset normalization/rejection", () => {
    const a = makeNote("ar1", { pitch: "C5", time: 0, duration: 1 });
    const b = makeNote("ar2", { pitch: "E5", time: 0, duration: 1 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "ar1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "ar2", staffId: b.staffId, voiceId: b.voiceId },
      ],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        arpeggios: {
          arp1: {
            mark: "arpeggio",
            id: asArpeggioId("arp1"),
            instrumentId: PIANO,
            targetNoteIds: [asNoteId("ar1"), asNoteId("ar2")],
            direction: "up",
            style: "normal",
            spansStaves: false,
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("ar1"),
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: false,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_RELATION_CONFLICT
      )
    ).toBe(true);
  });

  it("21. Staff/time-anchored marks remain fixed", () => {
    const a = makeNote("anch");
    const staffId = a.staffId;
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "anch", staffId, voiceId: a.voiceId }],
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        dynamics: {
          d1: {
            mark: "dynamic",
            id: asDynamicMarkId("d1"),
            kind: "mf",
            anchor: {
              instrumentId: PIANO,
              staffId,
              measureId: MEASURE_0,
              position: { numerator: 0, denominator: 1 },
            },
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("anch"),
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: false,
    });
    expect(result.status).toBe("applied");
    expect(result.state.expressiveMarks?.dynamics.d1?.anchor.position).toEqual({
      numerator: 0,
      denominator: 1,
    });
  });

  it("22. Note-attached articulation follows note", () => {
    const a = makeNote("art");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "art", staffId: a.staffId, voiceId: a.voiceId }],
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        articulations: {
          a1: {
            mark: "articulation",
            id: asArticulationId("a1"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            target: { type: "note", noteId: asNoteId("art") },
            kind: "staccato",
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("art"),
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 2 },
        },
      ],
      preserveRelativeOffsets: false,
    });
    expect(result.status).toBe("applied");
    expect(result.state.expressiveMarks?.articulations.a1?.target).toEqual({
      type: "note",
      noteId: asNoteId("art"),
    });
    expect(result.state.tracks.strings[0]?.time).toBe(2);
  });

  it("23. Precise multi-measure ChangeSet", () => {
    const a = makeNote("cs1", { time: 0 });
    const b = makeNote("cs2", { time: 1, pitch: "E5" });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "cs1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "cs2", staffId: b.staffId, voiceId: b.voiceId },
      ],
    });
    const result = dispatchMove(state, {
      moves: [
        {
          noteId: asNoteId("cs1"),
          measureId: MEASURE_1,
          position: { numerator: 0, denominator: 1 },
        },
        {
          noteId: asNoteId("cs2"),
          measureId: MEASURE_1,
          position: { numerator: 1, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: true,
    });
    expect(result.status).toBe("applied");
    expect(result.changeSet.noteIds.map(String).sort()).toEqual(["cs1", "cs2"]);
    expect(result.changeSet.measureIds.map(String).sort()).toEqual(
      ["m-0", "m-1"].sort()
    );
    expect(result.changeSet.structuralChange).toBe(false);
  });

  it("24. Handler purity and immutability", () => {
    const src = stripComments(readFileSync(HANDLER_FILE, "utf8"));
    expect(src).not.toMatch(
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/
    );
    expect(src).not.toMatch(/from ["']react["']/);
    expect(src).not.toMatch(/SystemRenderCache/);
    const a = makeNote("im");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "im", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const before = state.tracks;
    dispatchDuration(state, {
      noteIds: [asNoteId("im")],
      duration: { base: "half", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(state.tracks).toBe(before);
  });

  it("25. Full Score policy allows rhythmic commands", () => {
    expect(
      isFullScoreSurfaceMutationAllowed(SET_FULL_SCORE_NOTE_DURATION_V1)
    ).toBe(true);
    expect(
      isFullScoreSurfaceMutationAllowed(MOVE_FULL_SCORE_NOTES_IN_TIME_V1)
    ).toBe(true);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toContain(
      SET_FULL_SCORE_NOTE_DURATION_V1
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    const a = makeNote("fs");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "fs", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchDuration(
      state,
      {
        noteIds: [asNoteId("fs")],
        duration: { base: "eighth", dots: 0 },
        chordPolicy: "selectedNotes",
      },
      "fullScore"
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.duration).toBe(0.5);
  });
});
