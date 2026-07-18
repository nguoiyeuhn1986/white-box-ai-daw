/**
 * Phase 3I.9 — Score event history, cache, persistence, Full Score surface activation.
 * No new score-event families. No Phase 3I.10.
 */
import { describe, expect, it, beforeEach } from "vitest";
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
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  setCurrentPartPilotEditRevision,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { resetFullScoreScoreEventRegistryForTests } from "@/lib/editing/commandBus/fullScoreScoreEventAdapter";
import {
  assertFullScoreAllowlistMatchesSlices,
  countFullScoreSurfaceAllowlistFromSlices,
} from "@/lib/fullScoreMarkEditing/allowlist";
import { emptyTracks } from "@/types/music";
import { asMeasureId } from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  ADD_REHEARSAL_MARK_V1,
  CREATE_TEMPO_TRANSITION_V1,
  SCORE_EVENT_COMMAND_TYPES,
  SCORE_EVENT_COMMAND_VERSION,
  SET_TEMPO_MARK_V1,
  SET_TIME_SIGNATURE_V1,
  createScoreEventEditingRegistry,
  resolveWrittenKeyForTemplate,
  type CreateTempoTransitionPayloadV1,
  type SetTempoMarkPayloadV1,
  type SetTimeSignaturePayloadV1,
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

const SURFACE_ROOT = join(process.cwd(), "src/lib/fullScoreScoreEvent");
const MENU_SRC = join(
  process.cwd(),
  "src/components/notation/FullScoreScoreEventMenuSection.tsx"
);
const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readSurfaceSources(): string[] {
  return readdirSync(SURFACE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(SURFACE_ROOT, f));
}

function baseTimeline() {
  return {
    measures: [
      {
        id: M0,
        order: 0,
        implicit: false,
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

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    timeline: baseTimeline(),
    tracks: emptyTracks(),
    scoreEvents: { ...EMPTY_SCORE_EVENTS },
    ...overrides,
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
    prefix: "sev-i9",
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

describe("Phase 3I.9 — score event surface activation", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreScoreEventRegistryForTests();
  });

  it("1. One history/revision per event mutation", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        bpm: 96,
        beatUnit: "quarter",
      } satisfies SetTempoMarkPayloadV1,
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(adapter.getEntries()).toHaveLength(1);
    expect(Number(result.state.editRevision)).toBe(1);
  });

  it("2. Exact IDs through Undo/Redo", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_REHEARSAL_MARK_V1,
      payload: {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
      },
      adapter,
    });
    expect(applied.status).toBe("applied");
    const eventId = applied.state.scoreEvents.rehearsalMarkEvents[0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreEvents.rehearsalMarkEvents).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.scoreEvents.rehearsalMarkEvents[0]!.id).toBe(eventId);
    expect(redone.state.scoreEvents.rehearsalMarkEvents[0]!.label).toBe("A");
  });

  it("3. Tempo transition IDs stable", () => {
    const applied = runCommand({
      state: makeState(),
      type: CREATE_TEMPO_TRANSITION_V1,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: {
          measureId: M1,
          position: { numerator: 0, denominator: 1 },
        },
        kind: "accelerando",
        startBpm: 80,
        endBpm: 120,
      } satisfies CreateTempoTransitionPayloadV1,
      adapter,
    });
    expect(applied.status).toBe("applied");
    const id = applied.state.scoreEvents.tempoTransitionEvents![0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.scoreEvents.tempoTransitionEvents![0]!.id).toBe(id);
  });

  it("4. Meter reflow Redo does not replan", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_TIME_SIGNATURE_V1,
      payload: {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "requireFit",
        followingContextPolicy: "untilNextEvent",
      } satisfies SetTimeSignaturePayloadV1,
      adapter,
    });
    expect(applied.status).toBe("applied");
    const eventId = applied.state.scoreEvents.timeSignatureEvents[0]?.id;
    const snapshot = JSON.stringify(applied.state.scoreEvents.timeSignatureEvents);
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(JSON.stringify(redone.state.scoreEvents.timeSignatureEvents)).toBe(
      snapshot
    );
    if (eventId) {
      expect(redone.state.scoreEvents.timeSignatureEvents[0]!.id).toBe(eventId);
    }
  });

  it("5. Earliest-context invalidation", () => {
    const { plan, hints } = deriveScoreEventInvalidation({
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
    expect(plan.affectedMeasureIds.map(String)).toContain(String(M1));
  });

  it("6. Reset-event invalidation boundary", () => {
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

  it("7. Courtesy signature refresh", () => {
    const { hints } = deriveScoreEventInvalidation({
      changeSet: {
        createdEventIds: [],
        updatedEventIds: [],
        removedEventIds: [],
        affectedMeasureIds: [M0],
        affectedInstrumentIds: [],
        affectedStaffIds: [],
        eventFamiliesChanged: ["clef"],
        effectiveContextChanged: true,
        measureDurationContextChanged: false,
        systemStartSignatureChanged: true,
        spacingLayoutContextChanged: true,
        navigationMetadataChanged: false,
      },
      orderedMeasureIds: [M0, M1, M2],
    });
    expect(hints.invalidateCourtesySignatures).toBe(true);
  });

  it("8. Accidental-context refresh", () => {
    const { hints } = deriveScoreEventInvalidation({
      changeSet: {
        createdEventIds: [],
        updatedEventIds: [],
        removedEventIds: [],
        affectedMeasureIds: [M1],
        affectedInstrumentIds: [],
        affectedStaffIds: [],
        eventFamiliesChanged: ["keySignature"],
        effectiveContextChanged: true,
        measureDurationContextChanged: false,
        systemStartSignatureChanged: false,
        spacingLayoutContextChanged: false,
        navigationMetadataChanged: false,
      },
      orderedMeasureIds: [M0, M1, M2],
    });
    expect(hints.invalidateAccidentalContext).toBe(true);
  });

  it("9. Beam grouping refresh", () => {
    const { hints } = deriveScoreEventInvalidation({
      changeSet: {
        createdEventIds: [],
        updatedEventIds: [],
        removedEventIds: [],
        affectedMeasureIds: [M1],
        affectedInstrumentIds: [],
        affectedStaffIds: [],
        eventFamiliesChanged: ["timeSignature"],
        effectiveContextChanged: true,
        measureDurationContextChanged: true,
        systemStartSignatureChanged: true,
        spacingLayoutContextChanged: true,
        navigationMetadataChanged: false,
      },
      orderedMeasureIds: [M0, M1, M2],
    });
    expect(hints.invalidateBeamGrouping).toBe(true);
  });

  it("10. Bar-number refresh after structural edits", () => {
    const { hints } = deriveScoreEventInvalidation({
      changeSet: {
        createdEventIds: [],
        updatedEventIds: [],
        removedEventIds: [],
        affectedMeasureIds: [M0],
        affectedInstrumentIds: [],
        affectedStaffIds: [],
        eventFamiliesChanged: ["barNumberPolicy"],
        effectiveContextChanged: false,
        measureDurationContextChanged: false,
        systemStartSignatureChanged: false,
        spacingLayoutContextChanged: false,
        navigationMetadataChanged: true,
      },
      orderedMeasureIds: [M0, M1, M2],
      barNumberPolicyChanged: true,
    });
    expect(hints.invalidateBarNumbers).toBe(true);
  });

  it("11. Unrelated cache reuse", () => {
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

  it("12. Page/Continuous consistency", () => {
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

  it("13. Virtualization stale-event cleanup", () => {
    const cacheSrc = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInput/historySync.ts"),
      "utf8"
    );
    expect(cacheSrc).toMatch(/createSystemCacheEditSideEffectAdapter/);
    const applySrc = readFileSync(
      join(SURFACE_ROOT, "applyFullScoreScoreEventToStore.ts"),
      "utf8"
    );
    expect(applySrc).toMatch(/createSystemCacheEditSideEffectAdapter/);
  });

  it("14. Save/load", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        bpm: 72,
        beatUnit: "quarter",
        text: "Adagio",
      } satisfies SetTempoMarkPayloadV1,
      adapter,
    });
    const bundle = normalizeScoreEventPersistence({
      scoreEvents: applied.state.scoreEvents,
    });
    const serialized = JSON.stringify(bundle);
    const loaded = JSON.parse(serialized) as typeof bundle;
    expect(loaded.scoreEvents.tempoEvents[0]?.bpm).toBe(72);
    expect(
      assertNoForbiddenPersistedScoreEventArtifacts(serialized)
    ).toBe(true);
  });

  it("15. Migration idempotence", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_REHEARSAL_MARK_V1,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
      },
      adapter,
    });
    expect(
      isScoreEventMigrationIdempotent({
        scoreEvents: applied.state.scoreEvents,
      })
    ).toBe(true);
  });

  it("16. Legacy event normalization without duplicates", () => {
    const duplex = {
      ...EMPTY_SCORE_EVENTS,
      tempoEvents: [
        {
          id: "t1",
          position: { measureId: "m0", beat: 0 },
          bpm: 100,
        },
        {
          id: "t1",
          position: { measureId: "m0", beat: 0 },
          bpm: 100,
        },
      ],
    };
    const normalized = normalizeScoreEventPersistence({ scoreEvents: duplex });
    expect(normalized.scoreEvents.tempoEvents).toHaveLength(1);
  });

  it("17. Exact allowlist activation", () => {
    const check = assertFullScoreAllowlistMatchesSlices();
    expect(check.ok).toBe(true);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(
      countFullScoreSurfaceAllowlistFromSlices()
    );
    expect(FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST).toEqual([
      ...SCORE_EVENT_COMMAND_TYPES,
    ]);
    for (const cmd of FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(isFullScoreSurfaceMutationAllowed("ASYNC_POLYMETER_V1")).toBe(
      false
    );
  });

  it("18. Existing command slices preserved", () => {
    for (const cmd of FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toEqual(
      expect.arrayContaining([...FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST])
    );
  });

  it("19. Input-focus guards", () => {
    expect(
      shouldRouteFullScoreScoreEventShortcut({
        action: "setTempoMark",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasMeasureContext: true,
      })
    ).toBe(false);
    expect(
      shouldRouteFullScoreScoreEventShortcut({
        action: "setTempoMark",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        annotationTextFieldFocused: true,
        hasMeasureContext: true,
      })
    ).toBe(false);
    const input = { tagName: "INPUT" };
    expect(isScoreEventTextEntryFocused(input as unknown as EventTarget)).toBe(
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

  it("20. No direct store mutation", () => {
    for (const file of readSurfaceSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/scoreEvents\s*=\s*\[/);
      expect(src).not.toMatch(/zustand|useMusicStore\.setState/);
    }
    const applySrc = stripComments(
      readFileSync(join(SURFACE_ROOT, "applyFullScoreScoreEventToStore.ts"), "utf8")
    );
    expect(applySrc).toMatch(/runFullScoreScoreEventTransaction/);
    expect(applySrc).toMatch(/setScoreState/);
  });

  it("21. Full Score → Current Part synchronization", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_TEMPO_MARK_V1,
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        bpm: 110,
        beatUnit: "quarter",
      } satisfies SetTempoMarkPayloadV1,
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

  it("22. Current Part written-key derivation", () => {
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

  it("23. No copied part event timeline", () => {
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

  it("24. No playback/MIDI/export/AI changes", () => {
    for (const file of readSurfaceSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/midi|Tone\.|AudioContext|playbackEngine/i);
      expect(src).not.toMatch(/exportMidi|aiPipeline|openai/i);
      expect(src).not.toMatch(/ASYNC_POLYMETER|jumpGraph/);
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
