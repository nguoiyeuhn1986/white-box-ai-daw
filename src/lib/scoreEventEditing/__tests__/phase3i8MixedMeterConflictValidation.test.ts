/**
 * Phase 3I.8 — Mixed meter, constrained polymeter, score-event conflict validation.
 * No divergent staff-local measure grids. No Phase 3I.9.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  asEditRevision,
  asEditTransactionId,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  executeEditTransactionWithHistory,
  isFullScoreSurfaceMutationAllowed,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asScoreEventId,
  asStaffId,
  type ClefType,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { measureDurationFromTimeSignature } from "@/lib/orchestralScore/position/measureDuration";
import {
  asCanonicalInstrumentId,
  asInstrumentChangeEventId,
} from "@/lib/instrumentTopology";
import type { InstrumentChangeEvent } from "@/lib/instrumentTopology/doublingChangeTypes";
import {
  SET_STAFF_METER_CONTEXTS_V1,
  REMOVE_STAFF_METER_CONTEXT_V1,
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_DIAGNOSTIC_CODES,
  analyzeScoreEventConflicts,
  createStaffMeterContextRegistry,
  explicitBeamPrecedencePolicy,
  planSetStaffMeterContexts,
  resolveCoincidentEventPrecedence,
  staffMarkFitsMeasureDuration,
  validateMixedMeterSequence,
  validateStaffMeterCompatibility,
  validateTupletAcrossMixedMeter,
  type SetStaffMeterContextsPayloadV1,
} from "@/lib/scoreEventEditing";
import { planSplitMeasure } from "@/lib/structuralEditing";

const MODULE_ROOT = join(process.cwd(), "src/lib/scoreEventEditing");
const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const INST_FL = asInstrumentId("inst-fl");
const INST_PNO = asInstrumentId("inst-piano");
const STAFF_FL = asStaffId("staff-fl");
const STAFF_PNO = asStaffId("staff-pno-upper");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readConflictSources(): string[] {
  return [
    "mixedMeterValidation.ts",
    "staffMeterContextValidation.ts",
    "scoreEventConflictAnalysis.ts",
    "planStaffMeterContext.ts",
    "applyStaffMeterContextPlans.ts",
    "staffMeterContextCommands.ts",
  ].map((f) => join(MODULE_ROOT, f));
}

function staff(
  id: string,
  instrumentId: string,
  staffIndex: number,
  defaultClef: ClefType
): StaffDefinition {
  return {
    id: asStaffId(id),
    instrumentId: asInstrumentId(instrumentId),
    staffIndex,
    defaultClef,
    visible: true,
    showEmptyStaff: true,
  };
}

function instrument(
  id: string,
  templateKey: string,
  family: InstrumentDefinition["family"],
  scoreOrder: number,
  clefs: ClefType[]
): InstrumentDefinition {
  return {
    id: asInstrumentId(id),
    templateKey,
    displayName: templateKey,
    shortName: templateKey.slice(0, 3),
    family,
    scoreOrder,
    staffTemplates: clefs.map((defaultClef, staffIndex) => ({
      staffIndex,
      defaultClef,
      role: "main" as const,
    })),
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible: true,
    legacyTrackId: templateKey,
  };
}

function baseTopology() {
  return {
    instruments: [
      instrument("inst-fl", "flute", "woodwinds", 5, ["treble"]),
      instrument("inst-piano", "piano", "keyboard", 10, ["treble", "bass"]),
    ],
    staves: [
      staff("staff-fl", "inst-fl", 0, "treble"),
      staff("staff-pno-upper", "inst-piano", 0, "treble"),
      staff("staff-pno-lower", "inst-piano", 1, "bass"),
    ],
    groups: [],
    staffTrackMappings: [],
    instrumentChanges: [] as InstrumentChangeEvent[],
  };
}

function baseTimeline(opts?: {
  meters?: Array<{ numerator: number; denominator: number }>;
  pickupOnM0?: boolean;
}) {
  const meters = opts?.meters ?? [
    { numerator: 4, denominator: 4 },
    { numerator: 4, denominator: 4 },
    { numerator: 4, denominator: 4 },
  ];
  return {
    measures: [
      {
        id: M0,
        order: 0,
        implicit: opts?.pickupOnM0 === true,
        timeSignature: meters[0]!,
      },
      {
        id: M1,
        order: 1,
        implicit: false,
        timeSignature: meters[1]!,
      },
      {
        id: M2,
        order: 2,
        implicit: false,
        timeSignature: meters[2]!,
      },
    ],
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    timeline: baseTimeline(),
    scoreTopology: baseTopology(),
    tracks: emptyTracks(),
    scoreEvents: {
      ...EMPTY_SCORE_EVENTS,
      staffMeterContextEvents: [],
    },
    ...overrides,
  };
}

function runCommand(
  state: CommandBusHistoryState,
  type: string,
  payload: unknown,
  adapter: EditHistoryAdapter
) {
  const revision = Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3i8",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type,
    version: SCORE_EVENT_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision: asEditRevision(revision),
  });
  const tx = createEditTransaction({
    id: asEditTransactionId(`tx-${type}-${revision}`),
    commands: [command],
  });
  const context = createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory,
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: tx,
    context,
    registry: createStaffMeterContextRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3I.8 — Mixed meter and event conflict validation", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. 4/4 → 3/4 → 5/8", () => {
    const result = validateMixedMeterSequence([
      { measureId: M0, meter: { numerator: 4, denominator: 4 } },
      { measureId: M1, meter: { numerator: 3, denominator: 4 } },
      { measureId: M2, meter: { numerator: 5, denominator: 8 } },
    ]);
    expect(result.ok).toBe(true);
    expect(result.durations).toEqual([
      { numerator: 1, denominator: 1 },
      { numerator: 3, denominator: 4 },
      { numerator: 5, denominator: 8 },
    ]);
  });

  it("2. 6/8 → 3/4", () => {
    const result = validateMixedMeterSequence([
      { measureId: M0, meter: { numerator: 6, denominator: 8 } },
      { measureId: M1, meter: { numerator: 3, denominator: 4 } },
    ]);
    expect(result.ok).toBe(true);
    expect(result.durations[0]).toEqual(result.durations[1]);
  });

  it("3. Additive 7/8 grouping", () => {
    const result = validateMixedMeterSequence([
      {
        measureId: M0,
        meter: {
          numerator: 7,
          denominator: 8,
          additiveGrouping: [2, 2, 3],
        },
      },
    ]);
    expect(result.ok).toBe(true);
    const bad = validateMixedMeterSequence([
      {
        measureId: M0,
        meter: {
          numerator: 7,
          denominator: 8,
          additiveGrouping: [3, 3],
        },
      },
    ]);
    expect(bad.ok).toBe(false);
  });

  it("4. Pickup → regular meter", () => {
    const result = validateMixedMeterSequence([
      {
        measureId: M0,
        meter: { numerator: 4, denominator: 4 },
        implicitPickup: true,
        pickupDuration: { numerator: 1, denominator: 4 },
      },
      { measureId: M1, meter: { numerator: 4, denominator: 4 } },
    ]);
    expect(result.ok).toBe(true);
    expect(result.durations[0]).toEqual({ numerator: 1, denominator: 4 });
    expect(result.durations[1]).toEqual({ numerator: 1, denominator: 1 });
  });

  it("5. Mixed meter through split/join", () => {
    const state = makeState({
      timeline: baseTimeline({
        meters: [
          { numerator: 4, denominator: 4 },
          { numerator: 3, denominator: 4 },
          { numerator: 5, denominator: 8 },
        ],
      }),
    });
    const planned = planSplitMeasure({
      state,
      command: {
        payload: {
          measureId: M1,
          splitPosition: { numerator: 1, denominator: 4 },
          meterPolicy: "deriveValidMeters",
        },
        expectedRevision: 0,
      },
      context: {
        idFactory: createSequentialEditingIdFactory({
          prefix: "split",
          start: 1,
        }),
        currentRevision: 0,
      },
    });
    expect(planned.ok).toBe(true);
    const seq = validateMixedMeterSequence([
      { measureId: M0, meter: { numerator: 4, denominator: 4 } },
      { measureId: M1, meter: { numerator: 3, denominator: 4 } },
      { measureId: M2, meter: { numerator: 5, denominator: 8 } },
    ]);
    expect(seq.ok).toBe(true);
  });

  it("6. Compatible 3/4 staff display over global 6/8 duration", () => {
    const result = validateStaffMeterCompatibility({
      measureId: M0,
      instrumentId: INST_FL,
      staffId: STAFF_FL,
      globalMeter: { numerator: 6, denominator: 8 },
      displayedMeter: { numerator: 3, denominator: 4 },
      durationCompatibility: "mustEqualGlobalMeasure",
    });
    expect(result.ok).toBe(true);
    expect(result.noteRemappingRequired).toBe(false);
  });

  it("7. Compatible beat-grouping overlay", () => {
    const result = validateStaffMeterCompatibility({
      measureId: M0,
      instrumentId: INST_FL,
      staffId: STAFF_FL,
      globalMeter: { numerator: 6, denominator: 8 },
      displayedMeter: { numerator: 6, denominator: 8 },
      beatGrouping: [3, 3],
      durationCompatibility: "displayGroupingOnly",
    });
    expect(result.ok).toBe(true);
  });

  it("8. Incompatible local duration rejection", () => {
    const result = validateStaffMeterCompatibility({
      measureId: M0,
      instrumentId: INST_FL,
      staffId: STAFF_FL,
      globalMeter: { numerator: 3, denominator: 4 },
      displayedMeter: { numerator: 2, denominator: 4 },
      durationCompatibility: "mustEqualGlobalMeasure",
    });
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_DURATION_MISMATCH
      )
    ).toBe(true);
  });

  it("9. Independent measure-grid request rejected", () => {
    const result = validateStaffMeterCompatibility({
      measureId: M0,
      instrumentId: INST_FL,
      staffId: STAFF_FL,
      globalMeter: { numerator: 4, denominator: 4 },
      displayedMeter: { numerator: 4, denominator: 4 },
      durationCompatibility: "mustEqualGlobalMeasure",
      requestIndependentMeasureGrid: true,
    });
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_TOPOLOGY_DIVERGENCE_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("10. No staff-local MeasureId collection", () => {
    const result = validateStaffMeterCompatibility({
      measureId: M0,
      instrumentId: INST_FL,
      staffId: STAFF_FL,
      globalMeter: { numerator: 4, denominator: 4 },
      displayedMeter: { numerator: 4, denominator: 4 },
      durationCompatibility: "mustEqualGlobalMeasure",
      staffLocalMeasureIds: [asMeasureId("staff-local-m0")],
    });
    expect(result.ok).toBe(false);
    expect(result.noStaffLocalMeasureIdCollection).toBe(true);
  });

  it("11. Explicit beam precedence", () => {
    const policy = explicitBeamPrecedencePolicy();
    expect(policy.explicitBeamAuthoritative).toBe(true);
    expect(policy.autoBeamRecalculates).toBe(true);
  });

  it("12. Tuplet validity across mixed meter", () => {
    const ok = validateTupletAcrossMixedMeter({
      tupletSpan: { numerator: 1, denominator: 2 },
      measureDuration: { numerator: 3, denominator: 4 },
    });
    expect(ok.ok).toBe(true);
    const bad = validateTupletAcrossMixedMeter({
      tupletSpan: { numerator: 1, denominator: 1 },
      measureDuration: { numerator: 3, denominator: 4 },
    });
    expect(bad.ok).toBe(false);
  });

  it("13. Staff mark duration validation", () => {
    const duration = measureDurationFromTimeSignature({
      numerator: 3,
      denominator: 4,
    });
    expect(
      staffMarkFitsMeasureDuration({
        markOffset: { numerator: 1, denominator: 2 },
        measureDuration: duration,
      })
    ).toBe(true);
    expect(
      staffMarkFitsMeasureDuration({
        markOffset: { numerator: 3, denominator: 4 },
        measureDuration: duration,
      })
    ).toBe(false);
  });

  it("14. Explicit clef vs instrument-change default", () => {
    const change: InstrumentChangeEvent = {
      id: asInstrumentChangeEventId("chg-1"),
      projectInstrumentId: INST_FL,
      fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
      toRegistryInstrumentId: asCanonicalInstrumentId("bassoon"),
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
    };
    const report = analyzeScoreEventConflicts({
      scoreEvents: { ...EMPTY_SCORE_EVENTS },
      instrumentChanges: [change],
      explicitClefsAt: [{ staffId: STAFF_FL, measureId: M1, beat: 0 }],
    });
    expect(report.ok).toBe(true);
    const prec = report.precedence.find((p) => !p.ambiguous);
    expect(prec && !prec.ambiguous && prec.winner).toBe("explicitStaffClef");
  });

  it("15. Concert key vs derived written key", () => {
    const report = analyzeScoreEventConflicts({
      scoreEvents: { ...EMPTY_SCORE_EVENTS },
      concertKey: {
        id: "k1",
        position: { measureId: "m0", beat: 0 },
        key: "C",
        mode: "major",
        fifths: 0,
      },
      writtenKeyTemplateKey: "clarinet",
    });
    expect(report.ok).toBe(true);
    const prec = report.precedence.find((p) => !p.ambiguous);
    expect(prec && !prec.ambiguous && prec.winner).toBe("explicitConcertKey");
  });

  it("16. Text tempo plus numeric tempo precedence", () => {
    const report = analyzeScoreEventConflicts({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        tempoEvents: [
          {
            id: "t-text",
            position: { measureId: "m0", beat: 0 },
            text: "Allegro",
          },
          {
            id: "t-bpm",
            position: { measureId: "m0", beat: 0 },
            bpm: 132,
            beatUnit: "quarter",
          },
        ],
      },
    });
    expect(report.ok).toBe(true);
    const prec = resolveCoincidentEventPrecedence({
      roles: ["numericTempoBpm", "textOnlyTempo"],
    });
    expect(prec.ambiguous).toBe(false);
    if (!prec.ambiguous) expect(prec.winner).toBe("numericTempoBpm");
  });

  it("17. Tempo transition overlap rejection", () => {
    const report = analyzeScoreEventConflicts({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        tempoTransitionEvents: [
          {
            id: "tr1",
            start: { measureId: "m0", beat: 0 },
            end: { measureId: "m1", beat: 2 },
            kind: "accelerando",
          },
          {
            id: "tr2",
            start: { measureId: "m1", beat: 0 },
            end: { measureId: "m2", beat: 0 },
            kind: "ritardando",
          },
        ],
      },
    });
    expect(report.ok).toBe(false);
    expect(
      report.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.TEMPO_TRANSITION_OVERLAP
      )
    ).toBe(true);
  });

  it("18. Duplicate rehearsal mark conflict", () => {
    const report = analyzeScoreEventConflicts({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        rehearsalMarkEvents: [
          {
            id: "r1",
            position: { measureId: "m1", beat: 0 },
            label: "A",
          },
          {
            id: "r2",
            position: { measureId: "m1", beat: 0 },
            label: "B",
          },
        ],
      },
    });
    expect(report.ok).toBe(false);
    expect(
      report.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_COINCIDENT_CONFLICT
      )
    ).toBe(true);
  });

  it("19. Navigation target validation", () => {
    const report = analyzeScoreEventConflicts({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        navigationMarkEvents: [
          {
            id: "nav1",
            position: { measureId: "m0", beat: 0 },
            kind: "dalSegno",
            targetEventId: "missing-segno",
          },
        ],
      },
    });
    expect(report.ok).toBe(false);
    expect(
      report.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.NAVIGATION_TARGET_UNRESOLVED
      )
    ).toBe(true);
  });

  it("20. Annotation scope coexistence", () => {
    const report = analyzeScoreEventConflicts({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        annotationEvents: [
          {
            id: "a1",
            position: { measureId: "m0", beat: 0 },
            text: "tutti",
            category: "systemText",
            scopeType: "global",
          },
          {
            id: "a2",
            position: { measureId: "m0", beat: 0 },
            text: "muted",
            category: "instrumentInstruction",
            scopeType: "instrument",
            instrumentId: "inst-fl",
          },
        ],
      },
    });
    expect(report.ok).toBe(true);
    const prec = report.precedence.find(
      (p) => !p.ambiguous && p.winner === "globalAnnotation"
    );
    expect(prec).toBeDefined();
  });

  it("21. One invalid staff rolls back batch", () => {
    const state = makeState({
      timeline: baseTimeline({
        meters: [
          { numerator: 6, denominator: 8 },
          { numerator: 6, denominator: 8 },
          { numerator: 6, denominator: 8 },
        ],
      }),
    });
    const result = runCommand(
      state,
      SET_STAFF_METER_CONTEXTS_V1,
      {
        entries: [
          {
            measureId: M0,
            position: { numerator: 0, denominator: 1 },
            instrumentId: INST_FL,
            staffId: STAFF_FL,
            displayedMeter: { numerator: 3, denominator: 4 },
            durationCompatibility: "mustEqualGlobalMeasure",
          },
          {
            measureId: M0,
            position: { numerator: 0, denominator: 1 },
            instrumentId: INST_PNO,
            staffId: STAFF_PNO,
            displayedMeter: { numerator: 2, denominator: 4 },
            durationCompatibility: "mustEqualGlobalMeasure",
          },
        ],
      } satisfies SetStaffMeterContextsPayloadV1,
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(result.state.scoreEvents.staffMeterContextEvents ?? []).toHaveLength(
      0
    );
    expect(Number(result.state.editRevision)).toBe(0);
  });

  it("22. One transaction/history/revision", () => {
    const state = makeState({
      timeline: baseTimeline({
        meters: [
          { numerator: 6, denominator: 8 },
          { numerator: 6, denominator: 8 },
          { numerator: 6, denominator: 8 },
        ],
      }),
    });
    const result = runCommand(
      state,
      SET_STAFF_METER_CONTEXTS_V1,
      {
        entries: [
          {
            measureId: M0,
            position: { numerator: 0, denominator: 1 },
            instrumentId: INST_FL,
            staffId: STAFF_FL,
            displayedMeter: { numerator: 3, denominator: 4 },
          },
        ],
      } satisfies SetStaffMeterContextsPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("23. Undo/Redo exact IDs", () => {
    const state = makeState({
      timeline: baseTimeline({
        meters: [
          { numerator: 6, denominator: 8 },
          { numerator: 6, denominator: 8 },
          { numerator: 6, denominator: 8 },
        ],
      }),
    });
    const applied = runCommand(
      state,
      SET_STAFF_METER_CONTEXTS_V1,
      {
        entries: [
          {
            measureId: M1,
            position: { numerator: 0, denominator: 1 },
            instrumentId: INST_FL,
            staffId: STAFF_FL,
            displayedMeter: { numerator: 3, denominator: 4 },
            beatGrouping: [1, 1, 1],
          },
        ],
      } satisfies SetStaffMeterContextsPayloadV1,
      adapter
    );
    expect(applied.status).toBe("applied");
    const eventId = applied.state.scoreEvents.staffMeterContextEvents![0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreEvents.staffMeterContextEvents ?? []).toHaveLength(
      0
    );
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.scoreEvents.staffMeterContextEvents![0]!.id).toBe(
      eventId
    );
  });

  it("24. Full Score/Current Part context equivalence", () => {
    const result = runCommand(
      makeState({
        timeline: baseTimeline({
          meters: [
            { numerator: 6, denominator: 8 },
            { numerator: 6, denominator: 8 },
            { numerator: 6, denominator: 8 },
          ],
        }),
      }),
      SET_STAFF_METER_CONTEXTS_V1,
      {
        entries: [
          {
            measureId: M0,
            position: { numerator: 0, denominator: 1 },
            instrumentId: INST_FL,
            staffId: STAFF_FL,
            displayedMeter: { numerator: 3, denominator: 4 },
          },
        ],
      } satisfies SetStaffMeterContextsPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.staffMeterContextEvents).toHaveLength(1);
    // Phase 3I.9 Full Score surface activation allowlists staff-meter commands.
    expect(isFullScoreSurfaceMutationAllowed(SET_STAFF_METER_CONTEXTS_V1)).toBe(
      true
    );
  });

  it("25. Save/load", () => {
    const applied = runCommand(
      makeState({
        timeline: baseTimeline({
          meters: [
            { numerator: 6, denominator: 8 },
            { numerator: 6, denominator: 8 },
            { numerator: 6, denominator: 8 },
          ],
        }),
      }),
      SET_STAFF_METER_CONTEXTS_V1,
      {
        entries: [
          {
            measureId: M0,
            position: { numerator: 0, denominator: 1 },
            instrumentId: INST_FL,
            staffId: STAFF_FL,
            displayedMeter: { numerator: 3, denominator: 4 },
            durationCompatibility: "mustEqualGlobalMeasure",
          },
        ],
      } satisfies SetStaffMeterContextsPayloadV1,
      adapter
    );
    const serialized = JSON.stringify(applied.state.scoreEvents);
    const loaded = JSON.parse(serialized) as typeof applied.state.scoreEvents;
    expect(loaded.staffMeterContextEvents![0]?.displayedMeter).toEqual({
      numerator: 3,
      denominator: 4,
    });
    expect(loaded.staffMeterContextEvents![0]?.staffId).toBe("staff-fl");
  });

  it("26. No playback timeline divergence", () => {
    for (const file of readConflictSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/midi|Tone\.|AudioContext|playbackEngine/i);
      expect(src).not.toMatch(/leastCommonMultiple|lcmMeasure|asyncPolymeter/i);
      expect(src).not.toMatch(/from\s+["']react["']/);
      expect(src).not.toMatch(/zustand|useMusicStore/);
    }
    const planned = planSetStaffMeterContexts({
      state: makeState({
        timeline: baseTimeline({
          meters: [
            { numerator: 6, denominator: 8 },
            { numerator: 6, denominator: 8 },
            { numerator: 6, denominator: 8 },
          ],
        }),
      }),
      payload: {
        entries: [
          {
            measureId: M0,
            position: { numerator: 0, denominator: 1 },
            instrumentId: INST_FL,
            staffId: STAFF_FL,
            displayedMeter: { numerator: 3, denominator: 4 },
          },
        ],
      },
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "pb", start: 1 }),
    });
    expect(planned.details!.noDivergentPlaybackTimeline).toBe(true);
  });

  it("27. No duplicate canonical event timeline", () => {
    const report = analyzeScoreEventConflicts({
      scoreEvents: { ...EMPTY_SCORE_EVENTS },
      mixedMeterSteps: [
        { measureId: M0, meter: { numerator: 4, denominator: 4 } },
        { measureId: M1, meter: { numerator: 3, denominator: 4 } },
      ],
    });
    expect(report.noDuplicateCanonicalEventTimeline).toBe(true);
    expect(report.noStaffLocalMeasureIdCollection).toBe(true);
    expect(report.noDivergentPlaybackTimeline).toBe(true);

    // Remove path also keeps single timeline
    const withCtx = runCommand(
      makeState({
        timeline: baseTimeline({
          meters: [
            { numerator: 6, denominator: 8 },
            { numerator: 6, denominator: 8 },
            { numerator: 6, denominator: 8 },
          ],
        }),
      }),
      SET_STAFF_METER_CONTEXTS_V1,
      {
        entries: [
          {
            measureId: M0,
            position: { numerator: 0, denominator: 1 },
            instrumentId: INST_FL,
            staffId: STAFF_FL,
            displayedMeter: { numerator: 3, denominator: 4 },
          },
        ],
      } satisfies SetStaffMeterContextsPayloadV1,
      adapter
    );
    const eventId = asScoreEventId(
      withCtx.state.scoreEvents.staffMeterContextEvents![0]!.id
    );
    const removed = runCommand(
      withCtx.state,
      REMOVE_STAFF_METER_CONTEXT_V1,
      { eventId },
      adapter
    );
    expect(removed.status).toBe("applied");
    expect(removed.state.scoreEvents.staffMeterContextEvents ?? []).toHaveLength(
      0
    );
  });
});
