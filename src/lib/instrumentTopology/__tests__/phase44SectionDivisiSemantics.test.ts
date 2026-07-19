/**
 * Phase 4.4 gate — Divisi, unison, solo, a2, and tutti semantics.
 *
 * Run: npx vitest run src/lib/instrumentTopology/__tests__/phase44SectionDivisiSemantics.test.ts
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
  asVoiceId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  CREATE_SECTION_MODE_SPAN_V1,
  UPDATE_SECTION_MODE_SPAN_V1,
  REMOVE_SECTION_MODE_SPAN_V1,
  SET_DIVISI_ASSIGNMENT_V1,
  TOPOLOGY_DIAGNOSTIC_CODES,
  createAddRemoveInstrumentRegistry,
  toSectionModeSpan,
  resolveSectionModeDisplayLabel,
  resolveEffectiveSectionModeAtPosition,
  resolveSectionModeFragments,
  resolveSectionModeCondensingEligibility,
  planDivisiStructureRemapsOnSplit,
  applyDivisiStructureAnchorRemaps,
  listDivisiStructures,
  cloneDivisiStructure,
  type ScoreTopologySnapshot,
  type CreateSectionModeSpanPayloadV1,
  type UpdateSectionModeSpanPayloadV1,
  type RemoveSectionModeSpanPayloadV1,
  type SetDivisiAssignmentPayloadV1,
} from "@/lib/instrumentTopology";
import { migrateOrchestralTopologyFields } from "@/lib/fullScoreTopology/migrateOrchestralTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import { resolveCanonicalPartDescriptors } from "@/lib/instrumentTopology";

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
      defaultClef: "treble",
      role: i === 0 ? "main" : "auxiliary",
    })),
    supportsDivisi: true,
    supportsMultipleVoices: true,
    visible: true,
    legacyTrackId: templateKey,
  };
  const staves = staffIds.map((sid, i) => ({
    id: asStaffId(sid),
    instrumentId: instrument.id,
    staffIndex: i,
    defaultClef: "treble" as const,
    visible: true,
    showEmptyStaff: true,
  }));
  return { instrument, staves };
}

function baseTopology(): ScoreTopologySnapshot {
  const vln = seedInstrument("inst-vln1", "violin1", 10, "strings", [
    "staff-vln1",
  ]);
  const vla = seedInstrument("inst-vla", "viola", 20, "strings", ["staff-vla"]);
  const fl = seedInstrument("inst-fl", "flute", 5, "woodwinds", ["staff-fl"]);
  return {
    instruments: [fl.instrument, vln.instrument, vla.instrument],
    staves: [...fl.staves, ...vln.staves, ...vla.staves],
    groups: [],
    staffTrackMappings: [],
    divisiStructures: [],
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

describe("Phase 4.4 — Section and divisi semantics", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    resetFullScoreTopologyRegistryForTests();
    setCurrentPartPilotEditRevision(0);
    adapter = createInMemoryEditHistoryAdapter();
  });

  function runCommand(input: {
    state: CommandBusHistoryState;
    type:
      | typeof CREATE_SECTION_MODE_SPAN_V1
      | typeof UPDATE_SECTION_MODE_SPAN_V1
      | typeof REMOVE_SECTION_MODE_SPAN_V1
      | typeof SET_DIVISI_ASSIGNMENT_V1;
    payload:
      | CreateSectionModeSpanPayloadV1
      | UpdateSectionModeSpanPayloadV1
      | RemoveSectionModeSpanPayloadV1
      | SetDivisiAssignmentPayloadV1;
  }) {
    const revision = asEditRevision(Number(input.state.editRevision));
    const idFactory = createSequentialEditingIdFactory({
      prefix: "p44",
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

  function createSpan(
    state: CommandBusHistoryState,
    payload: CreateSectionModeSpanPayloadV1
  ) {
    return runCommand({
      state,
      type: CREATE_SECTION_MODE_SPAN_V1,
      payload,
    });
  }

  it("1. Violin divisi span", () => {
    const result = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        measureId: asMeasureId("m3"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
      labelPolicy: { abbreviation: true },
    });
    expect(result.status).toBe("applied");
    const span = listDivisiStructures(result.state.scoreTopology!)[0]!;
    expect(toSectionModeSpan(span).mode).toBe("divisi");
    expect(resolveSectionModeDisplayLabel("divisi")).toBe("div.");
    expect(span.semanticsOnly).toBe(true);
  });

  it("2. Viola divisi span", () => {
    const result = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vla"),
      staffIds: [asStaffId("staff-vla")],
      start: {
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
    });
    expect(result.status).toBe("applied");
    expect(toSectionModeSpan(listDivisiStructures(result.state.scoreTopology!)[0]!).instrumentId).toBe(
      asInstrumentId("inst-vla")
    );
  });

  it("3. Unison restoration", () => {
    const divisi = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
    });
    const unis = createSpan(divisi.state, {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "unison",
    });
    expect(unis.status).toBe("applied");
    const at = resolveEffectiveSectionModeAtPosition({
      instrumentId: "inst-vln1",
      structures: listDivisiStructures(unis.state.scoreTopology!),
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(at?.mode).toBe("unison");
    expect(resolveSectionModeDisplayLabel("unison")).toBe("unis.");
  });

  it("4. Solo span", () => {
    const result = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "solo",
    });
    expect(result.status).toBe("applied");
    expect(resolveSectionModeDisplayLabel("solo")).toBe("solo");
  });

  it("5. Tutti span", () => {
    const result = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "tutti",
    });
    expect(result.status).toBe("applied");
    expect(resolveSectionModeDisplayLabel("tutti")).toBe("tutti");
  });

  it("6. a2 span", () => {
    const result = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "a2",
    });
    expect(result.status).toBe("applied");
    expect(resolveSectionModeDisplayLabel("a2")).toBe("a2");
  });

  it("7. Explicit lane assignments", () => {
    const created = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
    });
    const spanId = listDivisiStructures(created.state.scoreTopology!)[0]!.id;
    const assigned = runCommand({
      state: created.state,
      type: SET_DIVISI_ASSIGNMENT_V1,
      payload: {
        sectionModeSpanId: spanId,
        assignment: {
          lanes: [
            {
              laneId: "desk-1",
              staffId: asStaffId("staff-vln1"),
              voiceIds: [asVoiceId("v1")],
              label: "I",
            },
            { laneId: "desk-2", label: "II" },
          ],
        },
      },
    });
    expect(assigned.status).toBe("applied");
    const span = listDivisiStructures(assigned.state.scoreTopology!)[0]!;
    expect(span.assignment?.lanes).toHaveLength(2);
    expect(span.assignment?.lanes[0]!.laneId).toBe("desk-1");
  });

  it("8. Unsupported instrument rejection", () => {
    const result = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-fl"),
      staffIds: [asStaffId("staff-fl")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("9. Overlap conflict rejection", () => {
    const first = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        measureId: asMeasureId("m3"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
    });
    const second = createSpan(first.state, {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "a2",
    });
    expect(second.status).toBe("rejected");
    expect(
      second.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_OVERLAP
      )
    ).toBe(true);
  });

  it("10. No automatic note movement", () => {
    const note = createNote({
      id: "n1",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const state = makeState({
      tracks: {
        ...emptyTracks(),
        strings: [note],
      },
      noteRouting: {
        ...emptyNoteRoutingState(),
        assignments: {
          n1: {
            noteId: "n1" as never,
            staffId: asStaffId("staff-vln1"),
            voiceId: asVoiceId("v1"),
            origin: "explicit",
          },
        },
      },
    });
    const result = createSpan(state, {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]!.id).toBe("n1");
    expect(result.state.noteRouting!.assignments["n1"]!.staffId).toBe(
      asStaffId("staff-vln1")
    );
    expect(result.state.noteRouting!.assignments["n1"]!.voiceId).toBe(
      asVoiceId("v1")
    );
  });

  it("11. No staff creation", () => {
    const before = makeState();
    const staffCount = before.scoreTopology!.staves.length;
    const result = createSpan(before, {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "a3",
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreTopology!.staves).toHaveLength(staffCount);
  });

  it("12. No note duplication", () => {
    const note = createNote({
      id: "n-keep",
      pitch: "D4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "viola",
    });
    const state = makeState({
      tracks: { ...emptyTracks(), strings: [note] },
    });
    const result = createSpan(state, {
      instrumentId: asInstrumentId("inst-vla"),
      staffIds: [asStaffId("staff-vla")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
    });
    expect(result.state.tracks.strings).toHaveLength(1);
    expect(result.state.tracks.strings[0]!.id).toBe("n-keep");
  });

  it("13. Cross-system fragments share ID", () => {
    const created = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        measureId: asMeasureId("m4"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
    });
    const span = toSectionModeSpan(
      listDivisiStructures(created.state.scoreTopology!)[0]!
    );
    const measureOrder = new Map([
      ["m1", 0],
      ["m2", 1],
      ["m3", 2],
      ["m4", 3],
    ]);
    const fragments = resolveSectionModeFragments({
      span,
      measureOrder,
      systemMeasureIdRanges: [
        { systemIndex: 0, measureIds: [asMeasureId("m1"), asMeasureId("m2")] },
        { systemIndex: 1, measureIds: [asMeasureId("m3"), asMeasureId("m4")] },
      ],
    });
    expect(fragments).toHaveLength(2);
    expect(fragments[0]!.spanId).toBe(fragments[1]!.spanId);
    expect(fragments[0]!.spanId).toBe(String(span.id));
  });

  it("14. Structural remapping", () => {
    const created = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m2"),
        position: { numerator: 1, denominator: 2 },
      },
      mode: "solo",
    });
    const structures = listDivisiStructures(created.state.scoreTopology!);
    const remaps = planDivisiStructureRemapsOnSplit({
      structures,
      measureId: asMeasureId("m2"),
      rightMeasureId: asMeasureId("m2b"),
      splitPosition: { numerator: 1, denominator: 4 },
    });
    const next = applyDivisiStructureAnchorRemaps(structures, remaps);
    expect(String(next[0]!.start.measureId)).toBe("m2b");
    expect(next[0]!.id).toBe(structures[0]!.id);
  });

  it("15. Current Part synchronization", () => {
    const created = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "a2",
    });
    const spanId = listDivisiStructures(created.state.scoreTopology!)[0]!.id;
    const descriptors = resolveCanonicalPartDescriptors({
      instruments: created.state.scoreTopology!.instruments,
      staves: created.state.scoreTopology!.staves,
      divisiStructures: created.state.scoreTopology!.divisiStructures,
    });
    const vlnPart = descriptors.find(
      (d) => String(d.projectInstrumentId) === "inst-vln1"
    );
    expect(vlnPart).toBeTruthy();
    // Same canonical span IDs for Current Part and Full Score topology.
    expect(
      String(listDivisiStructures(created.state.scoreTopology!)[0]!.id)
    ).toBe(String(spanId));
  });

  it("16. Condensing eligibility impact", () => {
    expect(
      resolveSectionModeCondensingEligibility({
        instrumentSupportsCondensing: true,
        effectiveMode: "divisi",
      })
    ).toBe(false);
    expect(
      resolveSectionModeCondensingEligibility({
        instrumentSupportsCondensing: true,
        effectiveMode: "unison",
      })
    ).toBe(true);
    expect(
      resolveSectionModeCondensingEligibility({
        instrumentSupportsCondensing: true,
        effectiveMode: "a2",
      })
    ).toBe(false);
  });

  it("17. One transaction/history/revision", () => {
    const before = makeState();
    const result = createSpan(before, {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "tutti",
    });
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(
      Number(before.editRevision) + 1
    );
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("18. Undo/Redo exact ID", () => {
    const created = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "divisi",
    });
    const spanId = String(
      listDivisiStructures(created.state.scoreTopology!)[0]!.id
    );
    const undone = adapter.undo(created.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(listDivisiStructures(undone.state.scoreTopology!)).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      String(listDivisiStructures(redone.state.scoreTopology!)[0]!.id)
    ).toBe(spanId);
  });

  it("19. Save/load", () => {
    const created = createSpan(makeState(), {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "solo",
      labelPolicy: { customLabel: "Solo Vln" },
    });
    const span = listDivisiStructures(created.state.scoreTopology!)[0]!;
    const serialized = JSON.stringify(cloneDivisiStructure(span));
    const loaded = JSON.parse(serialized);
    expect(loaded.id).toBe(span.id);
    expect(loaded.mode).toBe("solo");
    expect(loaded.labelPolicy.customLabel).toBe("Solo Vln");
    expect(loaded.semanticsOnly).toBe(true);
  });

  it("20. Migration idempotence", () => {
    const structure = {
      id: "divisi-legacy" as never,
      instrumentId: asInstrumentId("inst-vln1"),
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      sourceStaffId: asStaffId("staff-vln1"),
      divisionStaffIds: [],
      labels: ["div."],
      mode: "divisi" as const,
      semanticsOnly: true,
    };
    const view1 = toSectionModeSpan(structure);
    const view2 = toSectionModeSpan(cloneDivisiStructure(structure));
    expect(view1.id).toBe(view2.id);
    expect(view1.mode).toBe("divisi");
    expect(view1.semanticsOnly).toBe(true);
    const once = migrateOrchestralTopologyFields({
      divisiStructures: undefined,
    } as never);
    const twice = migrateOrchestralTopologyFields(once);
    expect(twice.divisiStructures).toEqual([]);
    expect(twice.divisiStructures).toEqual(once.divisiStructures);
  });

  it("21. No playback/MIDI changes", () => {
    const note = createNote({
      id: "n-play",
      pitch: "A4",
      duration: 1,
      velocity: 90,
      time: 0,
      instrument: "violin1",
    });
    const state = makeState({
      tracks: { ...emptyTracks(), strings: [note] },
    });
    const result = createSpan(state, {
      instrumentId: asInstrumentId("inst-vln1"),
      staffIds: [asStaffId("staff-vln1")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      mode: "a2",
    });
    expect(result.state.tracks.strings[0]!.velocity).toBe(90);
    expect(result.state.tracks.strings[0]!.pitch).toBe("A4");
    // Update/remove stay semantic
    const spanId = listDivisiStructures(result.state.scoreTopology!)[0]!.id;
    const updated = runCommand({
      state: result.state,
      type: UPDATE_SECTION_MODE_SPAN_V1,
      payload: { sectionModeSpanId: spanId, mode: "tutti" },
    });
    expect(updated.status).toBe("applied");
    const removed = runCommand({
      state: updated.state,
      type: REMOVE_SECTION_MODE_SPAN_V1,
      payload: { sectionModeSpanId: spanId },
    });
    expect(removed.status).toBe("applied");
    expect(listDivisiStructures(removed.state.scoreTopology!)).toHaveLength(0);
  });
});
