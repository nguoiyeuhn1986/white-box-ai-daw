import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3D.5 — Full Score staff + voice reassignment command tests.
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
  asVoiceId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import { asBeamOverrideId, emptyBeamOverrideState } from "@/types/beamOverride";
import {
  asArpeggioId,
  asTremoloId,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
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
  FULL_SCORE_REASSIGN_COMMAND_VERSION,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  REASSIGN_DIAGNOSTIC_CODES,
  REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
  REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
  registerFullScoreReassignHandlers,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type ReassignFullScoreNotesToStaffPayloadV1,
  type ReassignFullScoreNotesToVoicePayloadV1,
} from "@/lib/editing/commandBus";

const HANDLER_FILE = join(
  process.cwd(),
  "src/lib/editing/commandBus/fullScoreReassignCommands.ts"
);

const projectId = asProjectId("phase3d5-reassign");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

const MEASURE_0 = asMeasureId("m-0");
const MEASURES = Object.freeze([{ id: MEASURE_0, order: 0 }] as const);
const PIANO = asInstrumentId("piano");
const HARP = asInstrumentId("harp");
const VIOLIN1 = asInstrumentId("violin1");

function staffFor(legacy: string, index: 0 | 1 = 0) {
  return findStaffForLegacyInstrument(documentSlice, legacy, index)!;
}

function voiceCatalog(instrumentId: string) {
  return resolvePartVoiceCatalog({
    instrumentId,
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceOrdinalOnStaff(
  instrumentId: string,
  staffId: ReturnType<typeof staffFor>,
  ordinal: 1 | 2
) {
  return voiceCatalog(instrumentId).voices.find(
    (v) => v.ordinal === ordinal && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function makeNote(
  id: string,
  overrides: Partial<Note> & {
    staffIndex?: 0 | 1;
    instrument?: string;
  } = {}
) {
  const instrument = overrides.instrument ?? "piano";
  const staffIndex = overrides.staffIndex ?? 0;
  const staffId = staffFor(instrument, staffIndex as 0 | 1);
  const voiceId = voiceOrdinalOnStaff(instrument, staffId, 1);
  const note = createNote({
    id,
    pitch: overrides.pitch ?? (staffIndex === 0 ? "C5" : "C3"),
    duration: overrides.duration ?? 1,
    velocity: overrides.velocity ?? 80,
    time: overrides.time ?? 0,
    instrument,
    track: instrument === "violin1" ? "strings" : "strings",
    staffClef:
      overrides.staffClef ?? (staffIndex === 0 ? "treble" : "bass"),
    writtenDuration: overrides.writtenDuration ?? "q",
  });
  return { note, staffId, voiceId, instrument };
}

function snapshotFrom(input: {
  notes?: Note[];
  routing?: Array<{
    noteId: string;
    staffId: ReturnType<typeof staffFor>;
    voiceId: ReturnType<typeof voiceOrdinalOnStaff>;
  }>;
  ties?: CommandBusHistoryState["ties"];
  beamOverrides?: CommandBusHistoryState["beamOverrides"];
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
      beamOverrides: input.beamOverrides ?? emptyBeamOverrideState(),
      performanceMarks: input.performanceMarks ?? emptyPerformanceMarkState(),
    },
    asEditRevision(0)
  );
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  expect(registerFullScoreReassignHandlers(registry).ok).toBe(true);
  return registry;
}

function ctx(
  instrumentId: string,
  surface: "fullScore" | "headless" = "headless"
) {
  return createEditCommandContext({
    surface,
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "r5" }),
    activeInstrumentId: asInstrumentId(instrumentId),
    scoreDocument: documentSlice,
    voiceDefinitions: voiceCatalog(instrumentId).voices,
    measures: [...MEASURES],
    measureBeats: 4,
  });
}

function dispatchStaff(
  state: CommandBusHistoryState,
  payload: ReassignFullScoreNotesToStaffPayloadV1,
  surface: "fullScore" | "headless" = "headless"
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(`staff-${payload.noteIds.join("-")}`),
      type: REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
      version: FULL_SCORE_REASSIGN_COMMAND_VERSION,
      source: "fullScore",
      payload,
    }),
    context: ctx(String(payload.instrumentId), surface),
  });
}

function dispatchVoice(
  state: CommandBusHistoryState,
  payload: ReassignFullScoreNotesToVoicePayloadV1,
  surface: "fullScore" | "headless" = "headless"
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(`voice-${payload.noteIds.join("-")}`),
      type: REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
      version: FULL_SCORE_REASSIGN_COMMAND_VERSION,
      source: "fullScore",
      payload,
    }),
    context: ctx(String(payload.instrumentId), surface),
  });
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("Phase 3D.5 Full Score staff and voice reassignment", () => {
  it("1. Piano upper → lower", () => {
    const a = makeNote("p1", { staffIndex: 0, pitch: "C5" });
    const lower = staffFor("piano", 1);
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "p1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchStaff(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("p1")],
      targetStaffId: lower,
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.p1?.staffId).toBe(lower);
    expect(result.state.tracks.strings[0]?.staffClef).toBe("bass");
  });

  it("2. Piano lower → upper", () => {
    const a = makeNote("p2", { staffIndex: 1, pitch: "C3" });
    const upper = staffFor("piano", 0);
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "p2", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchStaff(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("p2")],
      targetStaffId: upper,
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.p2?.staffId).toBe(upper);
    expect(result.state.tracks.strings[0]?.staffClef).toBe("treble");
  });

  it("3. Harp staff move", () => {
    const a = makeNote("h1", { instrument: "harp", staffIndex: 0, pitch: "C5" });
    const lower = staffFor("harp", 1);
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "h1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchStaff(state, {
      instrumentId: HARP,
      noteIds: [asNoteId("h1")],
      targetStaffId: lower,
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.h1?.staffId).toBe(lower);
  });

  it("4. Multi-note staff move", () => {
    const a = makeNote("m1", { staffIndex: 0, pitch: "C5" });
    const b = makeNote("m2", { staffIndex: 0, pitch: "E5", time: 1 });
    const lower = staffFor("piano", 1);
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "m1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "m2", staffId: b.staffId, voiceId: b.voiceId },
      ],
    });
    const result = dispatchStaff(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("m1"), asNoteId("m2")],
      targetStaffId: lower,
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.m1?.staffId).toBe(lower);
    expect(result.state.noteRouting.assignments.m2?.staffId).toBe(lower);
  });

  it("5. Voice unchanged", () => {
    const a = makeNote("vu");
    const lower = staffFor("piano", 1);
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "vu", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const voiceBefore = state.voiceRouting;
    const result = dispatchStaff(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("vu")],
      targetStaffId: lower,
    });
    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting).toBe(voiceBefore);
    expect(result.state.voiceRouting?.assignments.vu?.voiceId).toBe(a.voiceId);
  });

  it("6. Pitch unchanged", () => {
    const a = makeNote("pu", { pitch: "F#4" });
    const lower = staffFor("piano", 1);
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "pu", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchStaff(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("pu")],
      targetStaffId: lower,
    });
    expect(result.state.tracks.strings[0]?.pitch).toBe("F#4");
    expect(result.state.tracks.strings[0]?.time).toBe(0);
    expect(result.state.tracks.strings[0]?.duration).toBe(1);
  });

  it("7. Single-staff invalid target", () => {
    const a = makeNote("v1", { instrument: "violin1", staffIndex: 0 });
    const pianoLower = staffFor("piano", 1);
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "v1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchStaff(state, {
      instrumentId: VIOLIN1,
      noteIds: [asNoteId("v1")],
      targetStaffId: pianoLower,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_INVALID
      )
    ).toBe(true);
  });

  it("8. Current staff no-op", () => {
    const a = makeNote("noop");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "noop", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchStaff(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("noop")],
      targetStaffId: a.staffId,
    });
    expect(result.status).toBe("noop");
    expect(result.state).toBe(state);
  });

  it("9. Cross-staff relation revalidation", () => {
    const upper = staffFor("piano", 0);
    const lower = staffFor("piano", 1);
    const a = makeNote("arp1", { staffIndex: 0, pitch: "C5" });
    const b = makeNote("arp2", { staffIndex: 0, pitch: "E5" });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "arp1", staffId: upper, voiceId: a.voiceId },
        { noteId: "arp2", staffId: upper, voiceId: b.voiceId },
      ],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        arpeggios: {
          arp1: {
            mark: "arpeggio",
            id: asArpeggioId("arp1"),
            instrumentId: PIANO,
            targetNoteIds: [asNoteId("arp1"), asNoteId("arp2")],
            direction: "up",
            style: "normal",
            spansStaves: false,
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchStaff(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("arp1")],
      targetStaffId: lower,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_RELATION_CONFLICT
      )
    ).toBe(true);
  });

  it("10. Voice 1 → Voice 2", () => {
    const staffId = staffFor("piano", 0);
    const v1 = voiceOrdinalOnStaff("piano", staffId, 1);
    const v2 = voiceOrdinalOnStaff("piano", staffId, 2);
    const a = makeNote("vc1");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "vc1", staffId, voiceId: v1 }],
    });
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("vc1")],
      targetVoiceId: v2,
    });
    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting?.assignments.vc1?.voiceId).toBe(v2);
    expect(result.state.voiceRouting?.assignments.vc1?.origin).toBe("explicit");
  });

  it("11. Multi-note voice assignment", () => {
    const staffId = staffFor("piano", 0);
    const v1 = voiceOrdinalOnStaff("piano", staffId, 1);
    const v2 = voiceOrdinalOnStaff("piano", staffId, 2);
    const a = makeNote("mv1", { pitch: "C5" });
    const b = makeNote("mv2", { pitch: "E5", time: 1 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "mv1", staffId, voiceId: v1 },
        { noteId: "mv2", staffId, voiceId: v1 },
      ],
    });
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("mv1"), asNoteId("mv2")],
      targetVoiceId: v2,
    });
    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting?.assignments.mv1?.voiceId).toBe(v2);
    expect(result.state.voiceRouting?.assignments.mv2?.voiceId).toBe(v2);
  });

  it("12. Staff unchanged", () => {
    const staffId = staffFor("piano", 0);
    const v1 = voiceOrdinalOnStaff("piano", staffId, 1);
    const v2 = voiceOrdinalOnStaff("piano", staffId, 2);
    const a = makeNote("su");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "su", staffId, voiceId: v1 }],
    });
    const routingBefore = state.noteRouting;
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("su")],
      targetVoiceId: v2,
    });
    expect(result.state.noteRouting).toBe(routingBefore);
    expect(result.state.noteRouting.assignments.su?.staffId).toBe(staffId);
  });

  it("13. Pitch unchanged", () => {
    const staffId = staffFor("piano", 0);
    const v1 = voiceOrdinalOnStaff("piano", staffId, 1);
    const v2 = voiceOrdinalOnStaff("piano", staffId, 2);
    const a = makeNote("pv", { pitch: "A4" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "pv", staffId, voiceId: v1 }],
    });
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("pv")],
      targetVoiceId: v2,
    });
    expect(result.state.tracks.strings[0]?.pitch).toBe("A4");
    expect(result.state.tracks.strings[0]?.time).toBe(0);
    expect(result.state.tracks.strings[0]?.duration).toBe(1);
  });

  it("14. Invalid voice rejection", () => {
    const a = makeNote("iv");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "iv", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("iv")],
      targetVoiceId: asVoiceId("voice-does-not-exist"),
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_INVALID
      )
    ).toBe(true);
  });

  it("15. Current voice no-op", () => {
    const a = makeNote("cv");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "cv", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("cv")],
      targetVoiceId: a.voiceId,
    });
    expect(result.status).toBe("noop");
    expect(result.state).toBe(state);
  });

  it("16. Tie conflict rejection", () => {
    const staffId = staffFor("piano", 0);
    const v1 = voiceOrdinalOnStaff("piano", staffId, 1);
    const v2 = voiceOrdinalOnStaff("piano", staffId, 2);
    const a = makeNote("t1", { pitch: "C5", time: 0 });
    const b = makeNote("t2", { pitch: "C5", time: 1 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "t1", staffId, voiceId: v1 },
        { noteId: "t2", staffId, voiceId: v1 },
      ],
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: PIANO,
            voiceId: v1,
            fromNoteId: asNoteId("t1"),
            toNoteId: asNoteId("t2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("t1")],
      targetVoiceId: v2,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_RELATION_CONFLICT
      )
    ).toBe(true);
  });

  it("17. Beam conflict rejection", () => {
    const staffId = staffFor("piano", 0);
    const v1 = voiceOrdinalOnStaff("piano", staffId, 1);
    const v2 = voiceOrdinalOnStaff("piano", staffId, 2);
    const a = makeNote("b1", { time: 0, duration: 0.5 });
    const b = makeNote("b2", { time: 0.5, duration: 0.5, pitch: "E5" });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "b1", staffId, voiceId: v1 },
        { noteId: "b2", staffId, voiceId: v1 },
      ],
      beamOverrides: {
        overrides: {
          beam1: {
            relation: "beamOverride",
            id: asBeamOverrideId("beam1"),
            instrumentId: PIANO,
            voiceId: v1,
            noteIds: [asNoteId("b1"), asNoteId("b2")],
            mode: "beam",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("b1")],
      targetVoiceId: v2,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_RELATION_CONFLICT
      )
    ).toBe(true);
  });

  it("18. Tremolo conflict rejection", () => {
    const staffId = staffFor("piano", 0);
    const v1 = voiceOrdinalOnStaff("piano", staffId, 1);
    const v2 = voiceOrdinalOnStaff("piano", staffId, 2);
    const a = makeNote("tr1", { time: 0 });
    const b = makeNote("tr2", { time: 1, pitch: "G5" });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "tr1", staffId, voiceId: v1 },
        { noteId: "tr2", staffId, voiceId: v1 },
      ],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        tremolos: {
          bt1: {
            mark: "betweenTremolo",
            id: asTremoloId("bt1"),
            instrumentId: PIANO,
            voiceId: v1,
            firstTarget: { type: "note", noteId: asNoteId("tr1") },
            secondTarget: { type: "note", noteId: asNoteId("tr2") },
            strokes: 2,
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("tr1")],
      targetVoiceId: v2,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === REASSIGN_DIAGNOSTIC_CODES.REASSIGN_VOICE_RELATION_CONFLICT
      )
    ).toBe(true);
  });

  it("19. Unrelated routing unchanged", () => {
    const upper = staffFor("piano", 0);
    const lower = staffFor("piano", 1);
    const a = makeNote("ur1", { staffIndex: 0 });
    const b = makeNote("ur2", { staffIndex: 1, pitch: "C3" });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "ur1", staffId: upper, voiceId: a.voiceId },
        { noteId: "ur2", staffId: lower, voiceId: b.voiceId },
      ],
    });
    const result = dispatchStaff(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("ur1")],
      targetStaffId: lower,
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.ur2?.staffId).toBe(lower);
    expect(result.state.voiceRouting?.assignments.ur2?.voiceId).toBe(b.voiceId);
  });

  it("20. Atomic rollback", () => {
    const staffId = staffFor("piano", 0);
    const v1 = voiceOrdinalOnStaff("piano", staffId, 1);
    const v2 = voiceOrdinalOnStaff("piano", staffId, 2);
    const a = makeNote("at1");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "at1", staffId, voiceId: v1 }],
    });
    const before = JSON.stringify(state.voiceRouting);
    const result = dispatchVoice(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("at1"), asNoteId("missing-note")],
      targetVoiceId: v2,
    });
    expect(result.status).toBe("rejected");
    expect(JSON.stringify(result.state.voiceRouting)).toBe(before);
    expect(result.state).toBe(state);
  });

  it("21. Handler purity", () => {
    const src = stripComments(readFileSync(HANDLER_FILE, "utf8"));
    expect(src).not.toMatch(
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/
    );
    expect(src).not.toMatch(/from ["']react["']/);
    expect(src).not.toMatch(/SystemRenderCache/);
    const a = makeNote("im");
    const lower = staffFor("piano", 1);
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "im", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const before = state.noteRouting;
    dispatchStaff(state, {
      instrumentId: PIANO,
      noteIds: [asNoteId("im")],
      targetStaffId: lower,
    });
    expect(state.noteRouting).toBe(before);
  });

  it("22. Full Score policy allows reassign commands", () => {
    expect(
      isFullScoreSurfaceMutationAllowed(REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1)
    ).toBe(true);
    expect(
      isFullScoreSurfaceMutationAllowed(REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1)
    ).toBe(true);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toContain(
      REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    const a = makeNote("fs");
    const lower = staffFor("piano", 1);
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "fs", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchStaff(
      state,
      {
        instrumentId: PIANO,
        noteIds: [asNoteId("fs")],
        targetStaffId: lower,
      },
      "fullScore"
    );
    expect(result.status).toBe("applied");
    expect(String(result.state.noteRouting.assignments["fs"]?.staffId)).toBe(
      String(lower)
    );
  });
});
