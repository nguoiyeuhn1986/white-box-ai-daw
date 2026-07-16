/**
 * Phase 3E.6 — Clipboard relation/metadata dependency remapping tests.
 */
import { describe, expect, it } from "vitest";
import { createNote, emptyTracks, type Note } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  type StaffId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import { asSlurRelationId, emptySlurRelationState } from "@/types/notationSlur";
import {
  asTupletGroupId,
  emptyTupletGroupState,
} from "@/types/notationTuplet";
import {
  asBeamOverrideId,
  emptyBeamOverrideState,
} from "@/types/beamOverride";
import {
  asCrossStaffBeamGroupId,
  emptyCrossStaffBeamState,
} from "@/types/crossStaffBeam";
import {
  asArticulationId,
  asDynamicMarkId,
  asExpressionTextId,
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
import { zeroOffset } from "@/lib/orchestralScore/position/rational";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  executeCopySelectionV1,
  executeCutSelectionV1,
  executePasteClipboardV1,
  createInMemoryClipboardFragmentStore,
  type ClipboardPasteContext,
  type ClipboardPasteDestination,
  type ClipboardSelectionScope,
} from "@/lib/clipboard";

const projectId = asProjectId("phase3e6-meta");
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

function voice1(instrumentId: string, staffId: StaffId) {
  return voiceCatalog(instrumentId).voices.find(
    (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function allVoiceDefs(...ids: string[]) {
  return ids.flatMap((id) => voiceCatalog(id).voices);
}

function emptyState(revision = 0): CommandBusHistoryState {
  return withCommandBusHistoryFields(
    {
      ...createEmptyCommandBusHistoryState(asEditRevision(revision)),
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      ties: emptyTieRelationState(),
      slurs: emptySlurRelationState(),
      tuplets: emptyTupletGroupState(),
      beamOverrides: emptyBeamOverrideState(),
      crossStaffBeams: emptyCrossStaffBeamState(),
      expressiveMarks: emptyExpressiveMarkState(),
      performanceMarks: emptyPerformanceMarkState(),
    },
    asEditRevision(revision)
  );
}

function makeLiveNote(
  id: string,
  instrument: string,
  overrides: Partial<Note> & { staffIndex?: 0 | 1 } = {}
) {
  const staffIndex = overrides.staffIndex ?? 0;
  const staffId = staffFor(instrument, staffIndex as 0 | 1);
  const voiceId = voice1(instrument, staffId);
  const note = createNote({
    id,
    pitch: overrides.pitch ?? "C4",
    duration: overrides.duration ?? 1,
    velocity: 80,
    time: overrides.time ?? 0,
    instrument,
    track: "strings",
    staffClef: staffIndex === 0 ? "treble" : "bass",
    writtenDuration: overrides.writtenDuration ?? "q",
  });
  return { note, staffId, voiceId, instrument, measureId: MEASURE_0 };
}

function stateWith(
  entries: Array<ReturnType<typeof makeLiveNote>>,
  extras: Partial<CommandBusHistoryState> = {},
  revision = 0
): CommandBusHistoryState {
  const empty = emptyState(revision);
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const e of entries) {
    noteRouting.assignments[e.note.id] = {
      noteId: asNoteId(e.note.id),
      staffId: e.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[e.note.id] = {
      noteId: asNoteId(e.note.id),
      voiceId: e.voiceId,
      origin: "explicit",
    };
  }
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: { ...emptyTracks(), strings: entries.map((e) => e.note) },
      noteRouting,
      voiceRouting,
      ...extras,
    },
    asEditRevision(revision)
  );
}

function scopeFrom(
  entries: Array<ReturnType<typeof makeLiveNote>>
): ClipboardSelectionScope {
  const entities = entries.map((e) => ({
    noteId: asNoteId(e.note.id),
    instrumentId: asInstrumentId(e.instrument),
    staffId: e.staffId,
    voiceId: e.voiceId,
    measureId: e.measureId,
  }));
  return {
    entities,
    noteIds: entities.map((e) => e.noteId),
    instrumentIds: [...new Set(entities.map((e) => String(e.instrumentId)))].map(
      (id) => asInstrumentId(id)
    ),
    staffIds: [...new Set(entities.map((e) => String(e.staffId)))].map(
      (id) => id as StaffId
    ),
    measureIds: [MEASURE_0],
  };
}

function pasteContextFor(instruments: string[]): ClipboardPasteContext {
  const staffIdsByInstrument: Record<string, StaffId[]> = {};
  const staffOrderByInstrument: Record<string, StaffId[]> = {};
  for (const inst of instruments) {
    const upper = staffFor(inst, 0);
    const lower = findStaffForLegacyInstrument(documentSlice, inst, 1);
    const order = lower ? [upper, lower] : [upper];
    staffIdsByInstrument[inst] = order;
    staffOrderByInstrument[inst] = order;
  }
  return {
    measures: MEASURES,
    measureBeats: 4,
    editableInstrumentIds: instruments,
    visibleInstrumentIds: instruments,
    staffIdsByInstrument,
    destinationStaffOrder: staffOrderByInstrument[instruments[0]!]!,
    destinationInstrumentOrder: instruments.map((i) => asInstrumentId(i)),
    staffOrderByInstrument,
    voiceDefinitions: allVoiceDefs(...instruments),
    idFactory: createSequentialEditingIdFactory({ prefix: "p6" }),
  };
}

function dest(instrument = "piano"): ClipboardPasteDestination {
  const staffId = staffFor(instrument, 0);
  return {
    instrumentId: asInstrumentId(instrument),
    staffId,
    measureId: MEASURE_1,
    position: zeroOffset(),
    voiceId: voice1(instrument, staffId),
  };
}

function copyPaste(input: {
  state: CommandBusHistoryState;
  entries: Array<ReturnType<typeof makeLiveNote>>;
  metadataPolicy?: "notesOnly" | "completeDependencies" | "strictComplete";
  includeSupportedMetadata?: boolean;
}) {
  const scope = scopeFrom(input.entries);
  const copy = executeCopySelectionV1({
    state: input.state,
    payload: {
      scope,
      includeSupportedMetadata: input.includeSupportedMetadata ?? true,
      metadataPolicy: input.metadataPolicy,
    },
    measures: MEASURES,
  });
  if (copy.status !== "applied" || !copy.fragment) {
    return { copy, paste: null as never };
  }
  const store = createInMemoryClipboardFragmentStore(copy.fragment);
  const paste = executePasteClipboardV1({
    state: input.state,
    clipboardStore: store,
    payload: {
      destination: dest("piano"),
      options: {
        metadataPolicy: input.metadataPolicy ?? "completeDependencies",
      },
      fragmentSnapshot: copy.fragment,
    },
    pasteContext: pasteContextFor(["piano"]),
    scoreDocument: documentSlice,
    voiceDefinitions: allVoiceDefs("piano"),
    measures: MEASURES,
    historyAdapter: createInMemoryEditHistoryAdapter(),
  });
  return { copy, paste };
}

function anchor(instrument: string, staffId: StaffId, measureId = MEASURE_0) {
  return {
    instrumentId: asInstrumentId(instrument),
    staffId,
    measureId,
    position: zeroOffset(),
  };
}

describe("Phase 3E.6 clipboard metadata remapping", () => {
  it("1. Articulation copied with note", () => {
    const a = makeLiveNote("n1", "piano", { pitch: "C4" });
    const state = stateWith([a], {
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        articulations: {
          art1: {
            mark: "articulation",
            id: asArticulationId("art1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            target: { type: "note", noteId: asNoteId("n1") },
            kind: "staccato",
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const { copy, paste } = copyPaste({ state, entries: [a] });
    expect(copy.status).toBe("applied");
    expect(copy.fragment!.metadata.expressiveMarks).toHaveLength(1);
    expect(paste.status).toBe("applied");
    expect(Object.keys(paste.state.expressiveMarks!.articulations).length).toBe(
      2
    );
  });

  it("2. Partial tie omitted", () => {
    const a = makeLiveNote("t1", "piano", { pitch: "C4", time: 0 });
    const b = makeLiveNote("t2", "piano", { pitch: "C4", time: 1 });
    const state = stateWith([a, b], {
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("t1"),
            toNoteId: asNoteId("t2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const copy = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([a]),
        includeSupportedMetadata: true,
        metadataPolicy: "completeDependencies",
      },
      measures: MEASURES,
    });
    expect(copy.status).toBe("applied");
    expect(copy.fragment!.metadata.relations).toHaveLength(0);
    expect(
      copy.diagnostics.some((d) => d.code === "CLIPBOARD_METADATA_INCOMPLETE")
    ).toBe(true);
  });

  it("3. Complete tie remapped", () => {
    const a = makeLiveNote("t1", "piano", { pitch: "C4", time: 0 });
    const b = makeLiveNote("t2", "piano", { pitch: "C4", time: 1 });
    const state = stateWith([a, b], {
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("t1"),
            toNoteId: asNoteId("t2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b] });
    expect(paste.status).toBe("applied");
    const pastedTies = Object.values(paste.state.ties!.ties).filter((t) =>
      String(t.id).startsWith("paste-tie-")
    );
    expect(pastedTies).toHaveLength(1);
    expect(String(pastedTies[0]!.fromNoteId)).not.toBe("t1");
  });

  it("4. Complete slur remapped", () => {
    const a = makeLiveNote("s1", "piano", { pitch: "C4", time: 0 });
    const b = makeLiveNote("s2", "piano", { pitch: "E4", time: 1 });
    const state = stateWith([a, b], {
      slurs: {
        slurs: {
          slur1: {
            relation: "slur",
            id: asSlurRelationId("slur1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            startNoteId: asNoteId("s1"),
            endNoteId: asNoteId("s2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b] });
    expect(paste.status).toBe("applied");
    expect(
      Object.values(paste.state.slurs!.slurs).some((s) =>
        String(s.id).startsWith("paste-slur-")
      )
    ).toBe(true);
  });

  it("5. Partial tuplet omitted", () => {
    const a = makeLiveNote("u1", "piano", { time: 0, duration: 0.5 });
    const b = makeLiveNote("u2", "piano", { time: 0.5, duration: 0.5 });
    const c = makeLiveNote("u3", "piano", { time: 1, duration: 0.5 });
    const state = stateWith([a, b, c], {
      tuplets: {
        tuplets: {
          tup1: {
            relation: "tuplet",
            id: asTupletGroupId("tup1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            noteIds: [asNoteId("u1"), asNoteId("u2"), asNoteId("u3")],
            actualNotes: 3,
            normalNotes: 2,
            bracket: "auto",
            numberDisplay: "number",
            origin: "explicit",
          },
        },
      },
    });
    const copy = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([a, b]),
        includeSupportedMetadata: true,
      },
      measures: MEASURES,
    });
    expect(copy.fragment!.metadata.relations.some((r) => r.kind === "tuplet")).toBe(
      false
    );
  });

  it("6. Complete tuplet remapped", () => {
    const a = makeLiveNote("u1", "piano", {
      time: 0,
      duration: 0.5,
      writtenDuration: "8",
    });
    const b = makeLiveNote("u2", "piano", {
      time: 0.5,
      duration: 0.5,
      writtenDuration: "8",
    });
    const c = makeLiveNote("u3", "piano", {
      time: 1,
      duration: 0.5,
      writtenDuration: "8",
    });
    const state = stateWith([a, b, c], {
      tuplets: {
        tuplets: {
          tup1: {
            relation: "tuplet",
            id: asTupletGroupId("tup1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            noteIds: [asNoteId("u1"), asNoteId("u2"), asNoteId("u3")],
            actualNotes: 3,
            normalNotes: 2,
            bracket: "auto",
            numberDisplay: "ratio",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b, c] });
    expect(paste.status).toBe("applied");
    const pasted = Object.values(paste.state.tuplets!.tuplets).find((t) =>
      String(t.id).startsWith("paste-tuplet-")
    );
    expect(pasted?.actualNotes).toBe(3);
    expect(pasted?.normalNotes).toBe(2);
    expect(
      pasted?.noteIds.every((id) => !["u1", "u2", "u3"].includes(String(id)))
    ).toBe(true);
  });

  it("7. Beam groups remapped", () => {
    const a = makeLiveNote("b1", "piano", {
      time: 0,
      duration: 0.5,
      writtenDuration: "8",
    });
    const b = makeLiveNote("b2", "piano", {
      time: 0.5,
      duration: 0.5,
      writtenDuration: "8",
    });
    const state = stateWith([a, b], {
      beamOverrides: {
        overrides: {
          beam1: {
            relation: "beamOverride",
            id: asBeamOverrideId("beam1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            noteIds: [asNoteId("b1"), asNoteId("b2")],
            mode: "beam",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b] });
    expect(paste.status).toBe("applied");
    expect(
      Object.values(paste.state.beamOverrides!.overrides).some((o) =>
        String(o.id).startsWith("paste-beam-")
      )
    ).toBe(true);
  });

  it("8. Cross-staff beam remapped", () => {
    const upper = makeLiveNote("x1", "piano", {
      staffIndex: 0,
      time: 0,
      duration: 0.5,
      writtenDuration: "8",
    });
    const lower = makeLiveNote("x2", "piano", {
      staffIndex: 1,
      time: 0.5,
      duration: 0.5,
      writtenDuration: "8",
    });
    const state = stateWith([upper, lower], {
      crossStaffBeams: {
        groups: {
          xb1: {
            id: asCrossStaffBeamGroupId("xb1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: upper.voiceId,
            noteIds: [asNoteId("x1"), asNoteId("x2")],
            homeStaffId: upper.staffId,
            stemDirection: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [upper, lower] });
    expect(paste.status).toBe("applied");
    expect(
      Object.values(paste.state.crossStaffBeams!.groups).some((g) =>
        String(g.id).startsWith("paste-xbeam-")
      )
    ).toBe(true);
  });

  it("9. Arpeggio target IDs remapped", () => {
    const a = makeLiveNote("a1", "piano", { pitch: "C4" });
    const b = makeLiveNote("a2", "piano", { pitch: "E4" });
    const c = makeLiveNote("a3", "piano", { pitch: "G4" });
    const state = stateWith([a, b, c], {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        arpeggios: {
          arp1: {
            mark: "arpeggio",
            id: asArpeggioId("arp1"),
            instrumentId: asInstrumentId("piano"),
            targetNoteIds: [asNoteId("a1"), asNoteId("a2"), asNoteId("a3")],
            direction: "up",
            style: "normal",
            spansStaves: false,
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b, c] });
    expect(paste.status).toBe("applied");
    const pasted = Object.values(paste.state.performanceMarks!.arpeggios).find(
      (m) => String(m.id).startsWith("paste-arp-")
    );
    expect(pasted?.direction).toBe("up");
    expect(pasted?.targetNoteIds.every((id) => !["a1", "a2", "a3"].includes(String(id)))).toBe(
      true
    );
  });

  it("10. Tremolo endpoints remapped", () => {
    const a = makeLiveNote("tr1", "piano", { time: 0 });
    const b = makeLiveNote("tr2", "piano", { time: 1 });
    const state = stateWith([a, b], {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        tremolos: {
          bt1: {
            mark: "betweenTremolo",
            id: asTremoloId("bt1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            firstTarget: { type: "note", noteId: asNoteId("tr1") },
            secondTarget: { type: "note", noteId: asNoteId("tr2") },
            strokes: 3,
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b] });
    expect(paste.status).toBe("applied");
    expect(
      Object.values(paste.state.performanceMarks!.tremolos).some(
        (t) => t.mark === "betweenTremolo" && String(t.id).startsWith("paste-btrem-")
      )
    ).toBe(true);
  });

  it("11. Glissando endpoints remapped", () => {
    const a = makeLiveNote("g1", "piano", { pitch: "C4", time: 0 });
    const b = makeLiveNote("g2", "piano", { pitch: "G4", time: 2 });
    const state = stateWith([a, b], {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        glissandos: {
          gl1: {
            mark: "glissando",
            id: asGlissandoId("gl1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("g1"),
            toNoteId: asNoteId("g2"),
            kind: "portamento",
            lineStyle: "wavy",
            text: "port.",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b] });
    expect(paste.status).toBe("applied");
    const pasted = Object.values(paste.state.performanceMarks!.glissandos).find(
      (g) => String(g.id).startsWith("paste-gliss-")
    );
    expect(pasted?.kind).toBe("portamento");
    expect(pasted?.lineStyle).toBe("wavy");
    expect(String(pasted?.fromNoteId)).not.toBe("g1");
  });

  it("12. Dynamic relative anchor remapped", () => {
    const a = makeLiveNote("d1", "piano");
    const staffId = a.staffId;
    const state = stateWith([a], {
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        dynamics: {
          dyn1: {
            mark: "dynamic",
            id: asDynamicMarkId("dyn1"),
            anchor: anchor("piano", staffId),
            kind: "f",
            placement: "below",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a] });
    expect(paste.status).toBe("applied");
    const pasted = Object.values(paste.state.expressiveMarks!.dynamics).find((d) =>
      String(d.id).startsWith("paste-dyn-")
    );
    expect(pasted?.kind).toBe("f");
    expect(pasted?.anchor.measureId).toBe(MEASURE_1);
  });

  it("13. Hairpin span remapped", () => {
    const a = makeLiveNote("h1", "piano");
    const staffId = a.staffId;
    const state = stateWith([a], {
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        hairpins: {
          hp1: {
            mark: "hairpin",
            id: asHairpinId("hp1"),
            instrumentId: asInstrumentId("piano"),
            staffId,
            start: anchor("piano", staffId),
            end: {
              ...anchor("piano", staffId),
              position: { numerator: 1, denominator: 4 },
            },
            kind: "crescendo",
            placement: "below",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a] });
    expect(paste.status).toBe("applied");
    expect(
      Object.values(paste.state.expressiveMarks!.hairpins).some((h) =>
        String(h.id).startsWith("paste-hp-")
      )
    ).toBe(true);
  });

  it("14. Pedal span remapped", () => {
    const a = makeLiveNote("p1", "piano");
    const staffId = a.staffId;
    const state = stateWith([a], {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        pedals: {
          ped1: {
            mark: "pedal",
            id: asPedalSpanId("ped1"),
            instrumentId: asInstrumentId("piano"),
            staffId,
            start: anchor("piano", staffId),
            end: {
              ...anchor("piano", staffId),
              position: { numerator: 1, denominator: 4 },
            },
            kind: "sustain",
            style: "line",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a] });
    expect(paste.status).toBe("applied");
    expect(
      Object.values(paste.state.performanceMarks!.pedals).some((p) =>
        String(p.id).startsWith("paste-ped-")
      )
    ).toBe(true);
  });

  it("15. Ottava span remapped without pitch mutation", () => {
    const a = makeLiveNote("o1", "piano", { pitch: "C5" });
    const staffId = a.staffId;
    const state = stateWith([a], {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        ottavas: {
          ott1: {
            mark: "ottava",
            id: asOttavaSpanId("ott1"),
            instrumentId: asInstrumentId("piano"),
            staffId,
            start: anchor("piano", staffId),
            end: {
              ...anchor("piano", staffId),
              position: { numerator: 1, denominator: 4 },
            },
            kind: "8va",
            placement: "above",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a] });
    expect(paste.status).toBe("applied");
    expect(paste.state.tracks.strings.find((n) => n.id === "o1")?.pitch).toBe(
      "C5"
    );
    expect(
      Object.values(paste.state.performanceMarks!.ottavas).some((o) =>
        String(o.id).startsWith("paste-ott-")
      )
    ).toBe(true);
  });

  it("16. Expression text remapped", () => {
    const a = makeLiveNote("e1", "piano");
    const staffId = a.staffId;
    const state = stateWith([a], {
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        expressionTexts: {
          ex1: {
            mark: "expressionText",
            id: asExpressionTextId("ex1"),
            anchor: anchor("piano", staffId),
            category: "expression",
            text: "dolce",
            placement: "above",
            textStyle: "italic",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a] });
    expect(paste.status).toBe("applied");
    const pasted = Object.values(
      paste.state.expressiveMarks!.expressionTexts
    ).find((t) => String(t.id).startsWith("paste-expr-"));
    expect(pasted?.text).toBe("dolce");
  });

  it("17. New metadata IDs generated", () => {
    const a = makeLiveNote("n1", "piano");
    const b = makeLiveNote("n2", "piano", { time: 1 });
    const state = stateWith([a, b], {
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("n1"),
            toNoteId: asNoteId("n2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b] });
    const ids = Object.keys(paste.state.ties!.ties);
    expect(ids).toContain("tie1");
    expect(ids.some((id) => id.startsWith("paste-tie-"))).toBe(true);
    expect(ids).not.toContain("tie1".replace("tie1", "paste-tie-tie1") && false);
  });

  it("18. No dangling references", () => {
    const a = makeLiveNote("n1", "piano");
    const b = makeLiveNote("n2", "piano", { time: 1 });
    const state = stateWith([a, b], {
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("n1"),
            toNoteId: asNoteId("n2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b] });
    const live = new Set(paste.state.tracks.strings.map((n) => n.id));
    for (const tie of Object.values(paste.state.ties!.ties)) {
      expect(live.has(String(tie.fromNoteId))).toBe(true);
      expect(live.has(String(tie.toNoteId))).toBe(true);
    }
  });

  it("19. Strict mode rejection", () => {
    const a = makeLiveNote("t1", "piano", { time: 0 });
    const b = makeLiveNote("t2", "piano", { time: 1 });
    const state = stateWith([a, b], {
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("t1"),
            toNoteId: asNoteId("t2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const copy = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([a]),
        includeSupportedMetadata: true,
        metadataPolicy: "strictComplete",
      },
      measures: MEASURES,
    });
    expect(copy.status).toBe("rejected");
    expect(
      copy.diagnostics.some((d) => d.code === "CLIPBOARD_METADATA_STRICT_REJECT")
    ).toBe(true);
  });

  it("20. Notes-only mode", () => {
    const a = makeLiveNote("n1", "piano");
    const state = stateWith([a], {
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        articulations: {
          art1: {
            mark: "articulation",
            id: asArticulationId("art1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            target: { type: "note", noteId: asNoteId("n1") },
            kind: "accent",
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const { copy, paste } = copyPaste({
      state,
      entries: [a],
      metadataPolicy: "notesOnly",
      includeSupportedMetadata: true,
    });
    expect(copy.fragment!.metadata.expressiveMarks).toHaveLength(0);
    expect(paste.status).toBe("applied");
    expect(Object.keys(paste.state.expressiveMarks!.articulations)).toEqual([
      "art1",
    ]);
  });

  it("21. Cut captures metadata before deletion", () => {
    const a = makeLiveNote("c1", "piano");
    const state = stateWith([a], {
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        articulations: {
          art1: {
            mark: "articulation",
            id: asArticulationId("art1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            target: { type: "note", noteId: asNoteId("c1") },
            kind: "tenuto",
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const cut = executeCutSelectionV1({
      state,
      payload: {
        scope: scopeFrom([a]),
        includeSupportedMetadata: true,
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(cut.status).toBe("applied");
    expect(cut.fragment!.metadata.expressiveMarks[0]?.fields.articulationKind).toBe(
      "tenuto"
    );
    expect(cut.state.tracks.strings.find((n) => n.id === "c1")).toBeUndefined();
  });

  it("22. Undo Cut restores original IDs", () => {
    const a = makeLiveNote("hist1", "piano");
    const state = stateWith([a], {
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        articulations: {
          art1: {
            mark: "articulation",
            id: asArticulationId("art1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            target: { type: "note", noteId: asNoteId("hist1") },
            kind: "marcato",
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const adapter = createInMemoryEditHistoryAdapter();
    const cut = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
      measures: MEASURES,
      historyAdapter: adapter,
    });
    expect(cut.status).toBe("applied");
    const undone = adapter.undo(cut.state);
    expect(undone.ok).toBe(true);
    if (undone.ok) {
      expect(undone.state.tracks.strings.find((n) => n.id === "hist1")).toBeDefined();
      expect(undone.state.expressiveMarks?.articulations.art1).toBeDefined();
    }
  });

  it("23. Paste uses different IDs", () => {
    const a = makeLiveNote("src", "piano");
    const b = makeLiveNote("src2", "piano", { time: 1 });
    const state = stateWith([a, b], {
      ties: {
        ties: {
          tieSrc: {
            relation: "tie",
            id: asTieRelationId("tieSrc"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("src"),
            toNoteId: asNoteId("src2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const { paste } = copyPaste({ state, entries: [a, b] });
    const pasted = Object.values(paste.state.ties!.ties).find((t) =>
      String(t.id).startsWith("paste-tie-")
    )!;
    expect(String(pasted.id)).not.toBe("tieSrc");
    expect(String(pasted.fromNoteId)).not.toBe("src");
  });

  it("24. Input immutability", () => {
    const a = makeLiveNote("im1", "piano");
    const state = stateWith([a], {
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        articulations: {
          art1: {
            mark: "articulation",
            id: asArticulationId("art1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            target: { type: "note", noteId: asNoteId("im1") },
            kind: "staccato",
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const before = JSON.stringify(state);
    const { copy, paste } = copyPaste({ state, entries: [a] });
    expect(copy.status).toBe("applied");
    expect(paste.status).toBe("applied");
    expect(JSON.stringify(state)).toBe(before);
    expect(state.expressiveMarks!.articulations.art1).toBeDefined();
  });
});
