/**
 * Phase 4.7 gate — Condensing data model and eligibility planning.
 *
 * Run: npx vitest run src/lib/instrumentTopology/__tests__/phase47CondensingEligibilityPlanning.test.ts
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
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptySlurRelationState } from "@/types/notationSlur";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  BB_CLARINET_TRANSPOSITION,
  A_CLARINET_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";
import {
  CREATE_CONDENSING_GROUP_V1,
  asCondensingGroupId,
  planCondensingEligibility,
  condensingDecisionFingerprint,
  createAddRemoveInstrumentRegistry,
  listCondensingGroups,
  type CondensingGroup,
  type ScoreTopologySnapshot,
  type CreateCondensingGroupPayloadV1,
} from "@/lib/instrumentTopology";
import { asDivisiStructureId } from "@/lib/instrumentTopology/divisiTypes";
import { asCueDirectiveId } from "@/lib/orchestralSemantics/types";
import { asInstrumentChangeEventId } from "@/lib/instrumentTopology/doublingChangeTypes";
import { asCanonicalInstrumentId } from "@/lib/instrumentTopology/types";
import { migrateOrchestralTopologyFields as migrateTopology } from "@/lib/fullScoreTopology/migrateOrchestralTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import { asTieRelationId } from "@/types/notationTie";
import { asSlurRelationId } from "@/types/notationSlur";
import { asNoteId } from "@/types/orchestralScore";

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  family: InstrumentDefinition["family"],
  staffIds: string[],
  extras?: Partial<InstrumentDefinition>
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
      defaultClef: "treble" as const,
      role: "main" as const,
    })),
    supportsDivisi: true,
    supportsMultipleVoices: true,
    visible: true,
    legacyTrackId: templateKey,
    ...extras,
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

function woodwindPairTopology(): ScoreTopologySnapshot {
  const fl1 = seedInstrument("inst-fl1", "flute", 10, "woodwinds", ["staff-fl1"]);
  const fl2 = seedInstrument("inst-fl2", "flute", 20, "woodwinds", ["staff-fl2"]);
  return {
    instruments: [fl1.instrument, fl2.instrument],
    staves: [...fl1.staves, ...fl2.staves],
    groups: [],
    staffTrackMappings: [],
    condensingGroups: [],
  };
}

function note(
  id: string,
  instrument: string,
  pitch: string,
  time: number,
  duration = 1,
  extra?: Partial<Note>
): Note {
  return createNote({
    id,
    pitch,
    duration,
    velocity: 80,
    time,
    instrument,
    ...extra,
  });
}

/** Prefer project InstrumentId so duplicate templateKeys (Flute 1/2) stay distinct. */
function flNote(
  id: string,
  projectInstrumentId: string,
  pitch: string,
  time: number,
  duration = 1,
  extra?: Partial<Note>
) {
  return note(id, projectInstrumentId, pitch, time, duration, extra);
}

function baseGroup(
  overrides?: Partial<CondensingGroup>
): CondensingGroup {
  return {
    id: asCondensingGroupId("cg-flutes"),
    instrumentIds: [asInstrumentId("inst-fl1"), asInstrumentId("inst-fl2")],
    family: "woodwinds",
    policy: { mode: "conservative" },
    labelPolicy: { style: "playerNumbers" },
    ...overrides,
  };
}

function range() {
  return {
    startMeasureId: asMeasureId("m1"),
    endMeasureId: asMeasureId("m2"),
  };
}

function timeline() {
  return [
    { id: asMeasureId("m1"), order: 0, implicit: false },
    { id: asMeasureId("m2"), order: 1, implicit: false },
  ];
}

function plan(input: {
  group?: CondensingGroup;
  topology?: ScoreTopologySnapshot;
  tracks?: CommandBusHistoryState["tracks"];
  layoutEnabled?: boolean;
  explicitManualGroup?: boolean;
  expressiveMarks?: CommandBusHistoryState["expressiveMarks"];
  ties?: CommandBusHistoryState["ties"];
  slurs?: CommandBusHistoryState["slurs"];
  noteRouting?: CommandBusHistoryState["noteRouting"];
}) {
  const topology = input.topology ?? woodwindPairTopology();
  return planCondensingEligibility({
    group: input.group ?? baseGroup(),
    range: range(),
    document: {
      instruments: topology.instruments,
      staves: topology.staves,
      divisiStructures: topology.divisiStructures,
      cueDirectives: topology.cueDirectives,
      instrumentChanges: topology.instrumentChanges,
    },
    tracks: input.tracks ?? {
      ...emptyTracks(),
      woodwinds: [
        flNote("n-fl1-a", "inst-fl1", "A5", 0),
        flNote("n-fl2-a", "inst-fl2", "A5", 0),
      ],
    },
    layoutCondensingPlanningEnabled: input.layoutEnabled ?? true,
    explicitManualGroup: input.explicitManualGroup,
    timelineMeasures: timeline(),
    measureBeats: 4,
    expressiveMarks: input.expressiveMarks,
    ties: input.ties,
    slurs: input.slurs,
    noteRouting: input.noteRouting,
  });
}

describe("Phase 4.7 — Condensing eligibility planning", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    resetFullScoreTopologyRegistryForTests();
    setCurrentPartPilotEditRevision(0);
    adapter = createInMemoryEditHistoryAdapter();
  });

  function runCreateGroup(payload: CreateCondensingGroupPayloadV1) {
    const state = createEmptyCommandBusHistoryState(asEditRevision(0));
    const topology = woodwindPairTopology();
    const revision = asEditRevision(0);
    const idFactory = createSequentialEditingIdFactory({
      prefix: "p47",
      start: 1,
    });
    const context = createEditCommandContext({
      surface: "headless",
      currentRevision: revision,
      readOnly: false,
      idFactory,
      scoreDocument: {
        instruments: topology.instruments,
        staves: topology.staves,
        staffTrackMappings: topology.staffTrackMappings,
        condensingGroups: [],
      },
    });
    const command = createEditCommandEnvelope({
      id: idFactory.nextCommandId(),
      type: CREATE_CONDENSING_GROUP_V1,
      version: 1,
      source: "system",
      payload,
      expectedRevision: revision,
    });
    return executeEditTransactionWithHistory({
      currentState: {
        ...state,
        scoreTopology: topology,
        tracks: emptyTracks(),
        scoreEvents: { ...EMPTY_SCORE_EVENTS },
        noteRouting: emptyNoteRoutingState(),
      },
      transaction: createEditTransaction({
        id: idFactory.nextTransactionId(),
        commands: [command],
      }),
      context,
      registry: createAddRemoveInstrumentRegistry(),
      historyAdapter: adapter,
    });
  }

  it("1. Two Flutes unison eligibility", () => {
    const decision = plan({});
    expect(decision.status).toBe("eligible");
    if (decision.status !== "eligible") return;
    expect(decision.plan.derivedLanes[0]!.kind).toBe("unison");
    expect(decision.plan.planningOnly).toBe(true);
  });

  it("2. Two Oboes compatible rhythm", () => {
    const ob1 = seedInstrument("inst-ob1", "oboe", 10, "woodwinds", ["staff-ob1"]);
    const ob2 = seedInstrument("inst-ob2", "oboe", 20, "woodwinds", ["staff-ob2"]);
    const topology: ScoreTopologySnapshot = {
      instruments: [ob1.instrument, ob2.instrument],
      staves: [...ob1.staves, ...ob2.staves],
      groups: [],
      staffTrackMappings: [],
    };
    const decision = plan({
      topology,
      group: baseGroup({
        id: asCondensingGroupId("cg-oboes"),
        instrumentIds: [asInstrumentId("inst-ob1"), asInstrumentId("inst-ob2")],
      }),
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          note("n-ob1", "inst-ob1", "G5", 0, 1),
          note("n-ob1b", "inst-ob1", "A5", 1, 1),
          note("n-ob2", "inst-ob2", "E5", 0, 1),
          note("n-ob2b", "inst-ob2", "C5", 1, 1),
        ],
      },
    });
    expect(decision.status).toBe("eligible");
    if (decision.status !== "eligible") return;
    expect(decision.plan.derivedLanes[0]!.kind).toBe("sharedRhythmInterval");
  });

  it("3. Two Clarinets with compatible transposition", () => {
    const cl1 = seedInstrument("inst-cl1", "clarinet", 10, "woodwinds", ["staff-cl1"], {
      transposition: BB_CLARINET_TRANSPOSITION,
    });
    const cl2 = seedInstrument("inst-cl2", "clarinet", 20, "woodwinds", ["staff-cl2"], {
      transposition: BB_CLARINET_TRANSPOSITION,
    });
    const topology: ScoreTopologySnapshot = {
      instruments: [cl1.instrument, cl2.instrument],
      staves: [...cl1.staves, ...cl2.staves],
      groups: [],
      staffTrackMappings: [],
    };
    const decision = plan({
      topology,
      group: baseGroup({
        id: asCondensingGroupId("cg-cls"),
        instrumentIds: [asInstrumentId("inst-cl1"), asInstrumentId("inst-cl2")],
      }),
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          note("n-cl1", "inst-cl1", "C5", 0),
          note("n-cl2", "inst-cl2", "C5", 0),
        ],
      },
    });
    expect(decision.status).toBe("eligible");
  });

  it("4. Different transpositions blocked", () => {
    const cl1 = seedInstrument("inst-cl1", "clarinet", 10, "woodwinds", ["staff-cl1"], {
      transposition: BB_CLARINET_TRANSPOSITION,
    });
    const cl2 = seedInstrument("inst-cl2", "clarinet", 20, "woodwinds", ["staff-cl2"], {
      transposition: A_CLARINET_TRANSPOSITION,
    });
    const topology: ScoreTopologySnapshot = {
      instruments: [cl1.instrument, cl2.instrument],
      staves: [...cl1.staves, ...cl2.staves],
      groups: [],
      staffTrackMappings: [],
    };
    const decision = plan({
      topology,
      group: baseGroup({
        id: asCondensingGroupId("cg-cls-mix"),
        instrumentIds: [asInstrumentId("inst-cl1"), asInstrumentId("inst-cl2")],
      }),
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          note("n-cl1", "inst-cl1", "C5", 0),
          note("n-cl2", "inst-cl2", "C5", 0),
        ],
      },
    });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "transpositionMismatch")).toBe(
      true
    );
  });

  it("5. Independent rhythm decision", () => {
    const decision = plan({
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          flNote("n-fl1-a", "inst-fl1", "A5", 0, 1),
          flNote("n-fl1-b", "inst-fl1", "B5", 1, 1),
          flNote("n-fl2-a", "inst-fl2", "C5", 0, 2),
        ],
      },
    });
    expect(decision.status).toBe("eligible");
    if (decision.status !== "eligible") return;
    expect(decision.plan.derivedLanes.every((l) => l.kind === "independentVoices")).toBe(
      true
    );
  });

  it("6. Divisi blocker", () => {
    const topology = woodwindPairTopology();
    topology.divisiStructures = [
      {
        id: asDivisiStructureId("div-fl1"),
        instrumentId: asInstrumentId("inst-fl1"),
        sourceStaffId: asStaffId("staff-fl1"),
        divisionStaffIds: [],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "divisi",
        labels: ["I", "II"],
      },
    ];
    const decision = plan({ topology });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "divisiActive")).toBe(true);
  });

  it("7. Solo blocker", () => {
    const topology = woodwindPairTopology();
    topology.divisiStructures = [
      {
        id: asDivisiStructureId("solo-fl1"),
        instrumentId: asInstrumentId("inst-fl1"),
        sourceStaffId: asStaffId("staff-fl1"),
        divisionStaffIds: [],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "solo",
        labels: ["solo"],
      },
    ];
    const decision = plan({ topology });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "soloActive")).toBe(true);
  });

  it("8. Cue blocker", () => {
    const topology = woodwindPairTopology();
    topology.cueDirectives = [
      {
        id: asCueDirectiveId("cue-1"),
        destinationInstrumentId: asInstrumentId("inst-fl1"),
        destinationStaffId: asStaffId("staff-fl1"),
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
          instrumentId: asInstrumentId("inst-fl2"),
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
          size: "cue",
          stemPolicy: "derived",
          transposeToDestinationWrittenPitch: false,
        },
        sourceDeletionPolicy: "invalidate",
      },
    ];
    const decision = plan({ topology });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "cuePresent")).toBe(true);
  });

  it("9. Instrument-change blocker", () => {
    const topology = woodwindPairTopology();
    topology.instrumentChanges = [
      {
        id: asInstrumentChangeEventId("chg-1"),
        projectInstrumentId: asInstrumentId("inst-fl1"),
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
        fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    ];
    const decision = plan({ topology });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(
      decision.blockers.some((b) => b.code === "instrumentChangePresent")
    ).toBe(true);
  });

  it("10. Dynamic conflict blocker", () => {
    const decision = plan({
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          flNote("n-fl1-a", "inst-fl1", "A5", 0, 1, { dynamic: "p" }),
          flNote("n-fl2-a", "inst-fl2", "A5", 0, 1, { dynamic: "f" }),
        ],
      },
    });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "dynamicConflict")).toBe(true);
  });

  it("11. Articulation conflict blocker", () => {
    const marks = emptyExpressiveMarkState();
    marks.articulations["art-1"] = {
      mark: "articulation",
      id: "art-1" as never,
      instrumentId: asInstrumentId("inst-fl1"),
      voiceId: "v1" as never,
      target: { type: "note", noteId: asNoteId("n-fl1-a") },
      kind: "staccato",
      placement: "above",
      origin: "explicit",
    };
    marks.articulations["art-2"] = {
      mark: "articulation",
      id: "art-2" as never,
      instrumentId: asInstrumentId("inst-fl2"),
      voiceId: "v1" as never,
      target: { type: "note", noteId: asNoteId("n-fl2-a") },
      kind: "tenuto",
      placement: "above",
      origin: "explicit",
    };
    const decision = plan({ expressiveMarks: marks });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(
      decision.blockers.some((b) => b.code === "articulationConflict")
    ).toBe(true);
  });

  it("12. Tie/slur conflict blocker", () => {
    const ties = emptyTieRelationState();
    ties.ties["tie-1"] = {
      relation: "tie",
      id: asTieRelationId("tie-1"),
      instrumentId: asInstrumentId("inst-fl1"),
      voiceId: "v1" as never,
      fromNoteId: asNoteId("n-fl1-a"),
      toNoteId: asNoteId("n-outside"),
      placement: "above",
      origin: "explicit",
    };
    const decision = plan({
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          flNote("n-fl1-a", "inst-fl1", "A5", 0),
          flNote("n-fl2-a", "inst-fl2", "A5", 0),
          note("n-outside", "oboe", "A5", 1),
        ],
      },
      ties,
    });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "tieSlurConflict")).toBe(true);

    const slurs = emptySlurRelationState();
    slurs.slurs["slur-1"] = {
      relation: "slur",
      id: asSlurRelationId("slur-1"),
      instrumentId: asInstrumentId("inst-fl1"),
      voiceId: "v1" as never,
      startNoteId: asNoteId("n-fl1-a"),
      endNoteId: asNoteId("n-outside"),
      placement: "above",
      origin: "explicit",
    };
    const slurDecision = plan({
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          flNote("n-fl1-a", "inst-fl1", "A5", 0),
          flNote("n-fl2-a", "inst-fl2", "A5", 0),
          note("n-outside", "oboe", "A5", 1),
        ],
      },
      slurs,
    });
    expect(slurDecision.status).toBe("blocked");
  });

  it("13. Same-family validation", () => {
    const fl = seedInstrument("inst-fl1", "flute", 10, "woodwinds", ["staff-fl1"]);
    const hn = seedInstrument("inst-hn1", "horn", 20, "brass", ["staff-hn1"], {
      transposition: HORN_IN_F_TRANSPOSITION,
    });
    const topology: ScoreTopologySnapshot = {
      instruments: [fl.instrument, hn.instrument],
      staves: [...fl.staves, ...hn.staves],
      groups: [],
      staffTrackMappings: [],
    };
    const decision = plan({
      topology,
      group: baseGroup({
        instrumentIds: [asInstrumentId("inst-fl1"), asInstrumentId("inst-hn1")],
        family: "woodwinds",
      }),
      tracks: {
        ...emptyTracks(),
        woodwinds: [flNote("n-fl1-a", "inst-fl1", "A5", 0)],
        brass: [note("n-hn1-a", "inst-hn1", "A4", 0)],
      },
    });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "familyMismatch")).toBe(true);
  });

  it("14. Non-contiguous instrument order policy", () => {
    const fl1 = seedInstrument("inst-fl1", "flute", 10, "woodwinds", ["staff-fl1"]);
    const ob = seedInstrument("inst-ob", "oboe", 15, "woodwinds", ["staff-ob"]);
    const fl2 = seedInstrument("inst-fl2", "flute", 20, "woodwinds", ["staff-fl2"]);
    const topology: ScoreTopologySnapshot = {
      instruments: [fl1.instrument, ob.instrument, fl2.instrument],
      staves: [...fl1.staves, ...ob.staves, ...fl2.staves],
      groups: [],
      staffTrackMappings: [],
    };
    const decision = plan({
      topology,
      group: baseGroup({
        policy: { mode: "conservative", allowNonContiguousOrder: false },
      }),
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          flNote("n-fl1-a", "inst-fl1", "A5", 0),
          flNote("n-fl2-a", "inst-fl2", "A5", 0),
        ],
      },
    });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "nonContiguousOrder")).toBe(
      true
    );
  });

  it("15. Manual group only", () => {
    const decision = plan({
      group: baseGroup({ policy: { mode: "manualGroupOnly" } }),
      explicitManualGroup: false,
    });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "manualGroupOnly")).toBe(true);

    const allowed = plan({
      group: baseGroup({ policy: { mode: "manualGroupOnly" } }),
      explicitManualGroup: true,
    });
    expect(allowed.status).toBe("eligible");
  });

  it("16. Disabled policy", () => {
    const decision = plan({
      group: baseGroup({ policy: { mode: "disabled" } }),
    });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "policyDisabled")).toBe(true);
  });

  it("17. Derived labels", () => {
    const decision = plan({
      group: baseGroup({ labelPolicy: { style: "a2" } }),
    });
    expect(decision.status).toBe("eligible");
    if (decision.status !== "eligible") return;
    expect(decision.plan.labels[0]!.text).toBe("a2");
  });

  it("18. Source note ID references", () => {
    const decision = plan({});
    expect(decision.status).toBe("eligible");
    if (decision.status !== "eligible") return;
    const ids = decision.plan.derivedLanes.flatMap((l) => l.sourceNoteIds);
    expect(ids).toContain("n-fl1-a");
    expect(ids).toContain("n-fl2-a");
  });

  it("19. No canonical note creation", () => {
    const tracks = {
      ...emptyTracks(),
      woodwinds: [
        flNote("n-fl1-a", "inst-fl1", "A5", 0),
        flNote("n-fl2-a", "inst-fl2", "A5", 0),
      ],
    };
    const before = JSON.stringify(tracks);
    const decision = plan({ tracks });
    expect(decision.status).toBe("eligible");
    if (decision.status !== "eligible") return;
    expect(decision.plan.noCanonicalNoteCreation).toBe(true);
    expect(JSON.stringify(tracks)).toBe(before);
    expect(tracks.woodwinds).toHaveLength(2);
  });

  it("20. No source mutation", () => {
    const topology = woodwindPairTopology();
    const before = JSON.stringify(topology);
    plan({ topology });
    expect(JSON.stringify(topology)).toBe(before);
  });

  it("21. Deterministic planning", () => {
    const a = plan({});
    const b = plan({});
    expect(condensingDecisionFingerprint(a)).toBe(
      condensingDecisionFingerprint(b)
    );
  });

  it("22. Save/load group definitions", () => {
    const created = runCreateGroup({
      id: asCondensingGroupId("cg-persist"),
      instrumentIds: [asInstrumentId("inst-fl1"), asInstrumentId("inst-fl2")],
      family: "woodwinds",
      policy: { mode: "conservative" },
      labelPolicy: { style: "playerNumbers" },
    });
    expect(created.status).toBe("applied");
    const groups = listCondensingGroups(created.state.scoreTopology!);
    expect(groups).toHaveLength(1);
    const serialized = JSON.stringify({ condensingGroups: groups });
    const loaded = JSON.parse(serialized) as {
      condensingGroups: CondensingGroup[];
    };
    expect(String(loaded.condensingGroups[0]!.id)).toBe("cg-persist");
    expect(loaded.condensingGroups[0]!.instrumentIds).toHaveLength(2);
  });

  it("23. Migration idempotence", () => {
    const once = migrateTopology({ condensingGroups: undefined } as never);
    const twice = migrateTopology(once);
    expect(twice.condensingGroups).toEqual([]);
    expect(twice.condensingGroups).toEqual(once.condensingGroups);
  });

  it("24. No condensed renderer substitution", () => {
    const root = join(process.cwd(), "src/lib/instrumentTopology");
    for (const file of [
      "condensingTypes.ts",
      "planCondensingEligibility.ts",
      "planCondensingGroup.ts",
      "condensingGroupCommands.ts",
    ]) {
      const src = readFileSync(join(root, file), "utf8");
      expect(src).not.toMatch(
        /condensedRenderer|replaceFullScoreWithCondensed|mergeCanonicalNotes/i
      );
    }
    const decision = plan({ layoutEnabled: false });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(
      decision.blockers.some((b) => b.code === "layoutProfileDisabled")
    ).toBe(true);
  });
});
