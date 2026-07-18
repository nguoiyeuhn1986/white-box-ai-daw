import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3D.2 — DELETE_FULL_SCORE_NOTES_V1 pure handler tests.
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
import { asSlurRelationId, emptySlurRelationState } from "@/types/notationSlur";
import { asTupletGroupId, emptyTupletGroupState } from "@/types/notationTuplet";
import { asBeamOverrideId, emptyBeamOverrideState } from "@/types/beamOverride";
import {
  asDynamicMarkId,
  asHairpinId,
  emptyExpressiveMarkState,
} from "@/types/expressiveMarks";
import {
  asArpeggioId,
  asGlissandoId,
  asOttavaSpanId,
  asPedalSpanId,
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
  DELETE_FULL_SCORE_NOTES_V1,
  DELETE_NOTES_DIAGNOSTIC_CODES,
  dispatchEditCommand,
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  FULL_SCORE_DELETE_COMMAND_VERSION,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  registerFullScoreDeleteHandlers,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type DeleteFullScoreNotesPayloadV1,
} from "@/lib/editing/commandBus";

const HANDLER_FILE = join(
  process.cwd(),
  "src/lib/editing/commandBus/fullScoreDeleteCommands.ts"
);

const projectId = asProjectId("phase3d2-delete");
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

function makeNote(
  id: string,
  overrides: Partial<Note> & { staffIndex?: 0 | 1; time?: number } = {}
): {
  note: Note;
  staffId: ReturnType<typeof pianoStaff>;
  voiceId: ReturnType<typeof voiceForStaff>;
} {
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
  slurs?: CommandBusHistoryState["slurs"];
  tuplets?: CommandBusHistoryState["tuplets"];
  beamOverrides?: CommandBusHistoryState["beamOverrides"];
  expressiveMarks?: CommandBusHistoryState["expressiveMarks"];
  performanceMarks?: CommandBusHistoryState["performanceMarks"];
}): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const notes = input.notes ?? [];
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
      tracks: { ...emptyTracks(), strings: notes },
      noteRouting,
      voiceRouting,
      ties: input.ties ?? emptyTieRelationState(),
      slurs: input.slurs ?? emptySlurRelationState(),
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
  expect(registerFullScoreDeleteHandlers(registry).ok).toBe(true);
  return registry;
}

function ctx(surface: "fullScore" | "headless" = "headless") {
  return createEditCommandContext({
    surface,
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "d2" }),
    activeInstrumentId: PIANO,
    scoreDocument: documentSlice,
    voiceDefinitions: voiceCatalog().voices,
    measures: [...MEASURES],
    measureBeats: 4,
  });
}

function dispatchDelete(
  state: CommandBusHistoryState,
  payload: DeleteFullScoreNotesPayloadV1,
  surface: "fullScore" | "headless" = "headless"
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(`del-${payload.noteIds.join("-")}`),
      type: DELETE_FULL_SCORE_NOTES_V1,
      version: FULL_SCORE_DELETE_COMMAND_VERSION,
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

function positionAnchor(staffId: ReturnType<typeof pianoStaff>) {
  return {
    instrumentId: PIANO,
    staffId,
    measureId: MEASURE_0,
    position: { numerator: 0, denominator: 1 },
  };
}

describe("Phase 3D.2 DELETE_FULL_SCORE_NOTES_V1", () => {
  it("1. Delete one note", () => {
    const a = makeNote("n1");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "n1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("n1")],
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.find((n) => n.id === "n1")).toBeUndefined();
  });

  it("2. Delete complete chord", () => {
    const c1 = makeNote("c1", { pitch: "C5", time: 0 });
    const c2 = makeNote("c2", { pitch: "E5", time: 0 });
    const state = snapshotFrom({
      notes: [c1.note, c2.note],
      routing: [
        { noteId: "c1", staffId: c1.staffId, voiceId: c1.voiceId },
        { noteId: "c2", staffId: c2.staffId, voiceId: c2.voiceId },
      ],
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("c1"), asNoteId("c2")],
      deletionMode: "wholeChord",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
  });

  it("3. Multi-note deletion", () => {
    const a = makeNote("a", { time: 0 });
    const b = makeNote("b", { time: 1 });
    const c = makeNote("c", { time: 2 });
    const state = snapshotFrom({
      notes: [a.note, b.note, c.note],
      routing: [
        { noteId: "a", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "b", staffId: b.staffId, voiceId: b.voiceId },
        { noteId: "c", staffId: c.staffId, voiceId: c.voiceId },
      ],
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("a"), asNoteId("c")],
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.id)).toEqual(["b"]);
  });

  it("4. Multi-staff deletion", () => {
    const u = makeNote("u", { staffIndex: 0 });
    const l = makeNote("l", { staffIndex: 1, pitch: "C3" });
    const state = snapshotFrom({
      notes: [u.note, l.note],
      routing: [
        { noteId: "u", staffId: u.staffId, voiceId: u.voiceId },
        { noteId: "l", staffId: l.staffId, voiceId: l.voiceId },
      ],
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("u"), asNoteId("l")],
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.changeSet.staffIds).toEqual(
      [u.staffId, l.staffId].map(String).sort()
    );
  });

  it("5. Routing removed", () => {
    const a = makeNote("r1");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "r1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("r1")],
      deletionMode: "selectedNotes",
    });
    expect(result.state.noteRouting.assignments["r1"]).toBeUndefined();
  });

  it("6. Voice routing removed", () => {
    const a = makeNote("v1");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "v1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("v1")],
      deletionMode: "selectedNotes",
    });
    expect(result.state.voiceRouting?.assignments["v1"]).toBeUndefined();
  });

  it("7. Tie cleanup", () => {
    const a = makeNote("t1", { time: 0 });
    const b = makeNote("t2", { time: 1 });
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
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("t1")],
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.ties?.ties.tie1).toBeUndefined();
    expect(result.changeSet.relationIds).toContain("tie1");
  });

  it("8. Slur cleanup", () => {
    const a = makeNote("s1", { time: 0 });
    const b = makeNote("s2", { time: 2 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "s1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "s2", staffId: b.staffId, voiceId: b.voiceId },
      ],
      slurs: {
        slurs: {
          slur1: {
            relation: "slur",
            id: asSlurRelationId("slur1"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            startNoteId: asNoteId("s1"),
            endNoteId: asNoteId("s2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("s2")],
      deletionMode: "selectedNotes",
    });
    expect(result.state.slurs?.slurs.slur1).toBeUndefined();
  });

  it("9. Glissando cleanup", () => {
    const a = makeNote("g1", { time: 0 });
    const b = makeNote("g2", { time: 2, pitch: "G5" });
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
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("g1")],
      deletionMode: "selectedNotes",
    });
    expect(result.state.performanceMarks?.glissandos.gl1).toBeUndefined();
  });

  it("10. Tremolo cleanup", () => {
    const a = makeNote("tr1");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "tr1", staffId: a.staffId, voiceId: a.voiceId }],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        tremolos: {
          trem1: {
            mark: "singleTremolo",
            id: asTremoloId("trem1"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            target: { type: "note", noteId: asNoteId("tr1") },
            strokes: 3,
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("tr1")],
      deletionMode: "selectedNotes",
    });
    expect(result.state.performanceMarks?.tremolos.trem1).toBeUndefined();
  });

  it("11. Arpeggio normalization", () => {
    const a = makeNote("ar1", { pitch: "C5", time: 0 });
    const b = makeNote("ar2", { pitch: "E5", time: 0 });
    const c = makeNote("ar3", { pitch: "G5", time: 0 });
    const state = snapshotFrom({
      notes: [a.note, b.note, c.note],
      routing: [
        { noteId: "ar1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "ar2", staffId: b.staffId, voiceId: b.voiceId },
        { noteId: "ar3", staffId: c.staffId, voiceId: c.voiceId },
      ],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        arpeggios: {
          arp1: {
            mark: "arpeggio",
            id: asArpeggioId("arp1"),
            instrumentId: PIANO,
            targetNoteIds: [asNoteId("ar1"), asNoteId("ar2"), asNoteId("ar3")],
            direction: "up",
            style: "normal",
            spansStaves: false,
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("ar3")],
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.performanceMarks?.arpeggios.arp1).toBeUndefined();
    const remaining = Object.values(result.state.performanceMarks?.arpeggios ?? {});
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.targetNoteIds.map(String).sort()).toEqual(["ar1", "ar2"]);
  });

  it("12. Beam-group normalization", () => {
    const a = makeNote("b1", { time: 0, duration: 0.5 });
    const b = makeNote("b2", { time: 0.5, duration: 0.5 });
    const c = makeNote("b3", { time: 1, duration: 0.5 });
    const state = snapshotFrom({
      notes: [a.note, b.note, c.note],
      routing: [
        { noteId: "b1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "b2", staffId: b.staffId, voiceId: b.voiceId },
        { noteId: "b3", staffId: c.staffId, voiceId: c.voiceId },
      ],
      beamOverrides: {
        overrides: {
          beam1: {
            relation: "beamOverride",
            id: asBeamOverrideId("beam1"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            noteIds: [asNoteId("b1"), asNoteId("b2"), asNoteId("b3")],
            mode: "beam",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("b3")],
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.beamOverrides?.overrides.beam1?.noteIds.map(String)).toEqual(
      ["b1", "b2"]
    );
  });

  it("13. Tuplet safe cleanup/rejection", () => {
    const a = makeNote("tu1", { time: 0, duration: 2 / 3 });
    const b = makeNote("tu2", { time: 2 / 3, duration: 2 / 3 });
    const c = makeNote("tu3", { time: 4 / 3, duration: 2 / 3 });
    const tuplets = {
      tuplets: {
        tup1: {
          relation: "tuplet" as const,
          id: asTupletGroupId("tup1"),
          instrumentId: PIANO,
          voiceId: a.voiceId,
          noteIds: [asNoteId("tu1"), asNoteId("tu2"), asNoteId("tu3")],
          actualNotes: 3,
          normalNotes: 2,
          bracket: "auto" as const,
          numberDisplay: "number" as const,
          origin: "explicit" as const,
        },
      },
    };
    const statePartial = snapshotFrom({
      notes: [a.note, b.note, c.note],
      routing: [
        { noteId: "tu1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "tu2", staffId: b.staffId, voiceId: b.voiceId },
        { noteId: "tu3", staffId: c.staffId, voiceId: c.voiceId },
      ],
      tuplets,
    });
    const rejected = dispatchDelete(statePartial, {
      noteIds: [asNoteId("tu1")],
      deletionMode: "selectedNotes",
    });
    expect(rejected.status).toBe("rejected");
    expect(
      rejected.diagnostics.some(
        (d) =>
          d.code ===
          DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_TUPLET_WOULD_CORRUPT_MEASURE
      )
    ).toBe(true);
    expect(JSON.stringify(rejected.state.tracks)).toBe(
      JSON.stringify(statePartial.tracks)
    );

    const stateFull = snapshotFrom({
      notes: [a.note, b.note, c.note],
      routing: [
        { noteId: "tu1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "tu2", staffId: b.staffId, voiceId: b.voiceId },
        { noteId: "tu3", staffId: c.staffId, voiceId: c.voiceId },
      ],
      tuplets,
    });
    const applied = dispatchDelete(stateFull, {
      noteIds: [asNoteId("tu1"), asNoteId("tu2"), asNoteId("tu3")],
      deletionMode: "selectedNotes",
    });
    expect(applied.status).toBe("applied");
    expect(applied.state.tuplets?.tuplets.tup1).toBeUndefined();
  });

  it("14. Dynamic preserved", () => {
    const a = makeNote("dyn");
    const staffId = a.staffId;
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "dyn", staffId, voiceId: a.voiceId }],
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        dynamics: {
          d1: {
            mark: "dynamic",
            id: asDynamicMarkId("d1"),
            kind: "mf",
            anchor: positionAnchor(staffId),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("dyn")],
      deletionMode: "selectedNotes",
    });
    expect(result.state.expressiveMarks?.dynamics.d1).toBeDefined();
  });

  it("15. Hairpin preserved", () => {
    const a = makeNote("hp");
    const staffId = a.staffId;
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "hp", staffId, voiceId: a.voiceId }],
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        hairpins: {
          h1: {
            mark: "hairpin",
            id: asHairpinId("h1"),
            instrumentId: PIANO,
            staffId,
            kind: "crescendo",
            start: positionAnchor(staffId),
            end: {
              ...positionAnchor(staffId),
              position: { numerator: 1, denominator: 1 },
            },
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("hp")],
      deletionMode: "selectedNotes",
    });
    expect(result.state.expressiveMarks?.hairpins.h1).toBeDefined();
  });

  it("16. Pedal preserved", () => {
    const a = makeNote("ped");
    const staffId = a.staffId;
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "ped", staffId, voiceId: a.voiceId }],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        pedals: {
          p1: {
            mark: "pedal",
            id: asPedalSpanId("p1"),
            instrumentId: PIANO,
            staffId,
            start: positionAnchor(staffId),
            end: {
              ...positionAnchor(staffId),
              position: { numerator: 1, denominator: 1 },
            },
            kind: "sustain",
            style: "line",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("ped")],
      deletionMode: "selectedNotes",
    });
    expect(result.state.performanceMarks?.pedals.p1).toBeDefined();
  });

  it("17. Ottava preserved", () => {
    const a = makeNote("ot");
    const staffId = a.staffId;
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "ot", staffId, voiceId: a.voiceId }],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        ottavas: {
          o1: {
            mark: "ottava",
            id: asOttavaSpanId("o1"),
            instrumentId: PIANO,
            staffId,
            start: positionAnchor(staffId),
            end: {
              ...positionAnchor(staffId),
              position: { numerator: 1, denominator: 1 },
            },
            kind: "8va",
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("ot")],
      deletionMode: "selectedNotes",
    });
    expect(result.state.performanceMarks?.ottavas.o1).toBeDefined();
  });

  it("18. Missing note rejects atomically", () => {
    const a = makeNote("keep");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "keep", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const before = JSON.stringify(state);
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("keep"), asNoteId("missing")],
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_NOTE_NOT_FOUND
      )
    ).toBe(true);
    expect(JSON.stringify(result.state)).toBe(before);
    expect(result.state.tracks.strings).toHaveLength(1);
  });

  it("19. Input state remains immutable", () => {
    const a = makeNote("im");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "im", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const beforeTracks = state.tracks;
    const beforeRouting = state.noteRouting;
    dispatchDelete(state, {
      noteIds: [asNoteId("im")],
      deletionMode: "selectedNotes",
    });
    expect(state.tracks).toBe(beforeTracks);
    expect(state.noteRouting).toBe(beforeRouting);
    expect(state.tracks.strings).toHaveLength(1);
  });

  it("20. Precise ChangeSet", () => {
    const a = makeNote("cs");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "cs", staffId: a.staffId, voiceId: a.voiceId }],
      ties: {
        ties: {
          "tie-cs": {
            relation: "tie",
            id: asTieRelationId("tie-cs"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            fromNoteId: asNoteId("cs"),
            toNoteId: asNoteId("ghost"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("cs")],
      deletionMode: "selectedNotes",
      expectedInstrumentIds: [PIANO],
    });
    expect(result.status).toBe("applied");
    expect(result.changeSet.noteIds).toEqual([asNoteId("cs")]);
    expect(result.changeSet.instrumentIds).toEqual([PIANO]);
    expect(result.changeSet.staffIds).toEqual([a.staffId]);
    expect(result.changeSet.measureIds).toEqual([MEASURE_0]);
    expect(result.changeSet.relationIds).toContain("tie-cs");
    expect(result.changeSet.structuralChange).toBe(false);
  });

  it("21. Handler purity", () => {
    const src = stripComments(readFileSync(HANDLER_FILE, "utf8"));
    expect(src).not.toMatch(
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/
    );
    expect(src).not.toMatch(/from ["']react["']/);
    expect(src).not.toMatch(/from ["']@\/store\//);
    expect(src).not.toMatch(/from ["']@\/components\//);
    expect(src).not.toMatch(/SystemRenderCache/);
  });

  it("22. Full Score surface allows delete command", () => {
    expect(isFullScoreSurfaceMutationAllowed(DELETE_FULL_SCORE_NOTES_V1)).toBe(
      true
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toContain(
      DELETE_FULL_SCORE_NOTES_V1
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    const a = makeNote("fs");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "fs", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = dispatchDelete(
      state,
      { noteIds: [asNoteId("fs")], deletionMode: "selectedNotes" },
      "fullScore"
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
  });

  it("wholeChord membership stale rejects", () => {
    const c1 = makeNote("w1", { pitch: "C5", time: 0 });
    const c2 = makeNote("w2", { pitch: "E5", time: 0 });
    const state = snapshotFrom({
      notes: [c1.note, c2.note],
      routing: [
        { noteId: "w1", staffId: c1.staffId, voiceId: c1.voiceId },
        { noteId: "w2", staffId: c2.staffId, voiceId: c2.voiceId },
      ],
    });
    const result = dispatchDelete(state, {
      noteIds: [asNoteId("w1")],
      deletionMode: "wholeChord",
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_CHORD_MEMBERSHIP_STALE
      )
    ).toBe(true);
  });
});
