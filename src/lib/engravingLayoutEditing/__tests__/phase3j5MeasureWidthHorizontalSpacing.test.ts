/**
 * Phase 3J.5 — Measure width and horizontal spacing overrides.
 * No note-timing mutation. No Phase 3J.6. No React UI. No persisted x.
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
  executeEditTransactionWithHistory,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import {
  ENGRAVING_COMMAND_VERSION,
  ENGRAVING_DIAGNOSTIC_CODES,
  SET_HORIZONTAL_SPACING_POLICY_V1,
  SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
  SET_MEASURE_WIDTH_OVERRIDE_V1,
  createHorizontalSpacingDirectiveRegistry,
  crossSystemRelationFragmentRebuildRequired,
  deriveMeasureWidthContentHints,
  packMeasuresIntoSystemsFromWidths,
  pageCountFromPackedSystems,
  resolveMeasureWidth,
  type LayoutProfile,
} from "@/lib/engravingLayoutEditing";
import {
  asInstrumentId,
  asLayoutProfileId,
  asMeasureId,
  asNoteId,
  asStaffId,
} from "@/types/orchestralScore";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyExpressiveMarkState, asDynamicMarkId } from "@/types/expressiveMarks";

const MODULE_ROOT = join(process.cwd(), "src/lib/engravingLayoutEditing");
const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const M3 = asMeasureId("m-delta");
const PROFILE_FS = asLayoutProfileId("profile-full");
const PROFILE_PART = asLayoutProfileId("profile-part");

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

function baseTimeline() {
  return {
    measures: [
      { id: M0, order: 0, implicit: false },
      { id: M1, order: 1, implicit: false },
      { id: M2, order: 2, implicit: false },
      { id: M3, order: 3, implicit: false },
    ],
  };
}

function profiles(): LayoutProfile[] {
  return [
    {
      id: PROFILE_FS,
      kind: "fullScore",
      name: "Full Score",
      target: { type: "fullScore" },
      enabled: true,
    },
    {
      id: PROFILE_PART,
      kind: "part",
      name: "Part",
      target: { type: "custom" },
      enabled: true,
    },
  ];
}

function denseNotes(): { tracks: Tracks } {
  const tracks = emptyTracks();
  const notes = [];
  for (let i = 0; i < 10; i++) {
    notes.push(
      createNote({
        id: asNoteId(`n-${i}`),
        pitch: i % 2 === 0 ? "C#4" : "D4",
        duration: 0.25,
        velocity: 80,
        time: i * 0.25,
        instrument: "flute",
        track: "woodwinds",
      })
    );
  }
  tracks.woodwinds = notes;
  return { tracks };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    timeline: baseTimeline(),
    tracks: emptyTracks(),
    layoutProfiles: profiles(),
    engravingDirectives: [],
    ...overrides,
  };
}

function runCommand(input: {
  state: CommandBusHistoryState;
  type: string;
  payload: unknown;
  adapter: EditHistoryAdapter;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "j5",
    start: Number(revision) * 100 + 1,
  });
  return executeEditTransactionWithHistory({
    currentState: input.state,
    transaction: createEditTransaction({
      id: idFactory.nextTransactionId(),
      commands: [
        createEditCommandEnvelope({
          id: idFactory.nextCommandId(),
          type: input.type,
          version: ENGRAVING_COMMAND_VERSION,
          source: "system",
          payload: input.payload,
          expectedRevision: revision,
        }),
      ],
    }),
    context: createEditCommandContext({
      surface: "headless",
      currentRevision: revision,
      readOnly: false,
      idFactory,
    }),
    registry: createHorizontalSpacingDirectiveRegistry(),
    historyAdapter: input.adapter,
  });
}

function resolvedWidth(
  state: CommandBusHistoryState,
  measureId = M0,
  profileId = PROFILE_FS
) {
  return resolveMeasureWidth({
    layoutProfileId: profileId,
    directives: state.engravingDirectives ?? [],
    measureId,
    state,
  });
}

describe("Phase 3J.5 — measure width and horizontal spacing", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Minimum width", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "minimum",
          width: { unit: "staffSpace", value: 20 },
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const w = resolvedWidth(result.state);
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.widthStaffSpace).toBeGreaterThanOrEqual(20);
    expect(w.source).toBe("measureOverride");
    expect(w.policyType).toBe("minimum");
  });

  it("2. Preferred width", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "preferred",
          width: { unit: "staffSpace", value: 18 },
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const w = resolvedWidth(result.state);
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.widthStaffSpace).toBe(18);
    expect(w.policyType).toBe("preferred");
  });

  it("3. Fixed width", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "fixed",
          width: { unit: "staffSpace", value: 16 },
          overflowPolicy: "expandToFit",
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const w = resolvedWidth(result.state);
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.widthStaffSpace).toBe(16);
    expect(w.policyType).toBe("fixed");
  });

  it("4. Scale factor", () => {
    const auto = resolvedWidth(makeState());
    expect("rejected" in auto).toBe(false);
    if ("rejected" in auto) return;
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: { type: "scale", factor: 2 },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const w = resolvedWidth(result.state);
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.widthStaffSpace).toBeCloseTo(auto.automaticStaffSpace * 2, 5);
  });

  it("5. Invalid zero/negative width", () => {
    const zero = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "fixed",
          width: { unit: "staffSpace", value: 0 },
          overflowPolicy: "reject",
        },
      },
      adapter,
    });
    expect(zero.status).toBe("rejected");
    const neg = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "minimum",
          width: { unit: "staffSpace", value: -2 },
        },
      },
      adapter,
    });
    expect(neg.status).toBe("rejected");
    expect(
      neg.diagnostics.some(
        (d) =>
          d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MEASURE_WIDTH_INVALID
      )
    ).toBe(true);
  });

  it("6. Fixed-width overflow rejection", () => {
    const dense = denseNotes();
    const result = runCommand({
      state: makeState({ tracks: dense.tracks }),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "fixed",
          width: { unit: "staffSpace", value: 4.1 },
          overflowPolicy: "reject",
        },
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MEASURE_WIDTH_OVERFLOW_REJECTED
      )
    ).toBe(true);
  });

  it("7. Expand-to-fit behavior", () => {
    const dense = denseNotes();
    const result = runCommand({
      state: makeState({ tracks: dense.tracks }),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "fixed",
          width: { unit: "staffSpace", value: 4.1 },
          overflowPolicy: "expandToFit",
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const w = resolvedWidth(result.state);
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.expandedToFit).toBe(true);
    expect(w.widthStaffSpace).toBeGreaterThanOrEqual(w.safeMinimumStaffSpace);
  });

  it("8. Note-dense measure minimum", () => {
    const sparse = resolvedWidth(makeState());
    const dense = resolvedWidth(makeState({ tracks: denseNotes().tracks }));
    expect("rejected" in sparse).toBe(false);
    expect("rejected" in dense).toBe(false);
    if ("rejected" in sparse || "rejected" in dense) return;
    expect(dense.safeMinimumStaffSpace).toBeGreaterThan(
      sparse.safeMinimumStaffSpace
    );
    expect(dense.automaticStaffSpace).toBeGreaterThan(
      sparse.automaticStaffSpace
    );
  });

  it("9. Key/clef/meter event affects automatic width", () => {
    const base = resolvedWidth(makeState());
    const withEvents = resolvedWidth(
      makeState({
        scoreEvents: {
          ...EMPTY_SCORE_EVENTS,
          clefEvents: [
            {
              id: "clef-1",
              position: { measureId: M0, beat: 0 },
              clef: "bass",
            },
          ],
          keySignatureEvents: [
            {
              id: "key-1",
              position: { measureId: M0, beat: 0 },
              key: "D",
              mode: "major",
              fifths: 2,
            },
          ],
          timeSignatureEvents: [
            {
              id: "ts-1",
              position: { measureId: M0, beat: 0 },
              numerator: 3,
              denominator: 4,
            },
          ],
        },
      })
    );
    expect("rejected" in base).toBe(false);
    expect("rejected" in withEvents).toBe(false);
    if ("rejected" in base || "rejected" in withEvents) return;
    expect(withEvents.automaticStaffSpace).toBeGreaterThan(
      base.automaticStaffSpace
    );
    const hints = deriveMeasureWidthContentHints({
      measureId: M0,
      state: {
        timeline: baseTimeline(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [
            {
              id: "clef-1",
              position: { measureId: String(M0), beat: 0 },
              clef: "bass",
            },
          ],
          rehearsalMarkEvents: [],
        },
      },
    });
    expect(hints.hasClefChange).toBe(true);
  });

  it("10. Dynamic/text affects automatic width", () => {
    const base = resolvedWidth(makeState());
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics[asDynamicMarkId("dyn-1")] = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-1"),
      kind: "f",
      placement: "auto",
      origin: "explicit",
      anchor: {
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
      },
    };
    const withDyn = resolvedWidth(makeState({ expressiveMarks: expressive }));
    expect("rejected" in base).toBe(false);
    expect("rejected" in withDyn).toBe(false);
    if ("rejected" in base || "rejected" in withDyn) return;
    expect(withDyn.automaticStaffSpace).toBeGreaterThan(
      base.automaticStaffSpace
    );
  });

  it("11. Measure-range override", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M1,
        endMeasureId: M2,
        policy: {
          type: "preferred",
          width: { unit: "staffSpace", value: 22 },
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const w1 = resolvedWidth(result.state, M1);
    const w0 = resolvedWidth(result.state, M0);
    expect("rejected" in w1).toBe(false);
    expect("rejected" in w0).toBe(false);
    if ("rejected" in w1 || "rejected" in w0) return;
    expect(w1.source).toBe("measureRangeOverride");
    expect(w1.widthStaffSpace).toBe(22);
    expect(w0.source).toBe("automatic");
  });

  it("12. Explicit override precedence", () => {
    let state = makeState();
    state = runCommand({
      state,
      type: SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M0,
        endMeasureId: M2,
        policy: {
          type: "preferred",
          width: { unit: "staffSpace", value: 22 },
        },
      },
      adapter,
    }).state;
    state = runCommand({
      state,
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "preferred",
          width: { unit: "staffSpace", value: 14 },
        },
      },
      adapter,
    }).state;
    const w = resolvedWidth(state, M0);
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.source).toBe("measureOverride");
    expect(w.widthStaffSpace).toBe(14);
  });

  it("13. System repacking", () => {
    const narrow = new Map([
      [String(M0), 10],
      [String(M1), 10],
      [String(M2), 10],
      [String(M3), 10],
    ]);
    const wide = new Map([
      [String(M0), 30],
      [String(M1), 30],
      [String(M2), 30],
      [String(M3), 30],
    ]);
    const packedNarrow = packMeasuresIntoSystemsFromWidths({
      orderedMeasureIds: [M0, M1, M2, M3],
      widths: narrow,
      systemCapacityStaffSpace: 25,
    });
    const packedWide = packMeasuresIntoSystemsFromWidths({
      orderedMeasureIds: [M0, M1, M2, M3],
      widths: wide,
      systemCapacityStaffSpace: 25,
    });
    expect(packedWide.length).toBeGreaterThan(packedNarrow.length);
  });

  it("14. Page count update", () => {
    const systems = packMeasuresIntoSystemsFromWidths({
      orderedMeasureIds: [M0, M1, M2, M3],
      widths: new Map([
        [String(M0), 30],
        [String(M1), 30],
        [String(M2), 30],
        [String(M3), 30],
      ]),
      systemCapacityStaffSpace: 25,
    });
    expect(pageCountFromPackedSystems(systems.length, 2)).toBe(
      Math.ceil(systems.length / 2)
    );
  });

  it("15. Existing system break remains authoritative", () => {
    const packed = packMeasuresIntoSystemsFromWidths({
      orderedMeasureIds: [M0, M1, M2, M3],
      widths: new Map([
        [String(M0), 5],
        [String(M1), 5],
        [String(M2), 5],
        [String(M3), 5],
      ]),
      systemCapacityStaffSpace: 100,
      systemBreakBeforeIds: new Set([String(M2)]),
    });
    expect(packed).toHaveLength(2);
    expect(packed[0]!.measureIds.map(String)).toEqual([
      String(M0),
      String(M1),
    ]);
    expect(packed[1]!.measureIds.map(String)).toEqual([
      String(M2),
      String(M3),
    ]);
  });

  it("16. Keep-together remains authoritative", () => {
    const packed = packMeasuresIntoSystemsFromWidths({
      orderedMeasureIds: [M0, M1, M2, M3],
      widths: new Map([
        [String(M0), 20],
        [String(M1), 20],
        [String(M2), 5],
        [String(M3), 5],
      ]),
      systemCapacityStaffSpace: 25,
      requiredKeepTogether: [{ startMeasureId: M0, endMeasureId: M1 }],
    });
    expect(packed[0]!.measureIds.map(String)).toEqual([
      String(M0),
      String(M1),
    ]);
  });

  it("17. Cross-system relation fragments rebuild", () => {
    const before = packMeasuresIntoSystemsFromWidths({
      orderedMeasureIds: [M0, M1, M2, M3],
      widths: new Map([
        [String(M0), 10],
        [String(M1), 10],
        [String(M2), 10],
        [String(M3), 10],
      ]),
      systemCapacityStaffSpace: 25,
    });
    const after = packMeasuresIntoSystemsFromWidths({
      orderedMeasureIds: [M0, M1, M2, M3],
      widths: new Map([
        [String(M0), 30],
        [String(M1), 30],
        [String(M2), 30],
        [String(M3), 30],
      ]),
      systemCapacityStaffSpace: 25,
    });
    expect(
      crossSystemRelationFragmentRebuildRequired({
        beforeMembership: before,
        afterMembership: after,
      })
    ).toBe(true);
  });

  it("18. Rational note positions unchanged", () => {
    const dense = denseNotes();
    const times = dense.tracks.woodwinds.map((n) => n.time);
    const result = runCommand({
      state: makeState({ tracks: dense.tracks }),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "preferred",
          width: { unit: "staffSpace", value: 24 },
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.woodwinds.map((n) => n.time)).toEqual(times);
  });

  it("19. Note duration unchanged", () => {
    const dense = denseNotes();
    const durations = dense.tracks.woodwinds.map((n) => n.duration);
    const result = runCommand({
      state: makeState({ tracks: dense.tracks }),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: { type: "scale", factor: 1.5 },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.woodwinds.map((n) => n.duration)).toEqual(
      durations
    );
  });

  it("20. One history/revision", () => {
    const before = makeState();
    const result = runCommand({
      state: before,
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "preferred",
          width: { unit: "staffSpace", value: 15 },
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(
      Number(before.editRevision) + 1
    );
  });

  it("21. Undo/Redo exact directive IDs", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_HORIZONTAL_SPACING_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          proportionalSpacing: true,
          stretchToSystemWidth: true,
          finalSystemJustification: "stretch",
          shortLastSystemThreshold: 0.6,
        },
      },
      adapter,
    });
    expect(applied.status).toBe("applied");
    const id = applied.state.engravingDirectives![0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.engravingDirectives ?? []).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.engravingDirectives![0]!.id).toBe(id);
  });

  it("22. No persisted x-coordinate", () => {
    for (const path of readModuleSources()) {
      const src = stripComments(readFileSync(path, "utf8"));
      expect(src).not.toMatch(/\bpersist(?:ed)?X\b/i);
      expect(src).not.toMatch(/noteX\s*:/);
    }
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "preferred",
          width: { unit: "staffSpace", value: 15 },
        },
      },
      adapter,
    });
    const json = JSON.stringify(result.state.engravingDirectives);
    expect(json).not.toMatch(/"x"\s*:/);
    expect(json).not.toMatch(/noteX/);
  });

  it("23. Full Score/part profile isolation", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "preferred",
          width: { unit: "staffSpace", value: 19 },
        },
      },
      adapter,
    });
    const part = resolvedWidth(result.state, M0, PROFILE_PART);
    const full = resolvedWidth(result.state, M0, PROFILE_FS);
    expect("rejected" in part).toBe(false);
    expect("rejected" in full).toBe(false);
    if ("rejected" in part || "rejected" in full) return;
    expect(part.source).toBe("automatic");
    expect(full.widthStaffSpace).toBe(19);
  });

  it("24. No musical content mutation", () => {
    const dense = denseNotes();
    const before = makeState({
      tracks: dense.tracks,
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        tempoEvents: [
          {
            id: "t1",
            position: { measureId: M0, beat: 0 },
            bpm: 120,
          },
        ],
      },
    });
    const tracksJson = JSON.stringify(before.tracks);
    const eventsJson = JSON.stringify(before.scoreEvents);
    const result = runCommand({
      state: before,
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "minimum",
          width: { unit: "staffSpace", value: 12 },
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(JSON.stringify(result.state.tracks)).toBe(tracksJson);
    expect(JSON.stringify(result.state.scoreEvents)).toBe(eventsJson);
  });
});
