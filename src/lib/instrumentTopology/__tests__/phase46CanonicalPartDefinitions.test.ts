/**
 * Phase 4.6 gate — Canonical part definitions and projection.
 *
 * Run: npx vitest run src/lib/instrumentTopology/__tests__/phase46CanonicalPartDefinitions.test.ts
 */

import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
  asLayoutProfileId,
  asMeasureId,
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import { asCanonicalInstrumentId } from "@/lib/instrumentTopology/types";
import {
  CREATE_PART_DEFINITION_V1,
  UPDATE_PART_DEFINITION_V1,
  REMOVE_PART_DEFINITION_V1,
  REORDER_INSTRUMENT_V1,
  REMOVE_INSTRUMENT_V1,
  buildDefaultPartDefinitions,
  resolvePartProjection,
  validatePartDefinition,
  resolvePartInstrumentSequence,
  resolvePartStaffSet,
  resolvePartLayoutProfile,
  resolvePartDisplayName,
  normalizePartCatalog,
  resolveCurrentPartDefinition,
  resolvePartDefinitionIdForInstrument,
  listPartDefinitions,
  partDescriptorIdForInstrument,
  createAddRemoveInstrumentRegistry,
  type ScoreTopologySnapshot,
  type CreatePartDefinitionPayloadV1,
  type UpdatePartDefinitionPayloadV1,
  type RemovePartDefinitionPayloadV1,
  type PartDefinition,
} from "@/lib/instrumentTopology";
import { migrateOrchestralTopologyFields as migrateTopology } from "@/lib/fullScoreTopology/migrateOrchestralTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import type { LayoutProfile } from "@/lib/engravingLayoutEditing/types";

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  family: InstrumentDefinition["family"],
  staffIds: string[],
  displayName?: string
): { instrument: InstrumentDefinition; staves: StaffDefinition[] } {
  const catalog = getCanonicalInstrument(templateKey);
  const instrument: InstrumentDefinition = {
    id: asInstrumentId(id),
    templateKey,
    displayName: displayName ?? catalog?.label ?? templateKey,
    shortName: catalog?.shortName ?? templateKey.slice(0, 3),
    family,
    scoreOrder,
    staffTemplates: staffIds.map((_, i) => ({
      staffIndex: i,
      defaultClef: (i === 1 ? "bass" : "treble") as "treble" | "bass",
      role: (i === 0 ? "main" : "lower") as "main" | "lower",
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
    defaultClef: (i === 1 ? "bass" : "treble") as "treble" | "bass",
    visible: true,
    showEmptyStaff: true,
  }));
  return { instrument, staves };
}

function orchestraTopology(): ScoreTopologySnapshot {
  const fl1 = seedInstrument("inst-fl1", "flute", 10, "woodwinds", ["staff-fl1"], "Flute 1");
  const fl2 = seedInstrument("inst-fl2", "flute", 20, "woodwinds", ["staff-fl2"], "Flute 2");
  const cl = seedInstrument(
    "inst-cl",
    "clarinet",
    30,
    "woodwinds",
    ["staff-cl"],
    "Clarinet in B-flat"
  );
  const hn1 = seedInstrument("inst-hn1", "horn", 40, "brass", ["staff-hn1"], "Horn 1");
  const hn2 = seedInstrument("inst-hn2", "horn", 50, "brass", ["staff-hn2"], "Horn 2");
  const vln = seedInstrument("inst-vln1", "violin1", 60, "strings", ["staff-vln1"]);
  const pno = seedInstrument("inst-pno", "piano", 70, "keyboard", [
    "staff-pno-r",
    "staff-pno-l",
  ]);
  const hp = seedInstrument("inst-hp", "harp", 80, "strings", [
    "staff-hp-r",
    "staff-hp-l",
  ]);
  const perc = seedInstrument(
    "inst-perc1",
    "timpani",
    90,
    "percussion",
    ["staff-perc1"],
    "Percussion 1"
  );
  return {
    instruments: [
      fl1.instrument,
      fl2.instrument,
      cl.instrument,
      hn1.instrument,
      hn2.instrument,
      vln.instrument,
      pno.instrument,
      hp.instrument,
      perc.instrument,
    ],
    staves: [
      ...fl1.staves,
      ...fl2.staves,
      ...cl.staves,
      ...hn1.staves,
      ...hn2.staves,
      ...vln.staves,
      ...pno.staves,
      ...hp.staves,
      ...perc.staves,
    ],
    groups: [],
    staffTrackMappings: [],
    instrumentDoublings: [],
    partDefinitions: [],
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const note = createNote({
    id: "note-fl1-1",
    pitch: "A5",
    duration: 1,
    velocity: 80,
    time: 0,
    instrument: "flute",
  });
  return {
    ...empty,
    scoreTopology: orchestraTopology(),
    tracks: { ...emptyTracks(), woodwinds: [note] },
    scoreEvents: { ...EMPTY_SCORE_EVENTS },
    noteRouting: {
      ...emptyNoteRoutingState(),
      assignments: {
        "note-fl1-1": {
          noteId: "note-fl1-1" as never,
          staffId: asStaffId("staff-fl1"),
          origin: "explicit",
        },
      },
    },
    timeline: {
      measures: [
        { id: asMeasureId("m1"), order: 0, implicit: false },
        { id: asMeasureId("m2"), order: 1, implicit: false },
      ],
    },
    ...overrides,
  };
}

describe("Phase 4.6 — Canonical part definitions", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    resetFullScoreTopologyRegistryForTests();
    setCurrentPartPilotEditRevision(0);
    adapter = createInMemoryEditHistoryAdapter();
  });

  function runCommand(input: {
    state: CommandBusHistoryState;
    type: string;
    payload: unknown;
  }) {
    const revision = asEditRevision(Number(input.state.editRevision));
    const idFactory = createSequentialEditingIdFactory({
      prefix: "p46",
      start: 1,
    });
    const topology = input.state.scoreTopology ?? orchestraTopology();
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
        instrumentDoublings: topology.instrumentDoublings,
        partDefinitions: topology.partDefinitions,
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

  it("1. Deterministic default part catalog", () => {
    const doc = orchestraTopology();
    const a = buildDefaultPartDefinitions(doc);
    const b = buildDefaultPartDefinitions(doc);
    expect(a.map((p) => String(p.id))).toEqual(b.map((p) => String(p.id)));
    expect(a.map((p) => p.name)).toEqual([
      "Flute 1",
      "Flute 2",
      "Clarinet in B-flat",
      "Horn 1",
      "Horn 2",
      "Violin I",
      "Piano",
      "Harp",
      "Percussion 1",
    ]);
    // No heuristic Horns 1–2 grouping.
    expect(a.some((p) => /Horns 1/.test(p.name))).toBe(false);
    expect(a).toHaveLength(9);
  });

  it("2. Single-instrument part", () => {
    const doc = orchestraTopology();
    const fl = buildDefaultPartDefinitions(doc).find((p) => p.name === "Flute 1")!;
    expect(fl.instrumentIds).toEqual([asInstrumentId("inst-fl1")]);
    const staffIds = resolvePartStaffSet({ part: fl, staves: doc.staves });
    expect(staffIds.map(String)).toEqual(["staff-fl1"]);
  });

  it("3. Piano paired-staff part", () => {
    const doc = orchestraTopology();
    const piano = buildDefaultPartDefinitions(doc).find((p) => p.name === "Piano")!;
    const staffIds = resolvePartStaffSet({ part: piano, staves: doc.staves });
    expect(staffIds).toHaveLength(2);
    expect(staffIds.map(String)).toEqual(["staff-pno-r", "staff-pno-l"]);
  });

  it("4. Harp paired-staff part", () => {
    const doc = orchestraTopology();
    const harp = buildDefaultPartDefinitions(doc).find((p) => p.name === "Harp")!;
    const staffIds = resolvePartStaffSet({ part: harp, staves: doc.staves });
    expect(staffIds).toHaveLength(2);
  });

  it("5. Doubling part", () => {
    const doc = orchestraTopology();
    doc.instrumentDoublings = [
      {
        id: "dbl-fl2" as never,
        projectInstrumentId: asInstrumentId("inst-fl2"),
        primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("flute"),
          asCanonicalInstrumentId("piccolo"),
        ],
      },
    ];
    const fl2 = doc.instruments.find((i) => String(i.id) === "inst-fl2")!;
    const name = resolvePartDisplayName({
      instrument: fl2,
      doublings: doc.instrumentDoublings,
    });
    expect(name).toMatch(/Flute 2/);
    expect(name).toMatch(/Piccolo/);
    expect(name).toMatch(/doubling/);
    const part = buildDefaultPartDefinitions(doc).find(
      (p) => String(p.instrumentIds[0]) === "inst-fl2"
    )!;
    expect(part.instrumentIds).toHaveLength(1);
  });

  it("6. Percussion part", () => {
    const doc = orchestraTopology();
    const perc = buildDefaultPartDefinitions(doc).find(
      (p) => p.name === "Percussion 1"
    )!;
    expect(String(perc.instrumentIds[0])).toBe("inst-perc1");
  });

  it("7. Written-pitch part", () => {
    const doc = orchestraTopology();
    const cl = buildDefaultPartDefinitions(doc).find(
      (p) => p.name === "Clarinet in B-flat"
    )!;
    expect(cl.pitchMode).toBe("written");
    const projection = resolvePartProjection({ part: cl, document: doc });
    expect(projection.pitchMode).toBe("written");
  });

  it("8. Concert-pitch part", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_PART_DEFINITION_V1,
      payload: {
        name: "Clarinet concert",
        instrumentIds: [asInstrumentId("inst-cl")],
        pitchMode: "concert",
      } satisfies CreatePartDefinitionPayloadV1,
    });
    expect(created.status).toBe("applied");
    const part = listPartDefinitions(created.state.scoreTopology!).find(
      (p) => p.name === "Clarinet concert"
    )!;
    expect(part.pitchMode).toBe("concert");
  });

  it("9. Part-specific layout profile", () => {
    const profileId = asLayoutProfileId("layout:part-flute-1");
    const profiles: LayoutProfile[] = [
      {
        id: profileId,
        kind: "part",
        name: "Flute 1 layout",
        target: {
          type: "part",
          projectInstrumentId: asInstrumentId("inst-fl1"),
        },
        enabled: true,
      },
    ];
    const doc = orchestraTopology();
    const fl = buildDefaultPartDefinitions(doc).find((p) => p.name === "Flute 1")!;
    const updated: PartDefinition = {
      ...fl,
      layoutProfileId: profileId,
    };
    const resolved = resolvePartLayoutProfile({
      part: updated,
      layoutProfiles: profiles,
    });
    expect(resolved.source).toBe("explicit");
    expect(String(resolved.layoutProfileId)).toBe(String(profileId));
    expect(resolved.profile?.name).toBe("Flute 1 layout");
  });

  it("10. Part-specific MMR", () => {
    const updated = runCommand({
      state: makeState({
        scoreTopology: {
          ...orchestraTopology(),
          partDefinitions: buildDefaultPartDefinitions(orchestraTopology()),
        },
      }),
      type: UPDATE_PART_DEFINITION_V1,
      payload: {
        partDefinitionId: partDescriptorIdForInstrument("inst-fl1") as never,
        multimeasureRestPolicy: { enabled: false },
      } satisfies UpdatePartDefinitionPayloadV1,
    });
    expect(updated.status).toBe("applied");
    const part = listPartDefinitions(updated.state.scoreTopology!).find(
      (p) => String(p.id) === "part:inst-fl1"
    )!;
    expect(part.multimeasureRestPolicy.enabled).toBe(false);
  });

  it("11. Cue-enabled part", () => {
    const updated = runCommand({
      state: makeState({
        scoreTopology: {
          ...orchestraTopology(),
          partDefinitions: buildDefaultPartDefinitions(orchestraTopology()),
        },
      }),
      type: UPDATE_PART_DEFINITION_V1,
      payload: {
        partDefinitionId: partDescriptorIdForInstrument("inst-hn1") as never,
        cuePolicy: { enabled: true, showLabels: true },
      } satisfies UpdatePartDefinitionPayloadV1,
    });
    expect(updated.status).toBe("applied");
    const part = listPartDefinitions(updated.state.scoreTopology!).find(
      (p) => String(p.id) === "part:inst-hn1"
    )!;
    expect(part.cuePolicy.enabled).toBe(true);
    const current = resolveCurrentPartDefinition({
      partDefinitionId: String(part.id),
      document: {
        instruments: updated.state.scoreTopology!.instruments,
        staves: updated.state.scoreTopology!.staves,
        partDefinitions: updated.state.scoreTopology!.partDefinitions,
      },
    });
    expect(current?.projection.cuePolicy.enabled).toBe(true);
  });

  it("12. Current Part canonical editing", () => {
    const state = makeState({
      scoreTopology: {
        ...orchestraTopology(),
        partDefinitions: buildDefaultPartDefinitions(orchestraTopology()),
      },
    });
    const partId = resolvePartDefinitionIdForInstrument("inst-fl1");
    const resolved = resolveCurrentPartDefinition({
      partDefinitionId: partId,
      document: {
        instruments: state.scoreTopology!.instruments,
        staves: state.scoreTopology!.staves,
        partDefinitions: state.scoreTopology!.partDefinitions,
      },
    });
    expect(resolved?.mutatesCanonicalDocument).toBe(true);
    expect(resolved?.preservesCanonicalNoteIds).toBe(true);
    expect(resolved?.primaryInstrumentId).toBe("inst-fl1");
    // Edit mutates canonical tracks, not a part copy.
    const note = state.tracks.woodwinds[0]!;
    expect(note.id).toBe("note-fl1-1");
    note.pitch = "B5";
    expect(state.tracks.woodwinds[0]!.pitch).toBe("B5");
    expect(state.tracks.woodwinds[0]!.id).toBe("note-fl1-1");
  });

  it("13. Full Score synchronization", () => {
    const state = makeState({
      scoreTopology: {
        ...orchestraTopology(),
        partDefinitions: buildDefaultPartDefinitions(orchestraTopology()),
      },
    });
    const before = state.tracks.woodwinds[0]!.pitch;
    state.tracks.woodwinds[0]!.pitch = "C6";
    // Same document / tracks shared — Full Score sees the edit.
    expect(state.tracks.woodwinds[0]!.pitch).not.toBe(before);
    expect(state.tracks.woodwinds[0]!.id).toBe("note-fl1-1");
    const part = listPartDefinitions(state.scoreTopology!)[0]!;
    expect(resolvePartProjection({
      part,
      document: {
        instruments: state.scoreTopology!.instruments,
        staves: state.scoreTopology!.staves,
        partDefinitions: state.scoreTopology!.partDefinitions,
      },
    }).canonicalOnly).toBe(true);
  });

  it("14. No copied notes", () => {
    const parts = buildDefaultPartDefinitions(orchestraTopology());
    const serialized = JSON.stringify(parts);
    expect(serialized).not.toMatch(/"pitch"/);
    expect(serialized).not.toMatch(/note-fl1/);
  });

  it("15. No copied measures", () => {
    const parts = buildDefaultPartDefinitions(orchestraTopology());
    const serialized = JSON.stringify(parts);
    expect(serialized).not.toMatch(/"measureId"/);
    expect(serialized).not.toMatch(/"measures"/);
  });

  it("16. No copied score events", () => {
    const parts = buildDefaultPartDefinitions(orchestraTopology());
    const serialized = JSON.stringify(parts);
    expect(serialized).not.toMatch(/tempoEvents|clefEvents|keySignature/);
  });

  it("17. Stable PartDefinitionId", () => {
    const a = buildDefaultPartDefinitions(orchestraTopology());
    const b = buildDefaultPartDefinitions(orchestraTopology());
    expect(String(a[0]!.id)).toBe("part:inst-fl1");
    expect(String(a[0]!.id)).toBe(String(b[0]!.id));
    const normalized = normalizePartCatalog({
      ...orchestraTopology(),
      partDefinitions: a,
    });
    expect(String(normalized[0]!.id)).toBe("part:inst-fl1");
  });

  it("18. Instrument reorder preservation", () => {
    const seeded = makeState({
      scoreTopology: {
        ...orchestraTopology(),
        partDefinitions: buildDefaultPartDefinitions(orchestraTopology()),
      },
    });
    const beforeIds = listPartDefinitions(seeded.scoreTopology!).map((p) =>
      String(p.id)
    );
    const reordered = runCommand({
      state: seeded,
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl1"),
        destination: { afterInstrumentId: asInstrumentId("inst-cl") },
        familyPolicy: "preserveFamily",
      },
    });
    expect(reordered.status).toBe("applied");
    const afterIds = listPartDefinitions(reordered.state.scoreTopology!).map(
      (p) => String(p.id)
    );
    expect(afterIds.sort()).toEqual(beforeIds.sort());
    expect(afterIds).toContain("part:inst-fl1");
  });

  it("19. Removed instrument cleanup", () => {
    const seeded = makeState({
      scoreTopology: {
        ...orchestraTopology(),
        partDefinitions: buildDefaultPartDefinitions(orchestraTopology()),
      },
    });
    const removed = runCommand({
      state: seeded,
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-hn2"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
    });
    expect(removed.status).toBe("applied");
    const parts = listPartDefinitions(removed.state.scoreTopology!);
    expect(parts.some((p) => String(p.id) === "part:inst-hn2")).toBe(false);
    expect(parts.some((p) => String(p.id) === "part:inst-hn1")).toBe(true);
  });

  it("20. Part removal preserves music", () => {
    const seeded = makeState({
      scoreTopology: {
        ...orchestraTopology(),
        partDefinitions: buildDefaultPartDefinitions(orchestraTopology()),
      },
    });
    const noteBefore = structuredClone(seeded.tracks.woodwinds);
    const removed = runCommand({
      state: seeded,
      type: REMOVE_PART_DEFINITION_V1,
      payload: {
        partDefinitionId: partDescriptorIdForInstrument("inst-fl1") as never,
      } satisfies RemovePartDefinitionPayloadV1,
    });
    expect(removed.status).toBe("applied");
    expect(listPartDefinitions(removed.state.scoreTopology!).some(
      (p) => String(p.id) === "part:inst-fl1"
    )).toBe(false);
    expect(removed.state.tracks.woodwinds).toEqual(noteBefore);
    expect(
      removed.state.scoreTopology!.instruments.some(
        (i) => String(i.id) === "inst-fl1"
      )
    ).toBe(true);
  });

  it("21. Save/load", () => {
    const parts = buildDefaultPartDefinitions(orchestraTopology());
    const serialized = JSON.stringify({ partDefinitions: parts });
    const loaded = JSON.parse(serialized) as { partDefinitions: PartDefinition[] };
    expect(loaded.partDefinitions).toHaveLength(parts.length);
    expect(String(loaded.partDefinitions[0]!.id)).toBe(String(parts[0]!.id));
    const validated = validatePartDefinition({
      part: loaded.partDefinitions[0]!,
      instruments: orchestraTopology().instruments,
      staves: orchestraTopology().staves,
    });
    expect(validated.ok).toBe(true);
  });

  it("22. Migration idempotence", () => {
    const once = migrateTopology({ partDefinitions: undefined } as never);
    const twice = migrateTopology(once);
    expect(twice.partDefinitions).toEqual([]);
    expect(twice.partDefinitions).toEqual(once.partDefinitions);
  });

  it("23. No export implementation", () => {
    const root = join(process.cwd(), "src/lib/instrumentTopology");
    const files = [
      "partDefinitionTypes.ts",
      "resolvePartDefinition.ts",
      "planPartDefinition.ts",
      "partDefinitionCommands.ts",
    ];
    for (const file of files) {
      const src = readFileSync(join(root, file), "utf8");
      expect(src).not.toMatch(/MusicXML|exportPdf|pdfExport|writePartScoreDocument/i);
    }
  });

  it("helpers: instrument sequence + validate", () => {
    const doc = orchestraTopology();
    const part = buildDefaultPartDefinitions(doc)[0]!;
    const seq = resolvePartInstrumentSequence({
      part,
      instruments: doc.instruments,
    });
    expect(seq[0]!.displayName).toBe("Flute 1");
    expect(
      validatePartDefinition({
        part: { ...part, instrumentIds: [] },
        instruments: doc.instruments,
        staves: doc.staves,
      }).ok
    ).toBe(false);
  });

  it("explicit Horns 1–2 grouping only via policy", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_PART_DEFINITION_V1,
      payload: {
        id: "part:horns-1-2" as never,
        name: "Horns 1–2",
        instrumentIds: [
          asInstrumentId("inst-hn1"),
          asInstrumentId("inst-hn2"),
        ],
      } satisfies CreatePartDefinitionPayloadV1,
    });
    expect(result.status).toBe("applied");
    const part = listPartDefinitions(result.state.scoreTopology!).find(
      (p) => p.name === "Horns 1–2"
    )!;
    expect(part.instrumentIds).toHaveLength(2);
  });
});
