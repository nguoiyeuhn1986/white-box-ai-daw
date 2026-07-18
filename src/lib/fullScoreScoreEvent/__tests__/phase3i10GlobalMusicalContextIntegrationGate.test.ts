/**
 * Phase 3I.10 — Global musical context integration gate.
 * End-to-end validation of Phase 3I canonical score-event editing.
 * No new product features.
 */
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  deriveEditInvalidationPlan,
  executeEditTransactionWithHistory,
  DISABLED_EDIT_COMMAND_SOURCES,
  FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST,
  FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST,
  FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST,
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST,
  FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
  FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST,
  FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST,
  FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  setCurrentPartPilotEditRevision,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { resetFullScoreScoreEventRegistryForTests } from "@/lib/editing/commandBus/fullScoreScoreEventAdapter";
import {
  assertFullScoreAllowlistMatchesSlices,
} from "@/lib/fullScoreMarkEditing/allowlist";
import { createNote, emptyTracks, type Note } from "@/types/music";
import { asMeasureId, asInstrumentId, asStaffId } from "@/types/orchestralScore";
import type { ClefType, InstrumentDefinition, StaffDefinition } from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyExpressiveMarkState, type ExpressionTextId, type ExpressionTextMark } from "@/types/expressiveMarks";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { asCanonicalInstrumentId, asInstrumentChangeEventId } from "@/lib/instrumentTopology";
import type { InstrumentChangeEvent } from "@/lib/instrumentTopology/doublingChangeTypes";
import {
  ADD_CLEF_CHANGE_V1,
  ADD_NAVIGATION_MARK_V1,
  ADD_REHEARSAL_MARK_V1,
  ADD_SCORE_ANNOTATION_V1,
  CREATE_TEMPO_TRANSITION_V1,
  SCORE_EVENT_COMMAND_TYPES,
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_DIAGNOSTIC_CODES,
  SET_KEY_SIGNATURE_V1,
  SET_STAFF_METER_CONTEXTS_V1,
  SET_TEMPO_MARK_V1,
  SET_TIME_SIGNATURE_V1,
  SET_TONALITY_CONTEXT_V1,
  analyzeScoreEventConflicts,
  annotationVisibleInCurrentPart,
  createScoreEventEditingRegistry,
  deriveBarNumbers,
  deriveRehearsalDisplayLabels,
  effectiveClefForStaffAt,
  explicitBeamPrecedencePolicy,
  planAddClefChange,
  planAddNavigationMark,
  planCreateTempoTransition,
  planKeySignatureChange,
  planTimeSignatureChange,
  resolveActiveInstrumentAt,
  resolveCoincidentEventPrecedence,
  resolveEffectiveMeterAt,
  resolveWrittenKeyForTemplate,
  resolveWrittenKeyFromConcert,
  BB_CLARINET_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  setTimeSignaturePickupOverridesForTests,
  validateCanonicalMeter,
  validateEventScope,
  validateMixedMeterSequence,
  validateScoreEventAnchor,
  validateStaffMeterCompatibility,
  type AddClefChangePayloadV1,
  type AddNavigationMarkPayloadV1,
  type AddRehearsalMarkPayloadV1,
  type AddScoreAnnotationPayloadV1,
  type CreateTempoTransitionPayloadV1,
  type SetKeySignaturePayloadV1,
  type SetStaffMeterContextsPayloadV1,
  type SetTempoMarkPayloadV1,
  type SetTimeSignaturePayloadV1,
  type SetTonalityContextPayloadV1,
} from "@/lib/scoreEventEditing";
import {
  assertNoForbiddenPersistedScoreEventArtifacts,
  deriveScoreEventInvalidation,
  isScoreEventMigrationIdempotent,
  isScoreEventTextEntryFocused,
  listFullScoreScoreEventCommands,
  normalizeScoreEventPersistence,
  resolveCurrentPartScoreEventView,
  resolveFullScoreScoreEventCommands,
  shouldRouteFullScoreScoreEventShortcut,
} from "@/lib/fullScoreScoreEvent";

const MODULE_ROOT = join(process.cwd(), "src/lib/scoreEventEditing");
const SURFACE_ROOT = join(process.cwd(), "src/lib/fullScoreScoreEvent");
const MENU_SRC = join(
  process.cwd(),
  "src/components/notation/FullScoreScoreEventMenuSection.tsx"
);

const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");

const INST_FL = asInstrumentId("inst-fl");
const INST_PNO = asInstrumentId("inst-piano");
const INST_VLA = asInstrumentId("inst-vla");
const INST_VC = asInstrumentId("inst-vc");
const INST_PERC = asInstrumentId("inst-perc");
const STAFF_FL = asStaffId("staff-fl");
const STAFF_PNO_UPPER = asStaffId("staff-pno-upper");
const STAFF_PNO_LOWER = asStaffId("staff-pno-lower");
const STAFF_VLA = asStaffId("staff-vla");
const STAFF_VC = asStaffId("staff-vc");
const STAFF_PERC = asStaffId("staff-perc");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string[] {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
}

function readSurfaceSources(): string[] {
  return readdirSync(SURFACE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(SURFACE_ROOT, f));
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
      instrument("inst-vla", "viola", "strings", 30, ["alto"]),
      instrument("inst-vc", "cello", "strings", 40, ["bass"]),
      instrument("inst-perc", "percussion", "percussion", 60, ["percussion"]),
    ],
    staves: [
      staff("staff-fl", "inst-fl", 0, "treble"),
      staff("staff-pno-upper", "inst-piano", 0, "treble"),
      staff("staff-pno-lower", "inst-piano", 1, "bass"),
      staff("staff-vla", "inst-vla", 0, "alto"),
      staff("staff-vc", "inst-vc", 0, "bass"),
      staff("staff-perc", "inst-perc", 0, "percussion"),
    ],
    groups: [],
    staffTrackMappings: [],
    instrumentChanges: [] as InstrumentChangeEvent[],
  };
}

function baseTimeline(opts?: { pickupOnM0?: boolean }) {
  return {
    measures: [
      {
        id: M0,
        order: 0,
        implicit: opts?.pickupOnM0 === true,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: M1,
        order: 1,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: M2,
        order: 2,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
    ],
  };
}

function measureOrder(): Map<string, number> {
  return new Map([
    [String(M0), 0],
    [String(M1), 1],
    [String(M2), 2],
  ]);
}

function noteAt(time: number, id: string, duration = 1): Note {
  return createNote({
    id,
    pitch: "C4",
    duration,
    velocity: 80,
    time,
    instrument: "Violin I",
  });
}

function seedExpressionText(): ExpressionTextMark {
  return {
    mark: "expressionText",
    id: "expr-dolce" as ExpressionTextId,
    anchor: {
      instrumentId: INST_FL,
      staffId: STAFF_FL,
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
    },
    category: "expression",
    text: "dolce",
    placement: "above",
    textStyle: "italic",
    origin: "explicit",
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const expressiveMarks = emptyExpressiveMarkState();
  expressiveMarks.expressionTexts["expr-dolce"] = seedExpressionText();
  return {
    ...empty,
    timeline: baseTimeline(),
    scoreTopology: baseTopology(),
    tracks: emptyTracks(),
    noteRouting: emptyNoteRoutingState(),
    voiceRouting: emptyVoiceRoutingState(),
    scoreEvents: {
      ...EMPTY_SCORE_EVENTS,
      timeSignatureEvents: [
        {
          id: "meter-init",
          position: { measureId: "m0", beat: 0 },
          numerator: 4,
          denominator: 4,
        },
      ],
      keySignatureEvents: [
        {
          id: "key-init",
          position: { measureId: "m0", beat: 0 },
          key: "C",
          mode: "major",
          fifths: 0,
        },
      ],
      tempoEvents: [
        {
          id: "tempo-init",
          position: { measureId: "m0", beat: 0 },
          bpm: 120,
        },
      ],
    },
    tuplets: emptyTupletGroupState(),
    beamOverrides: emptyBeamOverrideState(),
    expressiveMarks,
    ...overrides,
  };
}

function setPayload(
  partial: Partial<SetTimeSignaturePayloadV1> &
    Pick<SetTimeSignaturePayloadV1, "measureId" | "meter">
): SetTimeSignaturePayloadV1 {
  return {
    position: { numerator: 0, denominator: 1 },
    contentPolicy: "requireFit",
    followingContextPolicy: "untilNextEvent",
    scope: { type: "global" },
    ...partial,
  };
}

function keyPayload(
  partial: Partial<SetKeySignaturePayloadV1> &
    Pick<SetKeySignaturePayloadV1, "key" | "mode">
): SetKeySignaturePayloadV1 {
  return {
    measureId: M0,
    position: { numerator: 0, denominator: 1 },
    scope: { type: "global" },
    ...partial,
  };
}

function tempoPayload(
  partial: Partial<SetTempoMarkPayloadV1> = {}
): SetTempoMarkPayloadV1 {
  return {
    measureId: M0,
    position: { numerator: 0, denominator: 1 },
    bpm: 120,
    beatUnit: "quarter",
    ...partial,
  };
}

function clefPayload(
  partial: Partial<AddClefChangePayloadV1> &
    Pick<AddClefChangePayloadV1, "staffId" | "instrumentId" | "clef">
): AddClefChangePayloadV1 {
  return {
    measureId: M0,
    position: { numerator: 0, denominator: 1 },
    ...partial,
  };
}

function addPayload(
  partial: Partial<AddScoreAnnotationPayloadV1> &
    Pick<AddScoreAnnotationPayloadV1, "category" | "scope" | "text">
): AddScoreAnnotationPayloadV1 {
  return {
    measureId: M1,
    position: { numerator: 0, denominator: 1 },
    ...partial,
  };
}

function runCommand(input: {
  state: CommandBusHistoryState;
  type: string;
  payload: unknown;
  adapter: EditHistoryAdapter;
  surface?: "fullScore" | "headless" | "currentPart";
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "sev-i10",
    start: Number(revision) * 100 + 1,
  });
  const context = createEditCommandContext({
    surface: input.surface ?? "fullScore",
    currentRevision: revision,
    readOnly: false,
    idFactory,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: input.type,
    version: SCORE_EVENT_COMMAND_VERSION,
    source: "fullScore",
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
    registry: createScoreEventEditingRegistry(),
    historyAdapter: input.adapter,
  });
}

describe("Phase 3I.10 — global musical context integration gate", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreScoreEventRegistryForTests();
    setTimeSignaturePickupOverridesForTests(undefined);
  });

  afterEach(() => {
    setTimeSignaturePickupOverridesForTests(undefined);
  });

  it("1. One canonical scoreEvents owner", () => {
    const state = makeState();
    expect(state.scoreEvents).toBeDefined();
    expect(state.scoreEvents.tempoEvents).toBeDefined();
    expect(state.scoreEvents.keySignatureEvents).toBeDefined();
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/fullScoreTempoEvents|partKeySignatures|secondScoreEvents/);
    }
  });

  it("2. Stable ScoreEventId", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: tempoPayload({ measureId: M1, bpm: 96 }),
      adapter,
    });
    expect(applied.status).toBe("applied");
    const eventId = applied.state.scoreEvents.tempoEvents.find((e) => e.bpm === 96)!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.scoreEvents.tempoEvents.find((e) => e.bpm === 96)!.id).toBe(eventId);
  });

  it("3. MeasureId + Rational anchors", () => {
    const ok = validateScoreEventAnchor({
      measureId: M1,
      position: { numerator: 1, denominator: 2 },
      availableMeasureIds: [M0, M1, M2],
    });
    expect(ok.ok).toBe(true);
    const bad = validateScoreEventAnchor({
      measureId: asMeasureId("missing"),
      position: { numerator: 0, denominator: 1 },
      availableMeasureIds: [M0, M1, M2],
    });
    expect(bad.ok).toBe(false);
  });

  it("4. Global event scope", () => {
    expect(validateEventScope({ scope: { type: "global" }, family: "tempo" }).ok).toBe(true);
    expect(validateEventScope({ scope: { type: "global" }, family: "keySignature" }).ok).toBe(true);
    expect(validateEventScope({ scope: { type: "global" }, family: "rehearsalMark" }).ok).toBe(true);
  });

  it("5. Staff-local event scope", () => {
    const result = validateEventScope({
      scope: { type: "staff", instrumentId: INST_VLA, staffId: STAFF_VLA },
      family: "clef",
      availableInstrumentIds: [INST_VLA],
      availableStaffIds: [STAFF_VLA],
      staffOwnership: new Map([[String(STAFF_VLA), String(INST_VLA)]]),
    });
    expect(result.ok).toBe(true);
  });

  it("6. Deterministic effective-context resolution", () => {
    const events = [
      {
        id: "meter-init",
        type: "timeSignature" as const,
        scope: "global" as const,
        position: { measureId: M0, offset: { numerator: 0, denominator: 1 } },
        payload: { numerator: 4, denominator: 4 },
      },
      {
        id: "meter-m1",
        type: "timeSignature" as const,
        scope: "global" as const,
        position: { measureId: M1, offset: { numerator: 0, denominator: 1 } },
        payload: { numerator: 3, denominator: 4 },
      },
    ];
    const atM0 = resolveEffectiveMeterAt({
      events: events as never,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    const atM1 = resolveEffectiveMeterAt({
      events: events as never,
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(atM0.value?.numerator).toBe(4);
    expect(atM1.value?.numerator).toBe(3);
  });

  it("7. No event identity based on array index", () => {
    const events = makeState().scoreEvents.tempoEvents;
    const shuffled = [...events].reverse();
    expect(String(shuffled[0]!.id)).not.toBe("0");
    expect(shuffled[0]!.id).toBe(events[events.length - 1]!.id);
  });

  it("8. No parallel Full Score/Current Part timeline", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/parallelTimeline|partScoreEvents|legacyScoreEventStore/);
    }
    const view = resolveCurrentPartScoreEventView({
      scoreEvents: makeState().scoreEvents,
      activeInstrumentId: "inst-fl",
      ownedStaffIds: new Set(["staff-fl"]),
      concertKey: { key: "C", mode: "major", fifths: 0 },
      instrumentTemplateKey: "flute",
    });
    expect(view.noCopiedEventTimeline).toBe(true);
  });

  it("9. Set 4/4", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({ measureId: M1, meter: { numerator: 4, denominator: 4 } }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.timeSignatureEvents.some((e) => e.numerator === 4)).toBe(true);
  });

  it("10. Set 3/4", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.numerator).toBe(3);
  });

  it("11. Set 6/8", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 6, denominator: 8 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.numerator).toBe(6);
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.denominator).toBe(8);
  });

  it("12. Set additive 7/8", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({
        measureId: M1,
        meter: { numerator: 7, denominator: 8, additiveGrouping: [2, 2, 3] },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    const event = result.state.scoreEvents.timeSignatureEvents.find((e) => e.numerator === 7)!;
    expect(event.additiveGrouping).toEqual([2, 2, 3]);
  });

  it("13. Invalid meter rejection", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({ measureId: M0, meter: { numerator: 4, denominator: 5 } }),
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID
      )
    ).toBe(true);
  });

  it("14. requireFit policy", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n0", 1), noteAt(4, "n1", 1)];
    const result = runCommand({
      state: { ...makeState(), tracks },
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "requireFit",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
  });

  it("15. Overflow rejection", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(3, "late", 1)];
    const result = runCommand({
      state: { ...makeState(), tracks },
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "requireFit",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONTENT_OVERFLOW
      )
    ).toBe(true);
  });

  it("16. Reflow inside existing measures", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(3, "cross", 1)];
    const result = runCommand({
      state: { ...makeState(), tracks },
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.find((n) => n.id === "cross")!.time).toBe(3);
  });

  it("17. Exact Rational preservation", () => {
    const planned = planTimeSignatureChange({
      state: makeState(),
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "rat", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.oldDuration).toEqual(
      normalizeRational({ numerator: 4, denominator: 4 })
    );
    expect(planned.details!.newDuration).toEqual(
      normalizeRational({ numerator: 3, denominator: 4 })
    );
  });

  it("18. Pickup duration preservation", () => {
    const pickup = normalizeRational({ numerator: 1, denominator: 4 });
    setTimeSignaturePickupOverridesForTests(new Map([[M0, pickup]]));
    const planned = planTimeSignatureChange({
      state: makeState({ timeline: baseTimeline({ pickupOnM0: true }) }),
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "requireFit",
        followingContextPolicy: "singleMeasureOverride",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "pk", start: 1 }),
      pickupDurations: new Map([[M0, pickup]]),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.pickupPreserved).toBe(true);
  });

  it("19. No measure auto-creation", () => {
    const state = makeState();
    const before = state.timeline!.measures.length;
    const result = runCommand({
      state,
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 6, denominator: 8 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures.length).toBe(before);
  });

  it("20. Courtesy meter derived only", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/courtesyMeterEvents|persistCourtesyMeter|courtesyTimeSignatureEvents/);
    }
    const bundle = normalizeScoreEventPersistence({ scoreEvents: makeState().scoreEvents });
    expect(assertNoForbiddenPersistedScoreEventArtifacts(JSON.stringify(bundle))).toBe(true);
    expect(validateCanonicalMeter({ numerator: 4, denominator: 4 }).ok).toBe(true);
  });

  it("21. Major key", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEY_SIGNATURE_V1,
      payload: keyPayload({ key: "G", mode: "major" }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.key).toBe("G");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.fifths).toBe(1);
  });

  it("22. Minor key", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEY_SIGNATURE_V1,
      payload: keyPayload({ key: "Am", mode: "minor" }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.mode).toBe("minor");
  });

  it("23. Modal context", () => {
    const tonality: SetTonalityContextPayloadV1 = {
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      key: "D",
      mode: "modal",
      churchMode: "dorian",
      scope: { type: "global" },
    };
    const result = runCommand({
      state: makeState(),
      type: SET_TONALITY_CONTEXT_V1,
      payload: tonality,
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.mode).toBe("modal");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.churchMode).toBe("dorian");
  });

  it("24. Keyless/atonal", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEY_SIGNATURE_V1,
      payload: keyPayload({ key: "keyless", mode: "major", keyless: true }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.keyless).toBe(true);
  });

  it("25. Enharmonic spelling policy", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEY_SIGNATURE_V1,
      payload: keyPayload({ key: "Gb", mode: "major", spellingPolicy: "preferSharps" }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.fifths).toBe(6);
  });

  it("26. No note repitch", () => {
    const tracks = emptyTracks();
    tracks.strings = [
      createNote({
        id: "n0",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "Violin I",
      }),
    ];
    const state = { ...makeState(), tracks };
    const before = state.tracks.strings.map((n) => n.pitch);
    const result = runCommand({
      state,
      type: SET_KEY_SIGNATURE_V1,
      payload: keyPayload({ key: "Eb", mode: "major" }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.pitch)).toEqual(before);
  });

  it("27. Bb transposing-part written key", () => {
    const concert = { key: "C", fifths: 0, mode: "major" as const };
    const written = resolveWrittenKeyFromConcert(concert, BB_CLARINET_TRANSPOSITION);
    expect(written.fifths).toBe(2);
    expect(resolveWrittenKeyForTemplate(concert, "clarinet").fifths).toBe(2);
  });

  it("28. Horn written key", () => {
    const concert = { key: "C", fifths: 0, mode: "major" as const };
    const written = resolveWrittenKeyFromConcert(concert, HORN_IN_F_TRANSPOSITION);
    expect(written.fifths).toBe(1);
    expect(resolveWrittenKeyForTemplate(concert, "horn").key).toBe("G");
  });

  it("29. Instrument-change written-key resolution", () => {
    const concert = { key: "C", fifths: 0, mode: "major" as const };
    const instrumentDef: InstrumentDefinition = {
      id: INST_FL,
      templateKey: "flute",
      displayName: "Flute",
      shortName: "Fl.",
      family: "woodwinds",
      scoreOrder: 0,
      staffTemplates: [],
      supportsDivisi: false,
      supportsMultipleVoices: true,
      visible: true,
    };
    const changes: InstrumentChangeEvent[] = [
      {
        id: asInstrumentChangeEventId("chg-1"),
        projectInstrumentId: instrumentDef.id,
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
        toRegistryInstrumentId: asCanonicalInstrumentId("clarinet"),
      },
    ];
    const after = resolveActiveInstrumentAt({
      instrument: instrumentDef,
      changes,
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
      measureOrder: measureOrder(),
    });
    expect(after.value?.registryInstrumentId).toBe("clarinet");
    expect(resolveWrittenKeyForTemplate(concert, after.value!.registryInstrumentId).fifths).toBe(2);
  });

  it("30. No per-part key events", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/perPartKey|partKeySignatureEvents|writtenKeyEvents/);
    }
    const result = runCommand({
      state: makeState(),
      type: SET_KEY_SIGNATURE_V1,
      payload: keyPayload({ key: "D", mode: "major" }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents).toHaveLength(1);
  });

  it("31. Courtesy key signature derived only", () => {
    const planned = planKeySignatureChange({
      state: makeState(),
      payload: keyPayload({ key: "A", mode: "major" }),
      family: "keySignature",
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "ck", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.courtesyDerivedOnly).toBe(true);
  });

  it("32. Text tempo", () => {
    const result = runCommand({
      state: makeState({ scoreEvents: { ...EMPTY_SCORE_EVENTS, tempoEvents: [] } }),
      type: SET_TEMPO_MARK_V1,
      payload: tempoPayload({ bpm: undefined, beatUnit: undefined, text: "Allegro" }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoEvents[0]?.text).toBe("Allegro");
    expect(result.state.scoreEvents.tempoEvents[0]?.bpm).toBeUndefined();
  });

  it("33. BPM tempo", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: tempoPayload({ bpm: 132, beatUnit: "quarter" }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoEvents[0]?.bpm).toBe(132);
  });

  it("34. Dotted beat", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: tempoPayload({ bpm: 72, beatUnit: "quarter", dotted: true }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoEvents[0]?.dotted).toBe(true);
  });

  it("35. Mid-measure mark", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: tempoPayload({
        measureId: M1,
        position: { numerator: 1, denominator: 2 },
        bpm: 96,
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    const event = result.state.scoreEvents.tempoEvents.find((e) => e.bpm === 96)!;
    expect(event.position.measureId).toBe("m1");
  });

  it("36. Accelerando/ritardando transition", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_TEMPO_TRANSITION_V1,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M1, position: { numerator: 0, denominator: 1 } },
        kind: "accelerando",
        startBpm: 80,
        endBpm: 120,
      } satisfies CreateTempoTransitionPayloadV1,
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoTransitionEvents![0]?.kind).toBe("accelerando");
  });

  it("37. Transition conflict rejection", () => {
    const first = runCommand({
      state: makeState(),
      type: CREATE_TEMPO_TRANSITION_V1,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 0, denominator: 1 } },
        kind: "accelerando",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter,
    });
    const second = runCommand({
      state: first.state,
      type: CREATE_TEMPO_TRANSITION_V1,
      payload: {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 1, denominator: 2 } },
        kind: "ritardando",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter,
    });
    expect(second.status).toBe("rejected");
  });

  it("38. No generated intermediate tempo events", () => {
    const beforeCount = makeState().scoreEvents.tempoEvents.length;
    const result = runCommand({
      state: makeState(),
      type: CREATE_TEMPO_TRANSITION_V1,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 0, denominator: 1 } },
        kind: "targetBpm",
        endBpm: 160,
      } satisfies CreateTempoTransitionPayloadV1,
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoEvents).toHaveLength(beforeCount);
    expect(result.state.scoreEvents.tempoTransitionEvents).toHaveLength(1);
  });

  it("39. No playback scheduling (source scan)", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/scheduleTempo|tempoMap|playbackTempo|Tone\.Transport/i);
    }
    const planned = planCreateTempoTransition({
      state: makeState(),
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M1, position: { numerator: 0, denominator: 1 } },
        kind: "accelerando",
      },
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "pb", start: 1 }),
    });
    expect(planned.details!.noPlaybackScheduling).toBe(true);
  });

  it("40. Staff-local clef change", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_CLEF_CHANGE_V1,
      payload: clefPayload({
        instrumentId: INST_FL,
        staffId: STAFF_FL,
        clef: "treble",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]?.staffId).toBe("staff-fl");
  });

  it("41. Mid-measure clef", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_CLEF_CHANGE_V1,
      payload: clefPayload({
        instrumentId: INST_FL,
        staffId: STAFF_FL,
        measureId: M1,
        position: { numerator: 1, denominator: 4 },
        clef: "bass",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]?.position.measureId).toBe("m1");
  });

  it("42. Piano staff independence", () => {
    const upper = runCommand({
      state: makeState(),
      type: ADD_CLEF_CHANGE_V1,
      payload: clefPayload({
        instrumentId: INST_PNO,
        staffId: STAFF_PNO_UPPER,
        clef: "bass",
      }),
      adapter,
    });
    const lower = runCommand({
      state: upper.state,
      type: ADD_CLEF_CHANGE_V1,
      payload: clefPayload({
        instrumentId: INST_PNO,
        staffId: STAFF_PNO_LOWER,
        clef: "treble",
      }),
      adapter,
    });
    expect(lower.status).toBe("applied");
    expect(
      effectiveClefForStaffAt(lower.state.scoreEvents.clefEvents, "staff-pno-upper", 0).clef
    ).toBe("bass");
    expect(
      effectiveClefForStaffAt(lower.state.scoreEvents.clefEvents, "staff-pno-lower", 0).clef
    ).toBe("treble");
  });

  it("43. Viola alto clef", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_CLEF_CHANGE_V1,
      payload: clefPayload({
        instrumentId: INST_VLA,
        staffId: STAFF_VLA,
        clef: "alto",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]?.clef).toBe("alto");
  });

  it("44. Cello tenor clef", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_CLEF_CHANGE_V1,
      payload: clefPayload({
        instrumentId: INST_VC,
        staffId: STAFF_VC,
        clef: "tenor",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]?.clef).toBe("tenor");
  });

  it("45. Percussion compatibility validation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_CLEF_CHANGE_V1,
      payload: clefPayload({
        instrumentId: INST_PERC,
        staffId: STAFF_PERC,
        clef: "treble",
      }),
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CLEF_INCOMPATIBLE
      )
    ).toBe(true);
  });

  it("46. No note/staff/voice mutation", () => {
    const state = makeState();
    const noteIds = state.tracks.strings.map((n) => n.id);
    const voiceBefore = JSON.stringify(state.voiceRouting);
    const result = runCommand({
      state,
      type: ADD_CLEF_CHANGE_V1,
      payload: clefPayload({
        instrumentId: INST_VLA,
        staffId: STAFF_VLA,
        clef: "treble",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.id)).toEqual(noteIds);
    expect(JSON.stringify(result.state.voiceRouting)).toBe(voiceBefore);
    expect(result.state.scoreTopology?.staves.length).toBe(state.scoreTopology?.staves.length);
  });

  it("47. Courtesy clef derived only", () => {
    const planned = planAddClefChange({
      state: makeState(),
      payload: clefPayload({
        instrumentId: INST_VLA,
        staffId: STAFF_VLA,
        clef: "treble",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "cc", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.courtesyDerivedOnly).toBe(true);
  });

  it("48. Rehearsal mark", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_REHEARSAL_MARK_V1,
      payload: {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.rehearsalMarkEvents[0]?.label).toBe("A");
  });

  it("49. Automatic rehearsal label derivation", () => {
    let state = makeState();
    for (const measureId of [M1, M2]) {
      const result = runCommand({
        state,
        type: ADD_REHEARSAL_MARK_V1,
        payload: {
          measureId,
          position: { numerator: 0, denominator: 1 },
          labelPolicy: "alphabetic",
        } satisfies AddRehearsalMarkPayloadV1,
        adapter,
      });
      expect(result.status).toBe("applied");
      state = result.state;
    }
    const labels = deriveRehearsalDisplayLabels(state.scoreEvents.rehearsalMarkEvents);
    expect([...labels.values()]).toEqual(["A", "B"]);
  });

  it("50. Bar numbers derived from measure order", () => {
    const policy = {
      mode: "everySystem" as const,
      startNumber: 1,
      pickupNumbering: "exclude" as const,
      enclosure: "none" as const,
    };
    const numbers = deriveBarNumbers(baseTimeline({ pickupOnM0: true }).measures, policy);
    expect(numbers.get(String(M0))).toBeNull();
    expect(numbers.get(String(M1))).toBe(1);
    expect(numbers.get(String(M2))).toBe(2);
  });

  it("51. Pickup bar-number policy", () => {
    const policy = {
      mode: "everySystem" as const,
      startNumber: 1,
      pickupNumbering: "zero" as const,
      enclosure: "none" as const,
    };
    const numbers = deriveBarNumbers(baseTimeline({ pickupOnM0: true }).measures, policy);
    expect(numbers.get(String(M0))).toBe(0);
    expect(numbers.get(String(M1))).toBe(1);
  });

  it("52. Structural insert/delete updates bar numbers (re-derive after measure list change)", () => {
    const policy = {
      mode: "everySystem" as const,
      startNumber: 1,
      pickupNumbering: "exclude" as const,
      enclosure: "none" as const,
    };
    const insertedId = asMeasureId("m-inserted");
    const measures = [
      { id: M0, order: 0, implicit: true },
      { id: M1, order: 1, implicit: false },
      { id: insertedId, order: 2, implicit: false },
      { id: M2, order: 3, implicit: false },
    ];
    const after = deriveBarNumbers(measures, policy);
    expect(after.get(String(M1))).toBe(1);
    expect(after.get(String(insertedId))).toBe(2);
    expect(after.get(String(M2))).toBe(3);
  });

  it("53. Segno/Coda/Fine", () => {
    for (const kind of ["segno", "coda", "fine"] as const) {
      const result = runCommand({
        state: makeState(),
        type: ADD_NAVIGATION_MARK_V1,
        payload: {
          measureId: M1,
          position: { numerator: 0, denominator: 1 },
          kind,
        } satisfies AddNavigationMarkPayloadV1,
        adapter,
      });
      expect(result.status).toBe("applied");
      expect(result.state.scoreEvents.navigationMarkEvents![0]?.kind).toBe(kind);
    }
  });

  it("54. D.C./D.S. semantic marks", () => {
    const segno = runCommand({
      state: makeState(),
      type: ADD_NAVIGATION_MARK_V1,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        kind: "segno",
      } satisfies AddNavigationMarkPayloadV1,
      adapter,
    });
    const ds = runCommand({
      state: segno.state,
      type: ADD_NAVIGATION_MARK_V1,
      payload: {
        measureId: M2,
        position: { numerator: 0, denominator: 1 },
        kind: "dalSegno",
      } satisfies AddNavigationMarkPayloadV1,
      adapter,
    });
    const dc = runCommand({
      state: ds.state,
      type: ADD_NAVIGATION_MARK_V1,
      payload: {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        kind: "daCapo",
      } satisfies AddNavigationMarkPayloadV1,
      adapter,
    });
    expect(dc.status).toBe("applied");
    const kinds = dc.state.scoreEvents.navigationMarkEvents!.map((e) => e.kind);
    expect(kinds).toContain("dalSegno");
    expect(kinds).toContain("daCapo");
  });

  it("55. Navigation target validation", () => {
    const required = planAddNavigationMark({
      state: makeState(),
      payload: {
        measureId: M2,
        position: { numerator: 0, denominator: 1 },
        kind: "toCoda",
        targetResolutionPolicy: "requireResolved",
      },
      expectedRevision: 0,
      currentRevision: 0,
    });
    expect(required.ok).toBe(false);
    expect(
      required.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_NAVIGATION_TARGET_UNRESOLVED
      )
    ).toBe(true);
  });

  it("56. No playback navigation (source scan)", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bjumpGraph\b|\bexpandRepeats\b|Tone\.Transport/i);
      expect(src).not.toMatch(/\bschedulePlaybackJump\b|\bplaybackEngine\b/i);
    }
    const planned = planAddNavigationMark({
      state: makeState(),
      payload: {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        kind: "segno",
      },
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "nav", start: 1 }),
    });
    expect(planned.details!.noPlaybackJump).toBe(true);
  });

  it("57. Global system text", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SCORE_ANNOTATION_V1,
      payload: addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "tutti",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.annotationEvents![0]?.category).toBe("systemText");
  });

  it("58. Instrument instruction", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SCORE_ANNOTATION_V1,
      payload: addPayload({
        category: "instrumentInstruction",
        scope: { type: "instrument", instrumentId: INST_FL },
        text: "muted",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.annotationEvents![0]?.instrumentId).toBe("inst-fl");
  });

  it("59. Staff instruction", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SCORE_ANNOTATION_V1,
      payload: addPayload({
        category: "staffInstruction",
        scope: { type: "staff", instrumentId: INST_PNO, staffId: STAFF_PNO_UPPER },
        text: "l.h. only",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.annotationEvents![0]?.staffId).toBe("staff-pno-upper");
  });

  it("60. Plain-text safety", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SCORE_ANNOTATION_V1,
      payload: addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: '<script>alert("x")</script>',
      }),
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_UNSAFE_MARKUP
      )
    ).toBe(true);
  });

  it("61. Scope validation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SCORE_ANNOTATION_V1,
      payload: addPayload({
        category: "instrumentInstruction",
        scope: { type: "instrument", instrumentId: asInstrumentId("inst-missing") },
        text: "solo",
      }),
      adapter,
    });
    expect(result.status).toBe("rejected");
  });

  it("62. Current Part visibility policy", () => {
    const always = runCommand({
      state: makeState(),
      type: ADD_SCORE_ANNOTATION_V1,
      payload: addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "visible in parts",
        visibility: "always",
      }),
      adapter,
    });
    expect(
      annotationVisibleInCurrentPart({
        event: always.state.scoreEvents.annotationEvents![0]!,
        activeInstrumentId: "inst-fl",
      })
    ).toBe(true);
    const fullOnly = runCommand({
      state: makeState(),
      type: ADD_SCORE_ANNOTATION_V1,
      payload: addPayload({
        category: "conductorInstruction",
        scope: { type: "global" },
        text: "score only",
        visibility: "fullScoreOnly",
      }),
      adapter,
    });
    expect(
      annotationVisibleInCurrentPart({
        event: fullOnly.state.scoreEvents.annotationEvents![0]!,
        activeInstrumentId: "inst-fl",
      })
    ).toBe(false);
  });

  it("63. Phase 3G expression data remains separate", () => {
    const before = makeState();
    const beforeExpr = JSON.stringify(before.expressiveMarks);
    const result = runCommand({
      state: before,
      type: ADD_SCORE_ANNOTATION_V1,
      payload: addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "score annotation only",
      }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(JSON.stringify(result.state.expressiveMarks)).toBe(beforeExpr);
    expect(result.state.expressiveMarks?.expressionTexts["expr-dolce"]?.text).toBe("dolce");
  });

  it("64. Sequential mixed meter", () => {
    const result = validateMixedMeterSequence([
      { measureId: M0, meter: { numerator: 4, denominator: 4 } },
      { measureId: M1, meter: { numerator: 3, denominator: 4 } },
      { measureId: M2, meter: { numerator: 6, denominator: 8 } },
    ]);
    expect(result.ok).toBe(true);
  });

  it("65. Compound/additive meter", () => {
    const result = validateMixedMeterSequence([
      {
        measureId: M0,
        meter: { numerator: 7, denominator: 8, additiveGrouping: [2, 2, 3] },
      },
    ]);
    expect(result.ok).toBe(true);
    expect(validateMixedMeterSequence([
      { measureId: M0, meter: { numerator: 6, denominator: 8 } },
    ]).ok).toBe(true);
  });

  it("66. Compatible staff meter context", () => {
    const result = validateStaffMeterCompatibility({
      measureId: M0,
      instrumentId: INST_FL,
      staffId: STAFF_FL,
      globalMeter: { numerator: 6, denominator: 8 },
      displayedMeter: { numerator: 3, denominator: 4 },
      durationCompatibility: "mustEqualGlobalMeasure",
    });
    expect(result.ok).toBe(true);
  });

  it("67. Incompatible duration rejection", () => {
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
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_DURATION_MISMATCH
      )
    ).toBe(true);
  });

  it("68. No independent staff measure grid", () => {
    const report = analyzeScoreEventConflicts({
      scoreEvents: { ...EMPTY_SCORE_EVENTS },
      requestIndependentMeasureGrid: true,
    });
    expect(report.ok).toBe(false);
    expect(
      report.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.STAFF_METER_TOPOLOGY_DIVERGENCE_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("69. Explicit beam precedence", () => {
    const policy = explicitBeamPrecedencePolicy();
    expect(policy.explicitBeamAuthoritative).toBe(true);
    expect(policy.autoBeamRecalculates).toBe(true);
  });

  it("70. Event conflict precedence", () => {
    const prec = resolveCoincidentEventPrecedence({
      roles: ["numericTempoBpm", "textOnlyTempo"],
    });
    expect(prec.ambiguous).toBe(false);
    if (!prec.ambiguous) expect(prec.winner).toBe("numericTempoBpm");
    const report = analyzeScoreEventConflicts({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        tempoEvents: [
          { id: "t-text", position: { measureId: "m0", beat: 0 }, text: "Allegro" },
          { id: "t-bpm", position: { measureId: "m0", beat: 0 }, bpm: 132, beatUnit: "quarter" },
        ],
      },
    });
    expect(report.ok).toBe(true);
  });

  it("71. Atomic rollback on one invalid scope", () => {
    const state = makeState({
      timeline: {
        measures: [
          { id: M0, order: 0, implicit: false, timeSignature: { numerator: 6, denominator: 8 } },
          { id: M1, order: 1, implicit: false, timeSignature: { numerator: 6, denominator: 8 } },
          { id: M2, order: 2, implicit: false, timeSignature: { numerator: 6, denominator: 8 } },
        ],
      },
    });
    const result = runCommand({
      state,
      type: SET_STAFF_METER_CONTEXTS_V1,
      payload: {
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
            staffId: STAFF_PNO_UPPER,
            displayedMeter: { numerator: 2, denominator: 4 },
            durationCompatibility: "mustEqualGlobalMeasure",
          },
        ],
      } satisfies SetStaffMeterContextsPayloadV1,
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(result.state.scoreEvents.staffMeterContextEvents ?? []).toHaveLength(0);
    expect(Number(result.state.editRevision)).toBe(0);
  });

  it("72. One transaction", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: tempoPayload({ bpm: 100 }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("73. One history entry", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEY_SIGNATURE_V1,
      payload: keyPayload({ key: "F", mode: "major" }),
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("74. One revision", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_REHEARSAL_MARK_V1,
      payload: {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(1);
  });

  it("75. Undo exact event IDs", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_REHEARSAL_MARK_V1,
      payload: {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter,
    });
    const eventId = applied.state.scoreEvents.rehearsalMarkEvents[0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreEvents.rehearsalMarkEvents).toHaveLength(0);
    expect(undone.state.scoreEvents.rehearsalMarkEvents.some((e) => e.id === eventId)).toBe(false);
  });

  it("76. Redo exact event IDs", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: tempoPayload({ measureId: M1, bpm: 88 }),
      adapter,
    });
    const eventId = applied.state.scoreEvents.tempoEvents.find((e) => e.bpm === 88)!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.scoreEvents.tempoEvents.find((e) => e.id === eventId)?.bpm).toBe(88);
  });

  it("77. No heuristic replan", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_TIME_SIGNATURE_V1,
      payload: setPayload({
        measureId: M1,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "requireFit",
      }),
      adapter,
    });
    const snapshot = JSON.stringify(applied.state.scoreEvents.timeSignatureEvents);
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(JSON.stringify(redone.state.scoreEvents.timeSignatureEvents)).toBe(snapshot);
  });

  it("78. Context-boundary invalidation", () => {
    const { hints } = deriveScoreEventInvalidation({
      changeSet: {
        createdEventIds: [],
        updatedEventIds: [],
        removedEventIds: [],
        affectedMeasureIds: [M1, M2],
        affectedInstrumentIds: [],
        affectedStaffIds: [],
        eventFamiliesChanged: ["tempo"],
        effectiveContextChanged: true,
        measureDurationContextChanged: false,
        systemStartSignatureChanged: false,
        spacingLayoutContextChanged: true,
        navigationMetadataChanged: false,
      },
      orderedMeasureIds: [M0, M1, M2],
    });
    expect(hints.earliestAffectedMeasureId).toBe(M1);
  });

  it("79. System-start signature refresh", () => {
    const { hints } = deriveScoreEventInvalidation({
      changeSet: {
        createdEventIds: [],
        updatedEventIds: [],
        removedEventIds: [],
        affectedMeasureIds: [M0],
        affectedInstrumentIds: [],
        affectedStaffIds: [],
        eventFamiliesChanged: ["keySignature"],
        effectiveContextChanged: true,
        measureDurationContextChanged: false,
        systemStartSignatureChanged: true,
        spacingLayoutContextChanged: true,
        navigationMetadataChanged: false,
      },
      orderedMeasureIds: [M0, M1, M2],
      resetBoundaryMeasureId: M2,
    });
    expect(hints.resetBoundaryMeasureId).toBe(M2);
    expect(hints.noStaleCourtesySignatures).toBe(true);
  });

  it("80. Unrelated-system reuse", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: {
        noteIds: [],
        instrumentIds: [],
        staffIds: [],
        measureIds: [M1],
        relationIds: [],
        engravingMarkIds: ["evt-1"],
        structuralChange: false,
      },
      systemMapping: {
        reliable: true,
        systemsByMeasureId: {
          [String(M0)]: ["sys-0" as never],
          [String(M1)]: ["sys-1" as never],
          [String(M2)]: ["sys-2" as never],
        },
        allSystemIds: ["sys-0", "sys-1", "sys-2"] as never,
      },
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds.map(String)).not.toContain("sys-0");
  });

  it("81. Page/Continuous consistency", () => {
    const { hints } = deriveScoreEventInvalidation({
      changeSet: {
        createdEventIds: [],
        updatedEventIds: [],
        removedEventIds: [],
        affectedMeasureIds: [M0],
        affectedInstrumentIds: [],
        affectedStaffIds: [],
        eventFamiliesChanged: ["tempo"],
        effectiveContextChanged: true,
        measureDurationContextChanged: false,
        systemStartSignatureChanged: false,
        spacingLayoutContextChanged: true,
        navigationMetadataChanged: false,
      },
      orderedMeasureIds: [M0, M1, M2],
    });
    expect(hints.pageContinuousConsistent).toBe(true);
  });

  it("82. Save/load round-trip", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: tempoPayload({ bpm: 72, text: "Adagio" }),
      adapter,
    });
    const bundle = normalizeScoreEventPersistence({ scoreEvents: applied.state.scoreEvents });
    const serialized = JSON.stringify(bundle);
    const loaded = JSON.parse(serialized) as typeof bundle;
    expect(loaded.scoreEvents.tempoEvents[0]?.bpm).toBe(72);
    expect(assertNoForbiddenPersistedScoreEventArtifacts(serialized)).toBe(true);
  });

  it("83. Migration idempotence", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_REHEARSAL_MARK_V1,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter,
    });
    expect(
      isScoreEventMigrationIdempotent({ scoreEvents: applied.state.scoreEvents })
    ).toBe(true);
  });

  it("84. No duplicate events after migration", () => {
    const duplex = {
      ...EMPTY_SCORE_EVENTS,
      tempoEvents: [
        { id: "t1", position: { measureId: "m0", beat: 0 }, bpm: 100 },
        { id: "t1", position: { measureId: "m0", beat: 0 }, bpm: 100 },
      ],
    };
    const normalized = normalizeScoreEventPersistence({ scoreEvents: duplex });
    expect(normalized.scoreEvents.tempoEvents).toHaveLength(1);
  });

  it("85. Exact Phase 3I allowlist", () => {
    const check = assertFullScoreAllowlistMatchesSlices();
    expect(check.ok).toBe(true);
    expect(FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST).toEqual([...SCORE_EVENT_COMMAND_TYPES]);
    for (const cmd of FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(isFullScoreSurfaceMutationAllowed("ASYNC_POLYMETER_V1")).toBe(false);
  });

  it("86. Previous command slices preserved", () => {
    expect(FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    expect(FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    expect(FULL_SCORE_RELATION_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    for (const cmd of FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toEqual(
      expect.arrayContaining([...FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST])
    );
  });

  it("87. Input-focus shortcut guard", () => {
    expect(
      shouldRouteFullScoreScoreEventShortcut({
        action: "setTempoMark",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasMeasureContext: true,
      })
    ).toBe(false);
    expect(isScoreEventTextEntryFocused({ tagName: "INPUT" } as unknown as EventTarget)).toBe(
      true
    );
    expect(
      resolveFullScoreScoreEventCommands({
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        activeMeasureId: String(M0),
      }).anyEnabled
    ).toBe(false);
  });

  it("88. No direct UI store mutation (scan apply/viaStore for useMusicStore.setState / scoreEvents =)", () => {
    for (const file of readSurfaceSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/scoreEvents\s*=\s*\[/);
      expect(src).not.toMatch(/zustand|useMusicStore\.setState/);
    }
    const applySrc = stripComments(
      readFileSync(join(SURFACE_ROOT, "applyFullScoreScoreEventToStore.ts"), "utf8")
    );
    const viaSrc = stripComments(
      readFileSync(join(SURFACE_ROOT, "scoreEventViaStore.ts"), "utf8")
    );
    expect(applySrc).toMatch(/runFullScoreScoreEventTransaction/);
    expect(viaSrc).toMatch(/commitSetTimeSignatureToStore/);
    expect(applySrc).not.toMatch(/useMusicStore\.setState/);
  });

  it("89. Full Score ↔ Current Part context sync", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: tempoPayload({ bpm: 110 }),
      adapter,
    });
    const view = resolveCurrentPartScoreEventView({
      scoreEvents: applied.state.scoreEvents,
      activeInstrumentId: "inst-fl",
      ownedStaffIds: new Set(["staff-fl"]),
      concertKey: { key: "C", mode: "major", fifths: 0 },
      instrumentTemplateKey: "flute",
    });
    expect(view.sharesGlobalMeterTempo).toBe(true);
    expect(view.noCopiedEventTimeline).toBe(true);
  });

  it("90. Current Part uses derived written key", () => {
    const concert = { key: "C", mode: "major" as const, fifths: 0 };
    const written = resolveWrittenKeyForTemplate(concert, "clarinet");
    const view = resolveCurrentPartScoreEventView({
      scoreEvents: { ...EMPTY_SCORE_EVENTS },
      activeInstrumentId: "inst-cl",
      ownedStaffIds: new Set(["staff-cl"]),
      concertKey: concert,
      instrumentTemplateKey: "clarinet",
    });
    expect(view.writtenKeyDerivedFromConcert).toBe(true);
    expect(view.writtenKey.key).toBe(written.key);
  });

  it("91. Current Part has no event copy", () => {
    const view = resolveCurrentPartScoreEventView({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        annotationEvents: [
          {
            id: "a1",
            position: { measureId: "m0", beat: 0 },
            text: "tutti",
            category: "systemText",
            scopeType: "global",
            visibility: "always",
          },
        ],
      },
      activeInstrumentId: "inst-fl",
      ownedStaffIds: new Set(["staff-fl"]),
      concertKey: { key: "C", mode: "major", fifths: 0 },
      instrumentTemplateKey: "flute",
    });
    expect(view.noCopiedEventTimeline).toBe(true);
    expect(view.visibleAnnotationIds).toContain("a1");
  });

  it("92. Unsupported asynchronous polymeter blocked", () => {
    expect(isFullScoreSurfaceMutationAllowed("ASYNC_POLYMETER_V1")).toBe(false);
    const report = analyzeScoreEventConflicts({
      scoreEvents: { ...EMPTY_SCORE_EVENTS },
      requestIndependentMeasureGrid: true,
    });
    expect(report.ok).toBe(false);
  });

  it("93. Clipboard model unchanged", () => {
    expect(isFullScoreSurfaceMutationAllowed("COPY_SELECTION_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("PASTE_CLIPBOARD_V1")).toBe(true);
    for (const file of readSurfaceSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bCOPY_SELECTION_V1\s*=/);
    }
  });

  it("94. Structural command model unchanged", () => {
    expect(isFullScoreSurfaceMutationAllowed("INSERT_MEASURE_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("DELETE_MEASURE_V1")).toBe(true);
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST).toHaveLength(6);
  });

  it("95. Notation-mark model unchanged", () => {
    for (const cmd of [
      ...FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
      ...FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST,
      ...FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST,
      ...FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST,
      ...FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST,
    ]) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(CREATE_TIE_V1|CREATE_SLUR_V1|ADD_DYNAMIC_V1)\s*=/);
    }
  });

  it("96. Instrument topology unchanged", () => {
    expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    for (const cmd of FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    for (const file of readSurfaceSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bADD_INSTRUMENT_V1\s*=/);
    }
  });

  it("97. MIDI isolation", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toContain("midi");
    for (const file of [...readModuleSources(), ...readSurfaceSources()]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/midi|Tone\.|AudioContext|playbackEngine/i);
      expect(src).not.toMatch(/from\s+["'][^"']*midi[^"']*["']|\bWebMidi\b/i);
    }
  });

  it("98. AI isolation", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toContain("ai");
    for (const file of [...readModuleSources(), ...readSurfaceSources()]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/openai|aiPipeline|runAiComposer/i);
    }
  });

  it("99. Playback isolation", () => {
    for (const file of [...readModuleSources(), ...readSurfaceSources()]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(Tone\.|playbackEngine|startPlayback)\b/i);
      expect(src).not.toMatch(/scheduleTempo|jumpGraph|expandRepeats/i);
    }
  });

  it("100. Export isolation", () => {
    for (const file of [...readModuleSources(), ...readSurfaceSources()]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(exportMusicXml|exportMidi|exportScore)\b/i);
    }
  });

  it("101. Collaboration isolation", () => {
    for (const file of [...readModuleSources(), ...readSurfaceSources()]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(websocket|WebSocket|collaborativeEditing|yjs)\b/i);
    }
    const menu = stripComments(readFileSync(MENU_SRC, "utf8"));
    expect(menu).toMatch(/data-full-score-score-event-menu/);
    expect(listFullScoreScoreEventCommands().length).toBeGreaterThan(0);
    expect(
      shouldRouteFullScoreScoreEventShortcut({
        action: "setTempoMark",
        layoutMode: "part",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasMeasureContext: true,
      })
    ).toBe(false);
  });
});
