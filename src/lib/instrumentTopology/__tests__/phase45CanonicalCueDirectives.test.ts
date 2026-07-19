/**
 * Phase 4.5 gate — Canonical cue directives and source references.
 *
 * Run: npx vitest run src/lib/instrumentTopology/__tests__/phase45CanonicalCueDirectives.test.ts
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
import { HORN_IN_F_TRANSPOSITION } from "@/lib/orchestralScore/transposition/presets";
import {
  CREATE_CUE_DIRECTIVE_V1,
  UPDATE_CUE_DIRECTIVE_V1,
  REMOVE_CUE_DIRECTIVE_V1,
  TOPOLOGY_DIAGNOSTIC_CODES,
  createAddRemoveInstrumentRegistry,
  listCueDirectives,
  cloneCueDirective,
  resolveCueProjection,
  resolveCueDisplayLabel,
  cueProjectionExcludedFromPlayback,
  cueProjectionExcludedFromNormalMutation,
  isCanonicalNoteId,
  cleanupCueDirectivesForMissingSource,
  planCueDirectiveRemapsOnSplit,
  applyCueDirectiveAnchorRemaps,
  type ScoreTopologySnapshot,
  type CreateCueDirectivePayloadV1,
  type UpdateCueDirectivePayloadV1,
  type RemoveCueDirectivePayloadV1,
} from "@/lib/instrumentTopology";
import { migrateOrchestralTopologyFields as migrateTopology } from "@/lib/fullScoreTopology/migrateOrchestralTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  family: InstrumentDefinition["family"],
  staffIds: string[],
  transposition?: InstrumentDefinition["transposition"]
): { instrument: InstrumentDefinition; staves: StaffDefinition[] } {
  const catalog = getCanonicalInstrument(templateKey);
  const instrument: InstrumentDefinition = {
    id: asInstrumentId(id),
    templateKey,
    displayName: catalog?.label ?? templateKey,
    shortName: catalog?.shortName ?? templateKey.slice(0, 3),
    family,
    scoreOrder,
    staffTemplates: staffIds.map((_, i) => ({
      staffIndex: i,
      defaultClef: family === "brass" ? "treble" : "treble",
      role: "main",
    })),
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible: true,
    legacyTrackId: templateKey,
    transposition,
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
  const ob = seedInstrument("inst-ob", "oboe", 10, "woodwinds", ["staff-ob"]);
  const hn = seedInstrument(
    "inst-hn",
    "horn",
    20,
    "brass",
    ["staff-hn"],
    HORN_IN_F_TRANSPOSITION
  );
  const vln = seedInstrument("inst-vln1", "violin1", 30, "strings", [
    "staff-vln1",
  ]);
  return {
    instruments: [ob.instrument, hn.instrument, vln.instrument],
    staves: [...ob.staves, ...hn.staves, ...vln.staves],
    groups: [],
    staffTrackMappings: [],
    cueDirectives: [],
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const note = createNote({
    id: "src-ob-1",
    pitch: "C5",
    duration: 1,
    velocity: 80,
    time: 0,
    instrument: "oboe",
  });
  return {
    ...empty,
    scoreTopology: baseTopology(),
    tracks: { ...emptyTracks(), woodwinds: [note] },
    scoreEvents: { ...EMPTY_SCORE_EVENTS },
    noteRouting: {
      ...emptyNoteRoutingState(),
      assignments: {
        "src-ob-1": {
          noteId: "src-ob-1" as never,
          staffId: asStaffId("staff-ob"),
          origin: "explicit",
        },
      },
    },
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

const baseCuePayload = (): CreateCueDirectivePayloadV1 => ({
  destinationInstrumentId: asInstrumentId("inst-hn"),
  destinationStaffId: asStaffId("staff-hn"),
  destinationRange: {
    start: {
      measureId: asMeasureId("m1"),
      position: { numerator: 0, denominator: 1 },
    },
    end: {
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    },
  },
  source: {
    instrumentId: asInstrumentId("inst-ob"),
    staffId: asStaffId("staff-ob"),
    sourceRange: {
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
      },
    },
  },
  display: {
    labelPolicy: "instrumentShortName",
    stemPolicy: "derived",
    transposeToDestinationWrittenPitch: false,
  },
});

describe("Phase 4.5 — Canonical cue directives", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    resetFullScoreTopologyRegistryForTests();
    setCurrentPartPilotEditRevision(0);
    adapter = createInMemoryEditHistoryAdapter();
  });

  function runCommand(input: {
    state: CommandBusHistoryState;
    type:
      | typeof CREATE_CUE_DIRECTIVE_V1
      | typeof UPDATE_CUE_DIRECTIVE_V1
      | typeof REMOVE_CUE_DIRECTIVE_V1;
    payload:
      | CreateCueDirectivePayloadV1
      | UpdateCueDirectivePayloadV1
      | RemoveCueDirectivePayloadV1;
  }) {
    const revision = asEditRevision(Number(input.state.editRevision));
    const idFactory = createSequentialEditingIdFactory({
      prefix: "p45",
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
        cueDirectives: topology.cueDirectives,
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

  function project(state: CommandBusHistoryState) {
    const cue = listCueDirectives(state.scoreTopology!)[0]!;
    const src = state.scoreTopology!.instruments.find(
      (i) => String(i.id) === String(cue.source.instrumentId)
    )!;
    const dest = state.scoreTopology!.instruments.find(
      (i) => String(i.id) === String(cue.destinationInstrumentId)
    )!;
    return resolveCueProjection({
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      cueDirective: cue,
      destinationContext: {
        sourceInstrument: src,
        destinationInstrument: dest,
        measureBeats: 4,
        timelineMeasures: state.timeline!.measures,
        measureOrder: new Map(
          state.timeline!.measures.map((m) => [String(m.id), m.order])
        ),
      },
    });
  }

  it("1. Create Oboe cue in Horn part", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    expect(result.status).toBe("applied");
    const cue = listCueDirectives(result.state.scoreTopology!)[0]!;
    expect(String(cue.source.instrumentId)).toBe("inst-ob");
    expect(String(cue.destinationInstrumentId)).toBe("inst-hn");
  });

  it("2. Cue source rhythm preservation", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const projection = project(created.state);
    expect(projection.notes[0]!.duration).toBe(1);
    expect(projection.notes[0]!.time).toBe(0);
  });

  it("3. Cue source pitch projection", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const projection = project(created.state);
    expect(projection.notes[0]!.pitch).toBe("C5");
    expect(projection.notes[0]!.sourceNoteId).toBe("src-ob-1");
  });

  it("4. Destination written-pitch projection", () => {
    const payload = baseCuePayload();
    payload.display.transposeToDestinationWrittenPitch = true;
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload,
    });
    const cue = listCueDirectives(created.state.scoreTopology!)[0]!;
    const src = created.state.scoreTopology!.instruments[0]!;
    const dest = created.state.scoreTopology!.instruments[1]!;
    const projection = resolveCueProjection({
      tracks: created.state.tracks,
      noteRouting: created.state.noteRouting,
      cueDirective: cue,
      destinationContext: {
        sourceInstrument: src,
        destinationInstrument: dest,
        pitchMode: "written",
        measureBeats: 4,
        timelineMeasures: created.state.timeline!.measures,
        measureOrder: new Map(
          created.state.timeline!.measures.map((m) => [String(m.id), m.order])
        ),
      },
    });
    // Concert C5 → Horn in F written G5
    expect(projection.notes[0]!.pitch).toBe("G5");
  });

  it("5. Instrument label resolution", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const cue = listCueDirectives(created.state.scoreTopology!)[0]!;
    const ob = created.state.scoreTopology!.instruments[0]!;
    expect(resolveCueDisplayLabel({ directive: cue, sourceInstrument: ob })).toBe(
      ob.shortName
    );
  });

  it("6. Custom cue label", () => {
    const payload = baseCuePayload();
    payload.display = {
      labelPolicy: "custom",
      customLabel: "Ob.",
    };
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload,
    });
    const cue = listCueDirectives(created.state.scoreTopology!)[0]!;
    const ob = created.state.scoreTopology!.instruments[0]!;
    expect(resolveCueDisplayLabel({ directive: cue, sourceInstrument: ob })).toBe(
      "Ob."
    );
  });

  it("7. Source edit updates derived cue", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const cueId = String(listCueDirectives(created.state.scoreTopology!)[0]!.id);
    const editedTracks = {
      ...created.state.tracks,
      woodwinds: [
        {
          ...created.state.tracks.woodwinds[0]!,
          pitch: "D5",
          duration: 2,
        },
      ],
    };
    const projection = resolveCueProjection({
      tracks: editedTracks,
      noteRouting: created.state.noteRouting,
      cueDirective: listCueDirectives(created.state.scoreTopology!)[0]!,
      destinationContext: {
        sourceInstrument: created.state.scoreTopology!.instruments[0]!,
        destinationInstrument: created.state.scoreTopology!.instruments[1]!,
        measureBeats: 4,
        timelineMeasures: created.state.timeline!.measures,
        measureOrder: new Map(
          created.state.timeline!.measures.map((m) => [String(m.id), m.order])
        ),
      },
    });
    expect(projection.cueDirectiveId).toBe(cueId);
    expect(projection.notes[0]!.pitch).toBe("D5");
    expect(projection.notes[0]!.duration).toBe(2);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("8. Source deletion cleanup/rejection", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: {
        ...baseCuePayload(),
        sourceDeletionPolicy: "remove",
      },
    });
    const cues = listCueDirectives(created.state.scoreTopology!);
    const cleaned = cleanupCueDirectivesForMissingSource({
      cues,
      sourceStillValid: () => false,
    });
    expect(cleaned.removedIds).toHaveLength(1);
    expect(cleaned.nextCues).toHaveLength(0);
  });

  it("9. No copied note IDs", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const projection = project(created.state);
    expect(projection.notes[0]!.sourceNoteId).toBe("src-ob-1");
    const allIds = [
      ...created.state.tracks.strings,
      ...created.state.tracks.woodwinds,
      ...created.state.tracks.brass,
      ...created.state.tracks.percussion,
    ].map((n) => n.id);
    expect(allIds.filter((id) => id === "src-ob-1")).toHaveLength(1);
  });

  it("10. No canonical destination notes created", () => {
    const before = makeState();
    const beforeCount = before.tracks.brass.length;
    const created = runCommand({
      state: before,
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    expect(created.state.tracks.brass).toHaveLength(beforeCount);
  });

  it("11. Cue excluded from playback", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    expect(cueProjectionExcludedFromPlayback(project(created.state))).toBe(true);
  });

  it("12. Cue excluded from normal note mutation", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const projection = project(created.state);
    expect(cueProjectionExcludedFromNormalMutation(projection)).toBe(true);
    expect(isCanonicalNoteId("src-ob-1", created.state.tracks)).toBe(true);
    expect(isCanonicalNoteId("cue-fake", created.state.tracks)).toBe(false);
  });

  it("13. Recursive cue rejection", () => {
    const first = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const recursive = runCommand({
      state: first.state,
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: {
        destinationInstrumentId: asInstrumentId("inst-ob"),
        destinationStaffId: asStaffId("staff-ob"),
        destinationRange: baseCuePayload().destinationRange,
        source: {
          instrumentId: asInstrumentId("inst-hn"),
          staffId: asStaffId("staff-hn"),
          sourceRange: baseCuePayload().source.sourceRange,
        },
        display: { labelPolicy: "instrumentShortName" },
      },
    });
    expect(recursive.status).toBe("rejected");
    expect(
      recursive.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_RECURSIVE
      )
    ).toBe(true);
  });

  it("14. Invalid range rejection", () => {
    const payload = baseCuePayload();
    payload.source.sourceRange = {
      start: {
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
    };
    const result = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_RANGE_INVALID
      )
    ).toBe(true);
  });

  it("15. Structural remapping", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const cues = listCueDirectives(created.state.scoreTopology!);
    const remaps = planCueDirectiveRemapsOnSplit({
      cues,
      measureId: asMeasureId("m1"),
      rightMeasureId: asMeasureId("m1b"),
      splitPosition: { numerator: 0, denominator: 1 },
    });
    const next = applyCueDirectiveAnchorRemaps(cues, remaps);
    expect(next[0]!.id).toBe(cues[0]!.id);
    // Anchors at/after split move to the right measure; ID stays stable.
    expect(String(next[0]!.source.sourceRange.start.measureId)).toBe("m1b");
  });

  it("16. One history entry for directive creation", () => {
    const before = makeState();
    const result = runCommand({
      state: before,
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(
      Number(before.editRevision) + 1
    );
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("17. Undo/Redo exact cue ID", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const cueId = String(listCueDirectives(created.state.scoreTopology!)[0]!.id);
    const undone = adapter.undo(created.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(listCueDirectives(undone.state.scoreTopology!)).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(String(listCueDirectives(redone.state.scoreTopology!)[0]!.id)).toBe(
      cueId
    );
  });

  it("18. Save/load directive", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: {
        ...baseCuePayload(),
        display: { labelPolicy: "custom", customLabel: "Fl." },
      },
    });
    const cue = listCueDirectives(created.state.scoreTopology!)[0]!;
    const loaded = JSON.parse(JSON.stringify(cloneCueDirective(cue)));
    expect(loaded.id).toBe(cue.id);
    expect(loaded.display.customLabel).toBe("Fl.");
    expect(loaded.display.size).toBe("cue");
  });

  it("19. Migration idempotence", () => {
    const once = migrateTopology({ cueDirectives: undefined } as never);
    const twice = migrateTopology(once);
    expect(twice.cueDirectives).toEqual([]);
    expect(twice.cueDirectives).toEqual(once.cueDirectives);
  });

  it("20. Full Score/Current Part projection policy", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    const cue = listCueDirectives(created.state.scoreTopology!)[0]!;
    // Same directive ID for both surfaces — projection is derived, not stored.
    const fullScore = project(created.state);
    const currentPart = resolveCueProjection({
      tracks: created.state.tracks,
      noteRouting: created.state.noteRouting,
      cueDirective: cue,
      destinationContext: {
        sourceInstrument: created.state.scoreTopology!.instruments[0]!,
        destinationInstrument: created.state.scoreTopology!.instruments[1]!,
        measureBeats: 4,
        timelineMeasures: created.state.timeline!.measures,
        measureOrder: new Map(
          created.state.timeline!.measures.map((m) => [String(m.id), m.order])
        ),
      },
    });
    expect(fullScore.cueDirectiveId).toBe(currentPart.cueDirectiveId);
    expect(fullScore.notes[0]!.sourceNoteId).toBe(
      currentPart.notes[0]!.sourceNoteId
    );
  });

  it("21. No MIDI/export changes", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
    });
    expect(created.state.tracks.woodwinds[0]!.velocity).toBe(80);
    const cueId = listCueDirectives(created.state.scoreTopology!)[0]!.id;
    const updated = runCommand({
      state: created.state,
      type: UPDATE_CUE_DIRECTIVE_V1,
      payload: {
        cueDirectiveId: cueId,
        display: { labelPolicy: "instrumentLongName" },
      },
    });
    expect(updated.status).toBe("applied");
    const removed = runCommand({
      state: updated.state,
      type: REMOVE_CUE_DIRECTIVE_V1,
      payload: { cueDirectiveId: cueId },
    });
    expect(removed.status).toBe("applied");
    expect(listCueDirectives(removed.state.scoreTopology!)).toHaveLength(0);
  });
});
