/**
 * Phase 3I.6 — Rehearsal marks, bar-number policies, and navigation marks.
 * No playback navigation. No Phase 3I.7.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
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
import { asMeasureId, asScoreEventId } from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  ADD_NAVIGATION_MARK_V1,
  ADD_REHEARSAL_MARK_V1,
  REMOVE_REHEARSAL_MARK_V1,
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_DIAGNOSTIC_CODES,
  SET_BAR_NUMBER_POLICY_V1,
  UPDATE_REHEARSAL_MARK_V1,
  createConductorMarkRegistry,
  deriveBarNumbers,
  deriveRehearsalDisplayLabels,
  planAddNavigationMark,
  planSetBarNumberPolicy,
  type AddNavigationMarkPayloadV1,
  type AddRehearsalMarkPayloadV1,
  type SetBarNumberPolicyPayloadV1,
  type UpdateRehearsalMarkPayloadV1,
} from "@/lib/scoreEventEditing";

const MODULE_ROOT = join(process.cwd(), "src/lib/scoreEventEditing");
const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const M3 = asMeasureId("m-delta");
const M4 = asMeasureId("m-epsilon");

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

function baseTimeline(extra?: { id: ReturnType<typeof asMeasureId>; order: number; implicit?: boolean }[]) {
  return {
    measures: [
      {
        id: M0,
        order: 0,
        implicit: true,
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
      {
        id: M3,
        order: 3,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: M4,
        order: 4,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      ...(extra ?? []).map((m) => ({
        id: m.id,
        order: m.order,
        implicit: m.implicit ?? false,
        timeSignature: { numerator: 4, denominator: 4 },
      })),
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
    scoreEvents: {
      ...EMPTY_SCORE_EVENTS,
      rehearsalMarkEvents: [],
      navigationMarkEvents: [],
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
    prefix: "3i6",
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
    registry: createConductorMarkRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3I.6 — Rehearsal, bar-number, and navigation editing", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Explicit rehearsal A", () => {
    const result = runCommand(
      makeState(),
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
        enclosure: "none",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.rehearsalMarkEvents[0]!.label).toBe("A");
    expect(result.state.scoreEvents.rehearsalMarkEvents[0]!.labelPolicy).toBe(
      "explicit"
    );
  });

  it("2. Alphabetic sequence", () => {
    let state = makeState();
    for (const measureId of [M1, M2, M3]) {
      const result = runCommand(
        state,
        ADD_REHEARSAL_MARK_V1,
        {
          measureId,
          position: { numerator: 0, denominator: 1 },
          labelPolicy: "alphabetic",
        } satisfies AddRehearsalMarkPayloadV1,
        adapter
      );
      expect(result.status).toBe("applied");
      state = result.state;
    }
    const labels = deriveRehearsalDisplayLabels(
      state.scoreEvents.rehearsalMarkEvents
    );
    expect([...labels.values()]).toEqual(["A", "B", "C"]);
  });

  it("3. Numeric sequence", () => {
    let state = makeState();
    for (const measureId of [M1, M2]) {
      const result = runCommand(
        state,
        ADD_REHEARSAL_MARK_V1,
        {
          measureId,
          position: { numerator: 0, denominator: 1 },
          labelPolicy: "numeric",
        } satisfies AddRehearsalMarkPayloadV1,
        adapter
      );
      expect(result.status).toBe("applied");
      state = result.state;
    }
    const labels = deriveRehearsalDisplayLabels(
      state.scoreEvents.rehearsalMarkEvents
    );
    expect([...labels.values()]).toEqual(["1", "2"]);
  });

  it("4. Box and circle enclosure", () => {
    const boxed = runCommand(
      makeState(),
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
        enclosure: "box",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    expect(boxed.state.scoreEvents.rehearsalMarkEvents[0]!.enclosure).toBe("box");
    const circled = runCommand(
      makeState(),
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "B",
        enclosure: "circle",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    expect(circled.state.scoreEvents.rehearsalMarkEvents[0]!.enclosure).toBe(
      "circle"
    );
  });

  it("5. Update preserving event ID", () => {
    const added = runCommand(
      makeState(),
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    const eventId = added.state.scoreEvents.rehearsalMarkEvents[0]!.id;
    const updated = runCommand(
      added.state,
      UPDATE_REHEARSAL_MARK_V1,
      {
        eventId: asScoreEventId(eventId),
        text: "A'",
        enclosure: "box",
      } satisfies UpdateRehearsalMarkPayloadV1,
      adapter
    );
    expect(updated.status).toBe("applied");
    expect(updated.state.scoreEvents.rehearsalMarkEvents[0]!.id).toBe(eventId);
    expect(updated.state.scoreEvents.rehearsalMarkEvents[0]!.label).toBe("A'");
  });

  it("6. Remove automatic mark and derive labels again", () => {
    let state = makeState();
    for (const measureId of [M1, M2, M3]) {
      state = runCommand(
        state,
        ADD_REHEARSAL_MARK_V1,
        {
          measureId,
          position: { numerator: 0, denominator: 1 },
          labelPolicy: "alphabetic",
        } satisfies AddRehearsalMarkPayloadV1,
        adapter
      ).state;
    }
    const firstId = state.scoreEvents.rehearsalMarkEvents[0]!.id;
    const secondId = state.scoreEvents.rehearsalMarkEvents[1]!.id;
    const thirdId = state.scoreEvents.rehearsalMarkEvents[2]!.id;
    const removed = runCommand(
      state,
      REMOVE_REHEARSAL_MARK_V1,
      { eventId: asScoreEventId(firstId) },
      adapter
    );
    expect(removed.status).toBe("applied");
    expect(
      removed.state.scoreEvents.rehearsalMarkEvents.map((e) => e.id)
    ).toEqual([secondId, thirdId]);
    const labels = deriveRehearsalDisplayLabels(
      removed.state.scoreEvents.rehearsalMarkEvents
    );
    expect(labels.get(secondId)).toBe("A");
    expect(labels.get(thirdId)).toBe("B");
  });

  it("7. Same-anchor conflict", () => {
    const first = runCommand(
      makeState(),
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    const reject = runCommand(
      first.state,
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "B",
        duplicateAnchorPolicy: "reject",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    expect(reject.status).toBe("rejected");
    expect(
      reject.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT
      )
    ).toBe(true);
  });

  it("8. Bar numbers every system", () => {
    const result = runCommand(
      makeState(),
      SET_BAR_NUMBER_POLICY_V1,
      {
        policy: {
          mode: "everySystem",
          startNumber: 1,
          pickupNumbering: "exclude",
          enclosure: "none",
        },
      } satisfies SetBarNumberPolicyPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.barNumberPolicy?.mode).toBe("everySystem");
    const numbers = deriveBarNumbers(
      result.state.timeline!.measures,
      result.state.barNumberPolicy!
    );
    expect(numbers.get(String(M0))).toBeNull();
    expect(numbers.get(String(M1))).toBe(1);
  });

  it("9. Bar numbers every 5 measures", () => {
    const result = runCommand(
      makeState(),
      SET_BAR_NUMBER_POLICY_V1,
      {
        policy: {
          mode: "everyNMeasures",
          interval: 5,
          startNumber: 1,
          pickupNumbering: "exclude",
          enclosure: "box",
        },
      } satisfies SetBarNumberPolicyPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    const numbers = deriveBarNumbers(
      result.state.timeline!.measures,
      result.state.barNumberPolicy!
    );
    expect(numbers.get(String(M1))).toBe(1);
    // With only 4 counted measures after pickup, only first of interval shows.
    expect(numbers.get(String(M2))).toBeNull();
  });

  it("10. Pickup numbering policy", () => {
    const zero = runCommand(
      makeState(),
      SET_BAR_NUMBER_POLICY_V1,
      {
        policy: {
          mode: "everySystem",
          startNumber: 1,
          pickupNumbering: "zero",
          enclosure: "none",
        },
      } satisfies SetBarNumberPolicyPayloadV1,
      adapter
    );
    expect(
      deriveBarNumbers(
        zero.state.timeline!.measures,
        zero.state.barNumberPolicy!
      ).get(String(M0))
    ).toBe(0);

    const one = runCommand(
      makeState(),
      SET_BAR_NUMBER_POLICY_V1,
      {
        policy: {
          mode: "everySystem",
          startNumber: 1,
          pickupNumbering: "one",
          enclosure: "none",
        },
      } satisfies SetBarNumberPolicyPayloadV1,
      adapter
    );
    expect(
      deriveBarNumbers(
        one.state.timeline!.measures,
        one.state.barNumberPolicy!
      ).get(String(M0))
    ).toBe(1);
  });

  it("11. Structural insertion renumbers derived labels", () => {
    const policy = {
      mode: "everySystem" as const,
      startNumber: 1,
      pickupNumbering: "exclude" as const,
      enclosure: "none" as const,
    };
    const before = deriveBarNumbers(baseTimeline().measures, policy);
    expect(before.get(String(M1))).toBe(1);
    const insertedId = asMeasureId("m-inserted");
    const afterTimeline = baseTimeline([
      { id: insertedId, order: 1.5 },
    ]);
    // Re-order: insert between M1 and M2 by rebuilding orders
    const measures = [
      { id: M0, order: 0, implicit: true },
      { id: M1, order: 1, implicit: false },
      { id: insertedId, order: 2, implicit: false },
      { id: M2, order: 3, implicit: false },
      { id: M3, order: 4, implicit: false },
      { id: M4, order: 5, implicit: false },
    ];
    const after = deriveBarNumbers(measures, policy);
    expect(after.get(String(M1))).toBe(1);
    expect(after.get(String(insertedId))).toBe(2);
    expect(after.get(String(M2))).toBe(3);
    void afterTimeline;
  });

  it("12. Structural deletion renumbers derived labels", () => {
    const policy = {
      mode: "everySystem" as const,
      startNumber: 1,
      pickupNumbering: "exclude" as const,
      enclosure: "none" as const,
    };
    const measures = baseTimeline().measures.filter(
      (m) => String(m.id) !== String(M2)
    );
    const after = deriveBarNumbers(measures, policy);
    expect(after.get(String(M1))).toBe(1);
    expect(after.get(String(M3))).toBe(2);
    expect(after.has(String(M2))).toBe(false);
  });

  it("13. Selected measure IDs remain stable", () => {
    const result = runCommand(
      makeState(),
      SET_BAR_NUMBER_POLICY_V1,
      {
        policy: {
          mode: "selectedMeasures",
          selectedMeasureIds: [String(M1), String(M3)],
          startNumber: 10,
          pickupNumbering: "exclude",
          enclosure: "circle",
        },
      } satisfies SetBarNumberPolicyPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.barNumberPolicy?.selectedMeasureIds).toEqual([
      String(M1),
      String(M3),
    ]);
    // After deleting M2 from timeline, selected IDs still reference M1/M3.
    const measures = result.state.timeline!.measures.filter(
      (m) => String(m.id) !== String(M2)
    );
    const numbers = deriveBarNumbers(measures, result.state.barNumberPolicy!);
    expect(numbers.get(String(M1))).not.toBeNull();
    expect(numbers.get(String(M3))).not.toBeNull();
    expect(result.state.barNumberPolicy?.selectedMeasureIds).toContain(
      String(M1)
    );
  });

  it("14. Add Segno", () => {
    const result = runCommand(
      makeState(),
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        kind: "segno",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.navigationMarkEvents![0]!.kind).toBe("segno");
  });

  it("15. Add Coda", () => {
    const result = runCommand(
      makeState(),
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M4,
        position: { numerator: 0, denominator: 1 },
        kind: "coda",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.navigationMarkEvents![0]!.kind).toBe("coda");
  });

  it("16. Add To Coda", () => {
    const coda = runCommand(
      makeState(),
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M4,
        position: { numerator: 0, denominator: 1 },
        kind: "coda",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    const codaId = coda.state.scoreEvents.navigationMarkEvents![0]!.id;
    const result = runCommand(
      coda.state,
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M2,
        position: { numerator: 0, denominator: 1 },
        kind: "toCoda",
        targetEventId: asScoreEventId(codaId),
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.navigationMarkEvents!.find((e) => e.kind === "toCoda")!.targetEventId).toBe(
      codaId
    );
  });

  it("17. Add Fine", () => {
    const result = runCommand(
      makeState(),
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M3,
        position: { numerator: 0, denominator: 1 },
        kind: "fine",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.navigationMarkEvents![0]!.kind).toBe("fine");
  });

  it("18. Add D.C./D.S. variants", () => {
    const fine = runCommand(
      makeState(),
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M3,
        position: { numerator: 0, denominator: 1 },
        kind: "fine",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    const fineId = fine.state.scoreEvents.navigationMarkEvents![0]!.id;
    const dc = runCommand(
      fine.state,
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M4,
        position: { numerator: 0, denominator: 1 },
        kind: "daCapoAlFine",
        targetEventId: asScoreEventId(fineId),
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    expect(dc.status).toBe("applied");
    const segno = runCommand(
      dc.state,
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        kind: "segno",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    const ds = runCommand(
      segno.state,
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M2,
        position: { numerator: 0, denominator: 1 },
        kind: "dalSegno",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    expect(ds.status).toBe("applied");
    const kinds = ds.state.scoreEvents.navigationMarkEvents!.map((e) => e.kind);
    expect(kinds).toContain("daCapoAlFine");
    expect(kinds).toContain("dalSegno");
  });

  it("19. Navigation target resolution", () => {
    const unresolved = planAddNavigationMark({
      state: makeState(),
      payload: {
        measureId: M2,
        position: { numerator: 0, denominator: 1 },
        kind: "toCoda",
        targetResolutionPolicy: "allowUnresolved",
      },
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "u", start: 1 }),
    });
    expect(unresolved.ok).toBe(true);
    expect(unresolved.details!.mutation.targetUnresolved).toBe(true);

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
          d.code ===
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_NAVIGATION_TARGET_UNRESOLVED
      )
    ).toBe(true);
  });

  it("20. Duplicate unique-symbol rejection", () => {
    const first = runCommand(
      makeState(),
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        kind: "segno",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    const second = runCommand(
      first.state,
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M2,
        position: { numerator: 0, denominator: 1 },
        kind: "segno",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    expect(second.status).toBe("rejected");
    expect(
      second.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT
      )
    ).toBe(true);
  });

  it("21. No playback jump behavior", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bjumpGraph\b|\bexpandRepeats\b|Tone\.Transport/i);
      expect(src).not.toMatch(/\bschedulePlaybackJump\b|\bplaybackEngine\b/i);
      expect(src).not.toMatch(/from\s+["']react["']/);
      expect(src).not.toMatch(/zustand|useMusicStore/);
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
      idFactory: createSequentialEditingIdFactory({ prefix: "pb", start: 1 }),
    });
    expect(planned.details!.noPlaybackJump).toBe(true);
    expect(planned.details!.noRepeatExpansion).toBe(true);
  });

  it("22. One transaction/history/revision", () => {
    const result = runCommand(
      makeState(),
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "Z",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("23. Undo/Redo exact event IDs", () => {
    const applied = runCommand(
      makeState(),
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M2,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "Q",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    const eventId = applied.state.scoreEvents.rehearsalMarkEvents[0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreEvents.rehearsalMarkEvents).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.scoreEvents.rehearsalMarkEvents[0]!.id).toBe(eventId);
  });

  it("24. Full Score/Current Part synchronization", () => {
    const result = runCommand(
      makeState(),
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.rehearsalMarkEvents).toHaveLength(1);
    // Phase 3I.9 Full Score surface activation allowlists rehearsal/bar commands.
    expect(isFullScoreSurfaceMutationAllowed(ADD_REHEARSAL_MARK_V1)).toBe(
      true
    );
    expect(isFullScoreSurfaceMutationAllowed(SET_BAR_NUMBER_POLICY_V1)).toBe(
      true
    );
  });

  it("25. Save/load", () => {
    const withRehearsal = runCommand(
      makeState(),
      ADD_REHEARSAL_MARK_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "explicit",
        text: "A",
        enclosure: "box",
      } satisfies AddRehearsalMarkPayloadV1,
      adapter
    );
    const withNav = runCommand(
      withRehearsal.state,
      ADD_NAVIGATION_MARK_V1,
      {
        measureId: M2,
        position: { numerator: 0, denominator: 1 },
        kind: "fine",
      } satisfies AddNavigationMarkPayloadV1,
      adapter
    );
    const withPolicy = runCommand(
      withNav.state,
      SET_BAR_NUMBER_POLICY_V1,
      {
        policy: {
          mode: "everyNMeasures",
          interval: 5,
          startNumber: 1,
          pickupNumbering: "exclude",
          enclosure: "none",
        },
      } satisfies SetBarNumberPolicyPayloadV1,
      adapter
    );
    const serialized = JSON.stringify({
      scoreEvents: withPolicy.state.scoreEvents,
      barNumberPolicy: withPolicy.state.barNumberPolicy,
    });
    const loaded = JSON.parse(serialized) as {
      scoreEvents: typeof withPolicy.state.scoreEvents;
      barNumberPolicy: typeof withPolicy.state.barNumberPolicy;
    };
    expect(loaded.scoreEvents.rehearsalMarkEvents[0]?.label).toBe("A");
    expect(loaded.scoreEvents.navigationMarkEvents?.[0]?.kind).toBe("fine");
    expect(loaded.barNumberPolicy?.interval).toBe(5);
  });

  it("26. No per-bar-number canonical event collection", () => {
    const planned = planSetBarNumberPolicy({
      state: makeState(),
      payload: {
        policy: {
          mode: "everySystem",
          startNumber: 1,
          pickupNumbering: "exclude",
          enclosure: "none",
        },
      },
      expectedRevision: 0,
      currentRevision: 0,
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.noPerBarNumberEventCollection).toBe(true);
    const applied = runCommand(
      makeState(),
      SET_BAR_NUMBER_POLICY_V1,
      {
        policy: {
          mode: "everySystem",
          startNumber: 1,
          pickupNumbering: "exclude",
          enclosure: "none",
        },
      } satisfies SetBarNumberPolicyPayloadV1,
      adapter
    );
    expect(applied.state.scoreEvents.rehearsalMarkEvents).toHaveLength(0);
    expect(applied.state.scoreEvents.navigationMarkEvents ?? []).toHaveLength(0);
    // Policy lives on snapshot, not as one event per measure.
    expect(applied.state.barNumberPolicy).toBeDefined();
  });
});
