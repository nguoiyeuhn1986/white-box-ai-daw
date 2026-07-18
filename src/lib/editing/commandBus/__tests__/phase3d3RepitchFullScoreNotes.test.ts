import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3D.3 — REPITCH_FULL_SCORE_NOTES_V1 pure handler tests.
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
import {
  asArpeggioId,
  asGlissandoId,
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
  FULL_SCORE_REPITCH_COMMAND_VERSION,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  registerFullScoreRepitchHandlers,
  REPITCH_FULL_SCORE_NOTES_V1,
  REPITCH_NOTES_DIAGNOSTIC_CODES,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type RepitchFullScoreNotesPayloadV1,
} from "@/lib/editing/commandBus";
import type { FullScorePitchInput } from "@/lib/fullScoreInput/types";

const HANDLER_FILE = join(
  process.cwd(),
  "src/lib/editing/commandBus/fullScoreRepitchCommands.ts"
);

const projectId = asProjectId("phase3d3-repitch");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

const MEASURE_0 = asMeasureId("m-0");
const MEASURES = Object.freeze([{ id: MEASURE_0, order: 0 }] as const);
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

function pitch(
  step: FullScorePitchInput["step"],
  octave: number,
  accidental?: FullScorePitchInput["accidental"]
): FullScorePitchInput {
  return accidental ? { step, octave, accidental } : { step, octave };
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
      performanceMarks:
        input.performanceMarks ?? emptyPerformanceMarkState(),
    },
    asEditRevision(0)
  );
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  expect(registerFullScoreRepitchHandlers(registry).ok).toBe(true);
  return registry;
}

function ctx(surface: "fullScore" | "headless" = "headless") {
  return createEditCommandContext({
    surface,
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "r3" }),
    activeInstrumentId: PIANO,
    scoreDocument: documentSlice,
    voiceDefinitions: voiceCatalog().voices,
    measures: [...MEASURES],
    measureBeats: 4,
  });
}

function dispatchRepitch(
  state: CommandBusHistoryState,
  payload: RepitchFullScoreNotesPayloadV1,
  surface: "fullScore" | "headless" = "headless"
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(
        `rep-${payload.changes.map((c) => c.noteId).join("-")}`
      ),
      type: REPITCH_FULL_SCORE_NOTES_V1,
      version: FULL_SCORE_REPITCH_COMMAND_VERSION,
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

describe("Phase 3D.3 REPITCH_FULL_SCORE_NOTES_V1", () => {
  it("1. Repitch one note", () => {
    const a = makeNote("n1", { pitch: "C5" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "n1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("n1"), pitch: pitch("D", 5) }],
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.pitch).toBe("D5");
  });

  it("2. Repitch several notes", () => {
    const a = makeNote("a", { pitch: "C5", time: 0 });
    const b = makeNote("b", { pitch: "E5", time: 1 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "a", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "b", staffId: b.staffId, voiceId: b.voiceId },
      ],
    });
    const result = dispatchRepitch(state, {
      changes: [
        { noteId: asNoteId("a"), pitch: pitch("D", 5) },
        { noteId: asNoteId("b"), pitch: pitch("F", 5) },
      ],
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.pitch)).toEqual([
      "D5",
      "F5",
    ]);
  });

  it("3. Chord pitches change atomically", () => {
    const c1 = makeNote("c1", { pitch: "C5", time: 0 });
    const c2 = makeNote("c2", { pitch: "E5", time: 0 });
    const state = snapshotFrom({
      notes: [c1.note, c2.note],
      routing: [
        { noteId: "c1", staffId: c1.staffId, voiceId: c1.voiceId },
        { noteId: "c2", staffId: c2.staffId, voiceId: c2.voiceId },
      ],
    });
    const result = dispatchRepitch(state, {
      changes: [
        { noteId: asNoteId("c1"), pitch: pitch("D", 5) },
        { noteId: asNoteId("c2"), pitch: pitch("F", 5) },
      ],
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.pitch).sort()).toEqual([
      "D5",
      "F5",
    ]);
  });

  it("4. Staff remains unchanged", () => {
    const a = makeNote("s1", { pitch: "C5" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "s1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const beforeStaff = state.noteRouting.assignments["s1"]?.staffId;
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("s1"), pitch: pitch("C", 3) }],
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["s1"]?.staffId).toBe(beforeStaff);
    expect(result.state.noteRouting).toBe(state.noteRouting);
  });

  it("5. Voice remains unchanged", () => {
    const a = makeNote("v1");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "v1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("v1"), pitch: pitch("G", 5) }],
    });
    expect(result.state.voiceRouting).toBe(state.voiceRouting);
    expect(result.state.voiceRouting?.assignments["v1"]?.voiceId).toBe(a.voiceId);
  });

  it("6. Onset remains unchanged", () => {
    const a = makeNote("o1", { time: 2 });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "o1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("o1"), pitch: pitch("A", 4) }],
    });
    expect(result.state.tracks.strings[0]?.time).toBe(2);
  });

  it("7. Duration remains unchanged", () => {
    const a = makeNote("d1", { duration: 2 });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "d1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("d1"), pitch: pitch("B", 4) }],
    });
    expect(result.state.tracks.strings[0]?.duration).toBe(2);
  });

  it("8. Piano lower note remains lower", () => {
    const lower = makeNote("lo", { staffIndex: 1, pitch: "C3" });
    const state = snapshotFrom({
      notes: [lower.note],
      routing: [
        { noteId: "lo", staffId: lower.staffId, voiceId: lower.voiceId },
      ],
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("lo"), pitch: pitch("C", 6) }],
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["lo"]?.staffId).toBe(
      lower.staffId
    );
    expect(result.state.tracks.strings[0]?.staffClef).toBe("bass");
  });

  it("9. Piano upper note remains upper", () => {
    const upper = makeNote("up", { staffIndex: 0, pitch: "C5" });
    const state = snapshotFrom({
      notes: [upper.note],
      routing: [
        { noteId: "up", staffId: upper.staffId, voiceId: upper.voiceId },
      ],
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("up"), pitch: pitch("C", 2) }],
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["up"]?.staffId).toBe(
      upper.staffId
    );
    expect(result.state.tracks.strings[0]?.staffClef).toBe("treble");
  });

  it("10. No pitch split rerun", () => {
    const src = stripComments(readFileSync(HANDLER_FILE, "utf8"));
    expect(src).not.toMatch(/pianoSplitStaffIndex|resolveStaffForNote\(/);
    expect(src).toMatch(/noteUpdatesForPartRepitch/);
    const a = makeNote("ps", { staffIndex: 0, pitch: "C5" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "ps", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const routingRef = state.noteRouting;
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("ps"), pitch: pitch("C", 2) }],
    });
    expect(result.state.noteRouting).toBe(routingRef);
  });

  it("11. No-op result", () => {
    const a = makeNote("noop", { pitch: "C5" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "noop", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("noop"), pitch: pitch("C", 5) }],
    });
    expect(result.status).toBe("noop");
    expect(result.state).toBe(state);
  });

  it("12. Invalid pitch rejection", () => {
    const a = makeNote("bad");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "bad", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchRepitch(state, {
      changes: [
        {
          noteId: asNoteId("bad"),
          pitch: { step: "C", octave: 99 },
        },
      ],
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_PITCH_INVALID
      )
    ).toBe(true);
  });

  it("13. Missing note rollback", () => {
    const a = makeNote("keep", { pitch: "C5" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "keep", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const before = JSON.stringify(state.tracks);
    const result = dispatchRepitch(state, {
      changes: [
        { noteId: asNoteId("keep"), pitch: pitch("D", 5) },
        { noteId: asNoteId("missing"), pitch: pitch("E", 5) },
      ],
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_NOTE_NOT_FOUND
      )
    ).toBe(true);
    expect(JSON.stringify(result.state.tracks)).toBe(before);
  });

  it("14. Tie-valid repitch", () => {
    const a = makeNote("t1", { pitch: "C5", time: 0 });
    const b = makeNote("t2", { pitch: "C5", time: 1 });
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
    const result = dispatchRepitch(state, {
      changes: [
        { noteId: asNoteId("t1"), pitch: pitch("D", 5) },
        { noteId: asNoteId("t2"), pitch: pitch("D", 5) },
      ],
    });
    expect(result.status).toBe("applied");
    expect(result.state.ties?.ties.tie1).toBeDefined();
    expect(result.changeSet.relationIds).toContain("tie1");
  });

  it("15. Tie-conflicting repitch rejected", () => {
    const a = makeNote("tc1", { pitch: "C5", time: 0 });
    const b = makeNote("tc2", { pitch: "C5", time: 1 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "tc1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "tc2", staffId: b.staffId, voiceId: b.voiceId },
      ],
      ties: {
        ties: {
          tieX: {
            relation: "tie",
            id: asTieRelationId("tieX"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            fromNoteId: asNoteId("tc1"),
            toNoteId: asNoteId("tc2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("tc1"), pitch: pitch("E", 5) }],
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_TIE_CONFLICT
      )
    ).toBe(true);
    expect(result.state.tracks.strings[0]?.pitch).toBe("C5");
    expect(result.state.ties?.ties.tieX).toBeDefined();
  });

  it("16. Glissando endpoint update", () => {
    const a = makeNote("g1", { pitch: "C5", time: 0 });
    const b = makeNote("g2", { pitch: "G5", time: 2 });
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
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("g1"), pitch: pitch("D", 5) }],
    });
    expect(result.status).toBe("applied");
    expect(result.state.performanceMarks?.glissandos.gl1).toBeDefined();
    expect(result.state.tracks.strings.find((n) => n.id === "g1")?.pitch).toBe(
      "D5"
    );
  });

  it("17. Same-pitch conflict", () => {
    const a = makeNote("sp1", { pitch: "C5", time: 0 });
    const b = makeNote("sp2", { pitch: "G5", time: 2 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "sp1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "sp2", staffId: b.staffId, voiceId: b.voiceId },
      ],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        glissandos: {
          glSame: {
            mark: "glissando",
            id: asGlissandoId("glSame"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            fromNoteId: asNoteId("sp1"),
            toNoteId: asNoteId("sp2"),
            kind: "glissando",
            lineStyle: "straight",
            text: "none",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("sp2"), pitch: pitch("C", 5) }],
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_GLISSANDO_CONFLICT
      )
    ).toBe(true);
  });

  it("18. Arpeggio target preserved", () => {
    const a = makeNote("ar1", { pitch: "C5", time: 0 });
    const b = makeNote("ar2", { pitch: "E5", time: 0 });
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
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("ar1"), pitch: pitch("D", 5) }],
    });
    expect(result.status).toBe("applied");
    expect(result.state.performanceMarks?.arpeggios.arp1?.targetNoteIds).toEqual(
      [asNoteId("ar1"), asNoteId("ar2")]
    );
  });

  it("19. Input immutability", () => {
    const a = makeNote("im", { pitch: "C5" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "im", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const beforeTracks = state.tracks;
    dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("im"), pitch: pitch("E", 5) }],
    });
    expect(state.tracks).toBe(beforeTracks);
    expect(state.tracks.strings[0]?.pitch).toBe("C5");
  });

  it("20. Precise ChangeSet", () => {
    const a = makeNote("cs", { pitch: "C5" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "cs", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchRepitch(state, {
      changes: [{ noteId: asNoteId("cs"), pitch: pitch("F", 5) }],
    });
    expect(result.status).toBe("applied");
    expect(result.changeSet.noteIds).toEqual([asNoteId("cs")]);
    expect(result.changeSet.instrumentIds).toEqual([PIANO]);
    expect(result.changeSet.staffIds).toEqual([a.staffId]);
    expect(result.changeSet.measureIds).toEqual([MEASURE_0]);
    expect(result.changeSet.structuralChange).toBe(false);
  });

  it("21. Handler purity", () => {
    const src = stripComments(readFileSync(HANDLER_FILE, "utf8"));
    expect(src).not.toMatch(
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/
    );
    expect(src).not.toMatch(/from ["']react["']/);
    expect(src).not.toMatch(/from ["']@\/store\//);
    expect(src).not.toMatch(/SystemRenderCache/);
  });

  it("22. Full Score surface allows repitch command", () => {
    expect(isFullScoreSurfaceMutationAllowed(REPITCH_FULL_SCORE_NOTES_V1)).toBe(
      true
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toContain(
      REPITCH_FULL_SCORE_NOTES_V1
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    const a = makeNote("fs");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "fs", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchRepitch(
      state,
      { changes: [{ noteId: asNoteId("fs"), pitch: pitch("G", 5) }] },
      "fullScore"
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.pitch).toBe("G5");
  });
});
