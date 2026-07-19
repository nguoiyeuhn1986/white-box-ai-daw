/**
 * Phase 4.3 gate — Instrument changes and player doubling.
 *
 * Run: npx vitest run src/lib/instrumentTopology/__tests__/phase43InstrumentChangesPlayerDoubling.test.ts
 */

import { beforeEach, describe, expect, it } from "vitest";
import {
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  executeEditTransactionWithHistory,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  ADD_INSTRUMENT_CHANGE_V1,
  REMOVE_INSTRUMENT_CHANGE_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  UPDATE_INSTRUMENT_CHANGE_V1,
  TOPOLOGY_DIAGNOSTIC_CODES,
  asCanonicalInstrumentId,
  createAddRemoveInstrumentRegistry,
  resolveEffectiveInstrumentAtPosition,
  resolveEffectiveTranspositionAtPosition,
  resolveEffectiveRangeAtPosition,
  resolveInstrumentChangeSequence,
  validateInstrumentChangeTimeline,
  resolveChangeDisplayLabel,
  toInstrumentChangeView,
  playerDoublingAssignmentFromDefinition,
  isDestinationStaffTopologyCompatible,
  planInstrumentChangeRemapsOnSplit,
  planInstrumentChangeRemapsOnDelete,
  applyInstrumentChangeAnchorRemaps,
  buildEffectiveNoteTranspositionResolver,
  listInstrumentChanges,
  resolvePartInstrumentChanges,
  resolveCanonicalPartDescriptors,
  type ScoreTopologySnapshot,
  type AddInstrumentChangePayloadV1,
  type UpdateInstrumentChangePayloadV1,
  type RemoveInstrumentChangePayloadV1,
  type SetInstrumentDoublingPayloadV1,
} from "@/lib/instrumentTopology";
import { writtenPitchStringFromConcert } from "@/lib/orchestralScore/transposition/pitchDisplay";
import { projectNotesForPitchDisplay } from "@/lib/orchestralScore/transposition/projectNotesForPitchDisplay";
import { PICCOLO_TRANSPOSITION } from "@/lib/orchestralScore/transposition/presets";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  family: InstrumentDefinition["family"],
  staffIds: string[]
): { instrument: InstrumentDefinition; staves: StaffDefinition[] } {
  const instrument: InstrumentDefinition = {
    id: asInstrumentId(id),
    templateKey,
    displayName: getCanonicalInstrument(templateKey)?.label ?? templateKey,
    shortName:
      getCanonicalInstrument(templateKey)?.shortName ?? templateKey.slice(0, 3),
    family,
    scoreOrder,
    staffTemplates: staffIds.map((_, i) => ({
      staffIndex: i,
      defaultClef: family === "percussion" ? "percussion" : "treble",
      role: "main",
    })),
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible: true,
    legacyTrackId: templateKey,
  };
  const staves = staffIds.map((sid, i) => ({
    id: asStaffId(sid),
    instrumentId: instrument.id,
    staffIndex: i,
    defaultClef: (family === "percussion"
      ? "percussion"
      : "treble") as StaffDefinition["defaultClef"],
    visible: true,
    showEmptyStaff: true,
  }));
  return { instrument, staves };
}

function baseTopology(): ScoreTopologySnapshot {
  const fl = seedInstrument("inst-fl", "flute", 10, "woodwinds", ["staff-fl"]);
  const cl = seedInstrument("inst-cl", "clarinet", 20, "woodwinds", [
    "staff-cl",
  ]);
  const bn = seedInstrument("inst-bn", "bassoon", 30, "woodwinds", [
    "staff-bn",
  ]);
  const instruments = [fl.instrument, cl.instrument, bn.instrument];
  const staves = [...fl.staves, ...cl.staves, ...bn.staves];
  return {
    instruments,
    staves,
    groups: [],
    staffTrackMappings: staves.map((s, i) => ({
      staffId: s.id,
      instrumentId: instruments[i]!.id,
      legacyInstrumentId: instruments[i]!.templateKey,
    })),
    divisiStructures: [],
    instrumentDoublings: [],
    instrumentChanges: [],
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    scoreTopology: baseTopology(),
    tracks: emptyTracks(),
    scoreEvents: { ...EMPTY_SCORE_EVENTS },
    noteRouting: emptyNoteRoutingState(),
    timeline: {
      measures: [
        { id: asMeasureId("m1"), order: 0, implicit: false },
        { id: asMeasureId("m2"), order: 1, implicit: false },
        { id: asMeasureId("m3"), order: 2, implicit: false },
        { id: asMeasureId("m4"), order: 3, implicit: false },
      ],
    },
    ...overrides,
  };
}

describe("Phase 4.3 — Instrument changes and player doubling", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    resetFullScoreTopologyRegistryForTests();
    setCurrentPartPilotEditRevision(0);
    adapter = createInMemoryEditHistoryAdapter();
  });

  function runCommand(input: {
    state: CommandBusHistoryState;
    type:
      | typeof SET_INSTRUMENT_DOUBLING_V1
      | typeof ADD_INSTRUMENT_CHANGE_V1
      | typeof UPDATE_INSTRUMENT_CHANGE_V1
      | typeof REMOVE_INSTRUMENT_CHANGE_V1;
    payload:
      | SetInstrumentDoublingPayloadV1
      | AddInstrumentChangePayloadV1
      | UpdateInstrumentChangePayloadV1
      | RemoveInstrumentChangePayloadV1;
  }) {
    const revision = asEditRevision(Number(input.state.editRevision));
    const idFactory = createSequentialEditingIdFactory({
      prefix: "p43",
      start: 1,
    });
    const topology = input.state.scoreTopology ?? baseTopology();
    const context = createEditCommandContext({
      surface: "headless",
      currentRevision: revision,
      readOnly: false,
      idFactory,
      scoreDocument: {
        instruments: topology.instruments,
        staves: topology.staves,
        groups: topology.groups,
        staffTrackMappings: topology.staffTrackMappings,
        divisiStructures: topology.divisiStructures,
        instrumentDoublings: topology.instrumentDoublings,
        instrumentChanges: topology.instrumentChanges,
      },
    });
    const command = createEditCommandEnvelope({
      id: idFactory.nextCommandId(),
      type: input.type,
      version: 1,
      source: "system",
      payload: input.payload,
      expectedRevision: revision,
    });
    return executeEditTransactionWithHistory({
      currentState: input.state,
      transaction: createEditTransaction({
        id: idFactory.nextTransactionId(),
        commands: [command],
      }),
      context,
      registry: createAddRemoveInstrumentRegistry(),
      historyAdapter: adapter,
    });
  }

  function setFluteDoubling(state: CommandBusHistoryState) {
    return runCommand({
      state,
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("flute"),
          asCanonicalInstrumentId("piccolo"),
        ],
        primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
      },
    });
  }

  it("1. Flute → Piccolo", () => {
    const doubled = setFluteDoubling(makeState());
    expect(doubled.status).toBe("applied");
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
        displayPolicy: { label: "to Picc.", showAtSystemStart: true },
      },
    });
    expect(changed.status).toBe("applied");
    const event = listInstrumentChanges(changed.state.scoreTopology!)[0]!;
    expect(event.toRegistryInstrumentId).toBe("piccolo");
    expect(toInstrumentChangeView(event).destinationInstrumentId).toBe(
      "piccolo"
    );
  });

  it("2. Clarinet → Bass Clarinet", () => {
    const doubled = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("clarinet"),
          asCanonicalInstrumentId("bass_clarinet"),
        ],
      },
    });
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("bass_clarinet"),
      },
    });
    expect(changed.status).toBe("applied");
    expect(
      listInstrumentChanges(changed.state.scoreTopology!)[0]!
        .toRegistryInstrumentId
    ).toBe("bass_clarinet");
  });

  it("3. Bassoon → Contrabassoon", () => {
    const doubled = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-bn"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("bassoon"),
          asCanonicalInstrumentId("contrabassoon"),
        ],
      },
    });
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-bn"),
        measureId: asMeasureId("m3"),
        position: { numerator: 1, denominator: 4 },
        toRegistryInstrumentId: asCanonicalInstrumentId("contrabassoon"),
      },
    });
    expect(changed.status).toBe("applied");
  });

  it("4. Add/update/remove change", () => {
    const doubled = setFluteDoubling(makeState());
    const added = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    const id = listInstrumentChanges(added.state.scoreTopology!)[0]!.id;
    const updated = runCommand({
      state: added.state,
      type: UPDATE_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentChangeId: id,
        displayPolicy: { label: "Picc.", cautionary: true },
      },
    });
    expect(
      resolveChangeDisplayLabel(
        listInstrumentChanges(updated.state.scoreTopology!)[0]!
      )
    ).toBe("Picc.");
    const removed = runCommand({
      state: updated.state,
      type: REMOVE_INSTRUMENT_CHANGE_V1,
      payload: { instrumentChangeId: id },
    });
    expect(listInstrumentChanges(removed.state.scoreTopology!)).toHaveLength(0);
  });

  it("5. Effective instrument before anchor", () => {
    const doubled = setFluteDoubling(makeState());
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    const fl = changed.state.scoreTopology!.instruments[0]!;
    const before = resolveEffectiveInstrumentAtPosition({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      measureId: asMeasureId("m1"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(before.registryInstrumentId).toBe("flute");
    expect(before.source).toBe("primary");
  });

  it("6. Effective instrument after anchor", () => {
    const doubled = setFluteDoubling(makeState());
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    const fl = changed.state.scoreTopology!.instruments[0]!;
    const after = resolveEffectiveInstrumentAtPosition({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(after.registryInstrumentId).toBe("piccolo");
    expect(after.source).toBe("change");
  });

  it("7. Written transposition changes at anchor", () => {
    const doubled = setFluteDoubling(makeState());
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    const fl = changed.state.scoreTopology!.instruments[0]!;
    const before = resolveEffectiveTranspositionAtPosition({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      measureId: asMeasureId("m1"),
      position: { numerator: 0, denominator: 1 },
    });
    const after = resolveEffectiveTranspositionAtPosition({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(before.transposition.chromaticSemitones).toBe(0);
    expect(after.transposition.chromaticSemitones).toBe(12);
    expect(
      writtenPitchStringFromConcert("C5", after.transposition)
    ).toBe("C4");

    // Written-pitch rendering uses effective transposition at each note onset.
    const beforeNote = createNote({
      id: "n-before",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "flute",
    });
    const afterNote = createNote({
      id: "n-after",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 4,
      instrument: "flute",
    });
    const resolverM1 = buildEffectiveNoteTranspositionResolver({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      measureId: asMeasureId("m1"),
      measureIndex: 0,
      measureBeats: 4,
    });
    const resolverM2 = buildEffectiveNoteTranspositionResolver({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      measureId: asMeasureId("m2"),
      measureIndex: 1,
      measureBeats: 4,
    });
    const projectedBefore = projectNotesForPitchDisplay(
      [beforeNote],
      before.transposition,
      "written",
      { transpositionForNote: resolverM1 }
    );
    const projectedAfter = projectNotesForPitchDisplay(
      [afterNote],
      after.transposition,
      "written",
      { transpositionForNote: resolverM2 }
    );
    expect(projectedBefore[0]!.pitch).toBe("C5");
    expect(projectedAfter[0]!.pitch).toBe("C4");
    expect(beforeNote.pitch).toBe("C5");
    expect(afterNote.pitch).toBe("C5");
  });

  it("8. Octave transposition changes", () => {
    expect(PICCOLO_TRANSPOSITION.displayOctaveShift).toBe(1);
    expect(PICCOLO_TRANSPOSITION.chromaticSemitones).toBe(12);
  });

  it("9. Same-anchor conflict rejection", () => {
    const doubled = setFluteDoubling(makeState());
    const first = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    const second = runCommand({
      state: first.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("flute"),
      },
    });
    expect(second.status).toBe("rejected");
    expect(
      second.diagnostics.some(
        (d) =>
          d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_CONFLICT
      )
    ).toBe(true);
  });

  it("10. Unsupported staff topology rejection", () => {
    expect(
      isDestinationStaffTopologyCompatible({
        instrument: baseTopology().instruments[0]!,
        destinationRegistryInstrumentId: "piano",
        staffCount: 1,
      })
    ).toBe(false);
    const fl = baseTopology().instruments[0]!;
    const validated = validateInstrumentChangeTimeline({
      instrument: fl,
      changes: [
        {
          id: "bad-topo" as never,
          projectInstrumentId: fl.id,
          measureId: asMeasureId("m2"),
          position: { numerator: 0, denominator: 1 },
          fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
          toRegistryInstrumentId: asCanonicalInstrumentId("piano"),
        },
      ],
      staffCount: 1,
    });
    expect(validated.ok).toBe(false);
    expect(
      validated.diagnostics.some(
        (d) =>
          d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("11. No note IDs changed", () => {
    const note = createNote({
      id: "n-keep",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "flute",
    });
    const state = makeState();
    state.tracks.woodwinds = [note];
    const doubled = setFluteDoubling(state);
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    expect(changed.state.tracks.woodwinds[0]!.id).toBe("n-keep");
    expect(changed.state.tracks.woodwinds[0]!.pitch).toBe("C5");
  });

  it("12. No track duplication", () => {
    const doubled = setFluteDoubling(makeState());
    const beforeFamilies = Object.keys(doubled.state.tracks).length;
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    expect(Object.keys(changed.state.tracks).length).toBe(beforeFamilies);
    expect(changed.state.scoreTopology!.instruments).toHaveLength(3);
  });

  it("13. Current Part shows one doubling timeline", () => {
    const doubled = setFluteDoubling(makeState());
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    const doubling = changed.state.scoreTopology!.instrumentDoublings![0]!;
    const assignment = playerDoublingAssignmentFromDefinition(doubling);
    expect(assignment.canonicalSource).toBe("projectInstrument");
    expect(assignment.playerId).toBe(asInstrumentId("inst-fl"));
    const parts = resolveCanonicalPartDescriptors({
      instruments: changed.state.scoreTopology!.instruments,
      staves: changed.state.scoreTopology!.staves,
      instrumentDoublings: changed.state.scoreTopology!.instrumentDoublings,
      instrumentChanges: changed.state.scoreTopology!.instrumentChanges,
    });
    const fluteParts = parts.filter(
      (p) => String(p.projectInstrumentId) === "inst-fl"
    );
    expect(fluteParts).toHaveLength(1);
  });

  it("14. Full Score labels resolve", () => {
    const doubled = setFluteDoubling(makeState());
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
        displayPolicy: { label: "to Picc." },
      },
    });
    const descriptors = resolveCanonicalPartDescriptors({
      instruments: changed.state.scoreTopology!.instruments,
      staves: changed.state.scoreTopology!.staves,
      instrumentDoublings: changed.state.scoreTopology!.instrumentDoublings,
      instrumentChanges: changed.state.scoreTopology!.instrumentChanges,
    });
    const flutePart = descriptors.find(
      (p) => String(p.projectInstrumentId) === "inst-fl"
    )!;
    const labels = resolvePartInstrumentChanges({
      descriptor: flutePart,
      document: {
        instruments: changed.state.scoreTopology!.instruments,
        staves: changed.state.scoreTopology!.staves,
        instrumentDoublings: changed.state.scoreTopology!.instrumentDoublings,
        instrumentChanges: changed.state.scoreTopology!.instrumentChanges,
      },
    });
    expect(labels.some((l) => /picc/i.test(l.displayLabel))).toBe(true);
  });

  it("15. Structural insertion remaps anchor safely (split)", () => {
    const doubled = setFluteDoubling(makeState());
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 1, denominator: 2 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    const events = listInstrumentChanges(changed.state.scoreTopology!);
    const remaps = planInstrumentChangeRemapsOnSplit({
      changes: events,
      measureId: asMeasureId("m2"),
      rightMeasureId: asMeasureId("m2-right"),
      splitPosition: { numerator: 1, denominator: 4 },
    });
    const next = applyInstrumentChangeAnchorRemaps(events, remaps);
    expect(String(next[0]!.measureId)).toBe("m2-right");
    expect(next[0]!.id).toBe(events[0]!.id);
  });

  it("16. Structural deletion policy", () => {
    const events = [
      {
        id: "chg-1" as never,
        projectInstrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    ];
    const rejected = planInstrumentChangeRemapsOnDelete({
      changes: events,
      removedMeasureId: asMeasureId("m2"),
      policy: "reject",
    });
    expect(rejected.ok).toBe(false);
    const remapped = planInstrumentChangeRemapsOnDelete({
      changes: events,
      removedMeasureId: asMeasureId("m2"),
      replacementMeasureId: asMeasureId("m1"),
      policy: "remapSafely",
    });
    expect(remapped.ok).toBe(true);
    expect(remapped.remaps[0]!.destinationMeasureId).toBe(asMeasureId("m1"));
  });

  it("17. One history entry", () => {
    const doubled = setFluteDoubling(makeState());
    const before = adapter.getEntries().length;
    runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    expect(adapter.getEntries().length - before).toBe(1);
  });

  it("18. One revision", () => {
    const doubled = setFluteDoubling(makeState());
    const before = Number(doubled.state.editRevision);
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    expect(Number(changed.state.editRevision)).toBe(before + 1);
  });

  it("19. Undo/Redo exact change ID", () => {
    const doubled = setFluteDoubling(makeState());
    const added = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    const changeId = String(
      listInstrumentChanges(added.state.scoreTopology!)[0]!.id
    );
    const undone = adapter.undo(added.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(listInstrumentChanges(undone.state.scoreTopology!)).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      String(listInstrumentChanges(redone.state.scoreTopology!)[0]!.id)
    ).toBe(changeId);
  });

  it("20. Save/load round-trip", () => {
    const doubled = setFluteDoubling(makeState());
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
        displayPolicy: { label: "to Picc.", cautionary: true },
      },
    });
    const json = JSON.stringify(changed.state.scoreTopology);
    const loaded = JSON.parse(json) as ScoreTopologySnapshot;
    expect(listInstrumentChanges(loaded)[0]!.displayPolicy?.cautionary).toBe(
      true
    );
    expect(listInstrumentChanges(loaded)[0]!.toRegistryInstrumentId).toBe(
      "piccolo"
    );
  });

  it("21. Migration idempotence", () => {
    const event = {
      id: "chg-legacy" as never,
      projectInstrumentId: asInstrumentId("inst-fl"),
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
      fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
      toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      displayText: "to Picc.",
    };
    const view1 = toInstrumentChangeView(event);
    const view2 = toInstrumentChangeView({
      ...event,
      displayPolicy: { label: event.displayText },
    });
    expect(view1.displayPolicy.label).toBe(view2.displayPolicy.label);
    expect(view1.playerId).toBe(view1.sourceInstrumentId);
  });

  it("22. No playback/MIDI behavior", () => {
    const note = createNote({
      id: "n-midi",
      pitch: "C5",
      duration: 1,
      velocity: 90,
      time: 0,
      instrument: "flute",
    });
    const state = makeState();
    state.tracks.woodwinds = [note];
    const doubled = setFluteDoubling(state);
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    expect(changed.state.tracks.woodwinds[0]!.pitch).toBe("C5");
    expect(changed.state.tracks.woodwinds[0]!.velocity).toBe(90);
  });

  it("23. No text-based inference", () => {
    const doubled = setFluteDoubling(makeState());
    // Display text alone cannot create a change — destination registry id required.
    const fl = doubled.state.scoreTopology!.instruments[0]!;
    const sequence = resolveInstrumentChangeSequence({
      projectInstrumentId: "inst-fl",
      changes: [],
    });
    expect(sequence).toHaveLength(0);
    const stillFlute = resolveEffectiveInstrumentAtPosition({
      instrument: fl,
      doubling: doubled.state.scoreTopology!.instrumentDoublings![0],
      changes: [
        {
          id: "fake" as never,
          projectInstrumentId: asInstrumentId("inst-fl"),
          measureId: asMeasureId("m2"),
          position: { numerator: 0, denominator: 1 },
          fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
          toRegistryInstrumentId: asCanonicalInstrumentId("flute"),
          displayText: "to Picc.",
        },
      ],
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    // Text does not override registry destination.
    expect(stillFlute.registryInstrumentId).toBe("flute");
  });

  it("validateInstrumentChangeTimeline + range", () => {
    const doubled = setFluteDoubling(makeState());
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    });
    const fl = changed.state.scoreTopology!.instruments[0]!;
    const validated = validateInstrumentChangeTimeline({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      staffCount: 1,
    });
    expect(validated.ok).toBe(true);
    const range = resolveEffectiveRangeAtPosition({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(range.lowMidi).toBeTypeOf("number");
    expect(range.highMidi).toBeTypeOf("number");
  });
});
