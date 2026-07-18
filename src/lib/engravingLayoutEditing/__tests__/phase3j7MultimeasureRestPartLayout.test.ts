/**
 * Phase 3J.7 — Multimeasure rests and part-specific layout directives.
 * Derived engraving only — no canonical rest notes, no PDF/extract, no 3J.8.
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
  DEFAULT_MULTIMEASURE_REST_SPLIT_AT,
  ENGRAVING_COMMAND_VERSION,
  ENGRAVING_DIAGNOSTIC_CODES,
  REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  REMOVE_PART_LAYOUT_DIRECTIVE_V1,
  SET_MULTIMEASURE_REST_POLICY_V1,
  SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  SET_PART_LAYOUT_DIRECTIVE_V1,
  assertNoCopiedMusicalContentInProfile,
  createMultimeasureRestDirectiveRegistry,
  remapEngravingDirectivesAfterStructuralEdit,
  resolveMultimeasureRestsForProfile,
  type EngravingDirective,
  type LayoutProfile,
  type MultimeasureRestPolicy,
} from "@/lib/engravingLayoutEditing";
import {
  asDynamicMarkId,
  emptyExpressiveMarkState,
} from "@/types/expressiveMarks";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  asInstrumentId,
  asLayoutProfileId,
  asMeasureId,
  asNoteId,
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";

const MODULE_ROOT = join(process.cwd(), "src/lib/engravingLayoutEditing");
const M0 = asMeasureId("m0");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const M3 = asMeasureId("m3");
const M4 = asMeasureId("m4");
const PROFILE_FS = asLayoutProfileId("profile-full");
const PROFILE_PART = asLayoutProfileId("profile-part");
const INST_FL = asInstrumentId("inst-fl");
const STAFF_FL = asStaffId("staff-fl");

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

function enabledPolicy(
  overrides?: Partial<MultimeasureRestPolicy>
): MultimeasureRestPolicy {
  const { splitAt: splitOverrides, ...rest } = overrides ?? {};
  return {
    enabled: true,
    minimumMeasureCount: 2,
    showCount: true,
    countStyle: "number",
    ...rest,
    splitAt: {
      ...DEFAULT_MULTIMEASURE_REST_SPLIT_AT,
      ...(splitOverrides ?? {}),
    },
  };
}

function instruments(): InstrumentDefinition[] {
  return [
    {
      id: INST_FL,
      templateKey: "flute",
      displayName: "Flute",
      shortName: "Fl",
      family: "woodwinds",
      scoreOrder: 1,
      staffTemplates: [{ staffIndex: 0, defaultClef: "treble", role: "main" }],
      supportsDivisi: false,
      supportsMultipleVoices: true,
      visible: true,
    },
  ];
}

function staves(): StaffDefinition[] {
  return [
    {
      id: STAFF_FL,
      instrumentId: INST_FL,
      staffIndex: 0,
      defaultClef: "treble",
      visible: true,
      showEmptyStaff: true,
    },
  ];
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
      name: "Flute Part",
      target: { type: "part", projectInstrumentId: INST_FL },
      enabled: true,
    },
  ];
}

function emptyScoreEvents() {
  return {
    tempoEvents: [...EMPTY_SCORE_EVENTS.tempoEvents],
    keySignatureEvents: [...EMPTY_SCORE_EVENTS.keySignatureEvents],
    timeSignatureEvents: [...EMPTY_SCORE_EVENTS.timeSignatureEvents],
    clefEvents: [...EMPTY_SCORE_EVENTS.clefEvents],
    rehearsalMarkEvents: [...(EMPTY_SCORE_EVENTS.rehearsalMarkEvents ?? [])],
    navigationMarkEvents: [
      ...(EMPTY_SCORE_EVENTS.navigationMarkEvents ?? []),
    ],
    annotationEvents: [...(EMPTY_SCORE_EVENTS.annotationEvents ?? [])],
    staffMeterContextEvents: [
      ...(EMPTY_SCORE_EVENTS.staffMeterContextEvents ?? []),
    ],
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    timeline: {
      measures: [
        { id: M0, order: 0, implicit: false },
        { id: M1, order: 1, implicit: false },
        { id: M2, order: 2, implicit: false },
        { id: M3, order: 3, implicit: false },
        { id: M4, order: 4, implicit: false },
      ],
    },
    tracks: emptyTracks(),
    noteRouting: emptyNoteRoutingState(),
    scoreEvents: emptyScoreEvents(),
    layoutProfiles: profiles(),
    engravingDirectives: [],
    scoreTopology: {
      instruments: instruments(),
      staves: staves(),
      groups: [],
      staffTrackMappings: [],
    },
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
    prefix: "j7",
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
    registry: createMultimeasureRestDirectiveRegistry(),
    historyAdapter: input.adapter,
  });
}

function enablePartMmR(
  state: CommandBusHistoryState,
  adapter: EditHistoryAdapter,
  policy?: Partial<MultimeasureRestPolicy>
) {
  return runCommand({
    state,
    type: SET_MULTIMEASURE_REST_POLICY_V1,
    payload: {
      layoutProfileId: PROFILE_PART,
      policy: enabledPolicy(policy),
    },
    adapter,
  });
}

function resolvePart(state: CommandBusHistoryState) {
  return resolveMultimeasureRestsForProfile({
    state,
    layoutProfileId: PROFILE_PART,
  });
}

function resolveFull(state: CommandBusHistoryState) {
  return resolveMultimeasureRestsForProfile({
    state,
    layoutProfileId: PROFILE_FS,
  });
}

function noteAtMeasure(
  tracks: Tracks,
  noteRouting = emptyNoteRoutingState(),
  measureOrder: number,
  id = "n-fl"
) {
  const note = createNote({
    id,
    pitch: "C5",
    duration: 1,
    velocity: 80,
    time: measureOrder * 4,
    instrument: "flute",
    track: "woodwinds",
  });
  tracks.woodwinds.push(note);
  noteRouting.assignments[note.id] = {
    noteId: asNoteId(note.id),
    staffId: STAFF_FL,
    origin: "explicit",
  };
  return { tracks, noteRouting };
}

describe("Phase 3J.7 — multimeasure rests and part layout directives", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Combine two empty measures", () => {
    const enabled = enablePartMmR(makeState(), adapter);
    expect(enabled.status).toBe("applied");
    const resolved = resolvePart(enabled.state);
    expect(resolved.enabled).toBe(true);
    expect(resolved.groups.length).toBeGreaterThanOrEqual(1);
    const g = resolved.groups[0]!;
    expect(g.startMeasureId).toBe(M0);
    expect(g.endMeasureId).toBe(M4);
    expect(g.measureCount).toBe(5);
    expect(resolved.canonicalRestNotesCreated).toBe(false);
  });

  it("2. Minimum count threshold", () => {
    const enabled = enablePartMmR(makeState(), adapter, {
      minimumMeasureCount: 3,
    });
    const withNote = makeState({
      engravingDirectives: enabled.state.engravingDirectives,
      layoutProfiles: enabled.state.layoutProfiles,
      ...noteAtMeasure(emptyTracks(), emptyNoteRoutingState(), 2, "n-mid"),
    });
    // M0-M1 empty (2 < 3), M2 has note, M3-M4 empty (2 < 3) → no groups
    const resolved = resolvePart(withNote);
    expect(resolved.groups).toHaveLength(0);

    const longEmpty = resolvePart(enabled.state);
    expect(longEmpty.groups[0]!.measureCount).toBeGreaterThanOrEqual(3);
  });

  it("3. Count display", () => {
    const numberStyle = enablePartMmR(makeState(), adapter, {
      showCount: true,
      countStyle: "number",
    });
    const n = resolvePart(numberStyle.state);
    expect(n.groups[0]!.countLabel).toBe("5");

    const rangeStyle = enablePartMmR(makeState(), adapter, {
      showCount: true,
      countStyle: "range",
    });
    const r = resolvePart(rangeStyle.state);
    expect(r.groups[0]!.countLabel).toBe("1–5");

    const hidden = enablePartMmR(makeState(), adapter, { showCount: false });
    expect(resolvePart(hidden.state).groups[0]!.countLabel).toBeNull();
  });

  it("4. Split at rehearsal mark", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          rehearsalMarkEvents: [
            {
              id: "reh-a",
              position: { measureId: String(M2), beat: 0 },
              label: "A",
            },
          ],
        },
      }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(
      true
    );
    expect(groups.some((g) => String(g.startMeasureId) === String(M2))).toBe(
      true
    );
  });

  it("5. Split at tempo change", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          tempoEvents: [
            {
              id: "t1",
              position: { measureId: String(M2), beat: 0 },
              bpm: 120,
            },
          ],
        },
      }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(
      true
    );
    expect(groups.some((g) => String(g.startMeasureId) === String(M2))).toBe(
      true
    );
  });

  it("6. Split at key change", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          keySignatureEvents: [
            {
              id: "k1",
              position: { measureId: String(M2), beat: 0 },
              key: "G",
              mode: "major",
            },
          ],
        },
      }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(
      true
    );
  });

  it("7. Split at meter change", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          timeSignatureEvents: [
            {
              id: "ts1",
              position: { measureId: String(M2), beat: 0 },
              numerator: 3,
              denominator: 4,
            },
          ],
        },
      }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(
      true
    );
  });

  it("8. Split at navigation mark", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          navigationMarkEvents: [
            {
              id: "nav1",
              position: { measureId: String(M2), beat: 0 },
              kind: "repeatText",
              label: "D.S.",
            },
          ],
        },
      }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(
      true
    );
  });

  it("9. Split at instrument change", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreTopology: {
          instruments: instruments(),
          staves: staves(),
          groups: [],
          staffTrackMappings: [],
          instrumentChanges: [
            {
              id: "ich-1" as never,
              projectInstrumentId: INST_FL,
              measureId: M2,
              position: { numerator: 0, denominator: 1 },
              fromRegistryInstrumentId: "flute" as never,
              toRegistryInstrumentId: "piccolo" as never,
            },
          ],
        },
      }),
      adapter
    );
    // Instrument change is both content + split — M2 not empty.
    const groups = resolvePart(enabled.state).groups;
    expect(
      groups.every(
        (g) =>
          String(g.startMeasureId) !== String(M2) &&
          String(g.endMeasureId) !== String(M2)
      )
    ).toBe(true);
  });

  it("10. Split at clef change", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          clefEvents: [
            {
              id: "clef1",
              position: { measureId: String(M2), beat: 0 },
              clef: "bass",
              staffId: String(STAFF_FL),
              instrumentId: String(INST_FL),
            },
          ],
        },
      }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(
      groups.every((g) => String(g.endMeasureId) !== String(M2))
    ).toBe(true);
    expect(
      groups.every((g) => String(g.startMeasureId) !== String(M2))
    ).toBe(true);
  });

  it("11. Split at system/page break policy", () => {
    const breakDirs: EngravingDirective[] = [
      {
        id: asMeasureId("brk-sys") as unknown as EngravingDirective["id"],
        layoutProfileId: PROFILE_PART,
        enabled: true,
        family: "systemBreak",
        scope: { type: "measure", measureId: M2 },
        payload: { anchor: { measureId: M2, edge: "before" as const } },
      },
    ];
    // Use proper engraving directive id brand via string cast through asLayoutProfileId pattern
    const sysBreak: EngravingDirective = {
      ...breakDirs[0]!,
      id: "ed-sys-break" as EngravingDirective["id"],
    };
    const enabled = enablePartMmR(
      makeState({ engravingDirectives: [sysBreak] }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(
      true
    );
    expect(groups.some((g) => String(g.startMeasureId) === String(M2))).toBe(
      true
    );
  });

  it("12. Note prevents combination", () => {
    const populated = noteAtMeasure(emptyTracks(), emptyNoteRoutingState(), 1);
    const enabled = enablePartMmR(
      makeState({
        tracks: populated.tracks,
        noteRouting: populated.noteRouting,
      }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(
      groups.every(
        (g) =>
          String(g.startMeasureId) !== String(M1) &&
          String(g.endMeasureId) !== String(M1)
      )
    ).toBe(true);
  });

  it("13. Dynamic/mark prevents combination", () => {
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics[String(asDynamicMarkId("dyn-1"))] = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-1"),
      anchor: {
        instrumentId: INST_FL,
        staffId: STAFF_FL,
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
      },
      kind: "f",
      placement: "below",
      origin: "explicit",
    };
    const enabled = enablePartMmR(
      makeState({ expressiveMarks: expressive }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(
      groups.every(
        (g) =>
          String(g.startMeasureId) !== String(M1) &&
          String(g.endMeasureId) !== String(M1)
      )
    ).toBe(true);
  });

  it("14. Annotation prevents combination", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          annotationEvents: [
            {
              id: "ann1",
              position: { measureId: String(M1), beat: 0 },
              text: "solo",
              category: "staffInstruction",
              scopeType: "staff",
              staffId: String(STAFF_FL),
              instrumentId: String(INST_FL),
            },
          ],
        },
      }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    expect(
      groups.every(
        (g) =>
          String(g.startMeasureId) !== String(M1) &&
          String(g.endMeasureId) !== String(M1)
      )
    ).toBe(true);
  });

  it("15. Local meter context prevents unsafe combination", () => {
    const enabled = enablePartMmR(
      makeState({
        timeline: {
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
              timeSignature: { numerator: 3, denominator: 4 },
            },
            {
              id: M2,
              order: 2,
              implicit: false,
              timeSignature: { numerator: 3, denominator: 4 },
            },
          ],
        },
      }),
      adapter
    );
    const groups = resolvePart(enabled.state).groups;
    // M1 has local meter change vs M0 → not empty; M1–M2 may combine if count>=2
    expect(
      groups.every((g) => String(g.startMeasureId) !== String(M0) || g.measureCount === 1)
    ).toBe(true);
    expect(
      groups.some(
        (g) =>
          String(g.startMeasureId) === String(M0) &&
          String(g.endMeasureId) === String(M1)
      )
    ).toBe(false);
  });

  it("16. Force-split range", () => {
    const enabled = enablePartMmR(makeState(), adapter);
    const split = runCommand({
      state: enabled.state,
      type: SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        startMeasureId: M2,
        endMeasureId: M2,
        kind: "forceSplit",
      },
      adapter,
    });
    expect(split.status).toBe("applied");
    const groups = resolvePart(split.state).groups;
    expect(groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(
      true
    );
    expect(groups.some((g) => String(g.startMeasureId) === String(M2))).toBe(
      true
    );
  });

  it("17. Force-combine safe range", () => {
    const enabled = enablePartMmR(makeState(), adapter, {
      minimumMeasureCount: 2,
    });
    // Insert a preventCombine on middle then forceCombine overlapping empties
    const combined = runCommand({
      state: enabled.state,
      type: SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        startMeasureId: M0,
        endMeasureId: M1,
        kind: "forceCombine",
      },
      adapter,
    });
    expect(combined.status).toBe("applied");
    const groups = resolvePart(combined.state).groups;
    expect(
      groups.some(
        (g) =>
          String(g.startMeasureId) === String(M0) &&
          String(g.endMeasureId) === String(M1) &&
          g.source === "forceCombine"
      )
    ).toBe(true);
  });

  it("18. Unsafe force-combine rejection", () => {
    const populated = noteAtMeasure(emptyTracks(), emptyNoteRoutingState(), 1);
    const enabled = enablePartMmR(
      makeState({
        tracks: populated.tracks,
        noteRouting: populated.noteRouting,
      }),
      adapter
    );
    const rejected = runCommand({
      state: enabled.state,
      type: SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        startMeasureId: M0,
        endMeasureId: M2,
        kind: "forceCombine",
      },
      adapter,
    });
    expect(rejected.status).toBe("rejected");
    const codes = (rejected.diagnostics ?? []).map((d) => d.code);
    expect(
      codes.some(
        (c) =>
          c === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_MMR_UNSAFE_COMBINE_REJECTED
      )
    ).toBe(true);
  });

  it("19. Full Score disabled by default", () => {
    const state = makeState();
    const resolved = resolveFull(state);
    expect(resolved.enabled).toBe(false);
    expect(resolved.groups).toHaveLength(0);
  });

  it("20. Part profile enabled independently", () => {
    const partOnly = enablePartMmR(makeState(), adapter);
    expect(resolvePart(partOnly.state).enabled).toBe(true);
    expect(resolveFull(partOnly.state).enabled).toBe(false);

    const viaPartLayout = runCommand({
      state: makeState(),
      type: SET_PART_LAYOUT_DIRECTIVE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        projectInstrumentId: INST_FL,
        enableMultimeasureRests: true,
      },
      adapter,
    });
    expect(viaPartLayout.status).toBe("applied");
    expect(resolvePart(viaPartLayout.state).enabled).toBe(true);
    expect(resolveFull(viaPartLayout.state).enabled).toBe(false);
  });

  it("21. No canonical rests created", () => {
    const before = makeState();
    const tracksJson = JSON.stringify(before.tracks);
    const enabled = enablePartMmR(before, adapter);
    expect(JSON.stringify(enabled.state.tracks)).toBe(tracksJson);
    const resolved = resolvePart(enabled.state);
    expect(resolved.canonicalRestNotesCreated).toBe(false);
    const restNotes = [
      ...enabled.state.tracks.woodwinds,
      ...enabled.state.tracks.strings,
      ...enabled.state.tracks.brass,
      ...enabled.state.tracks.percussion,
    ].filter((n) => n.pitch === "rest");
    expect(restNotes).toHaveLength(0);
  });

  it("22. No measure deletion", () => {
    const before = makeState();
    const measureIds = (before.timeline?.measures ?? []).map((m) =>
      String(m.id)
    );
    const enabled = enablePartMmR(before, adapter);
    expect(
      (enabled.state.timeline?.measures ?? []).map((m) => String(m.id))
    ).toEqual(measureIds);
    expect(resolvePart(enabled.state).measuresDeleted).toBe(false);
  });

  it("23. Structural insert/delete re-derives groups", () => {
    const enabled = enablePartMmR(makeState(), adapter);
    const before = resolvePart(enabled.state);
    expect(before.groups[0]!.measureCount).toBe(5);

    // Simulate delete of M2 — remap range overrides (none) and shrink timeline
    const remapped = remapEngravingDirectivesAfterStructuralEdit({
      directives: enabled.state.engravingDirectives ?? [],
      measureIdMap: { [String(M2)]: null },
    });
    const afterState: CommandBusHistoryState = {
      ...enabled.state,
      timeline: {
        measures: [
          { id: M0, order: 0, implicit: false },
          { id: M1, order: 1, implicit: false },
          { id: M3, order: 2, implicit: false },
          { id: M4, order: 3, implicit: false },
        ],
      },
      engravingDirectives: remapped.directives,
    };
    const after = resolvePart(afterState);
    expect(after.groups[0]!.measureCount).toBe(4);
    expect(after.groups[0]!.endMeasureId).toBe(M4);
  });

  it("24. One history/revision", () => {
    const before = makeState();
    const result = enablePartMmR(before, adapter);
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(
      Number(before.editRevision) + 1
    );
  });

  it("25. Undo/Redo exact directives", () => {
    const applied = enablePartMmR(makeState(), adapter);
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

  it("26. Save/load", () => {
    const applied = enablePartMmR(makeState(), adapter);
    const range = runCommand({
      state: applied.state,
      type: SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        startMeasureId: M0,
        endMeasureId: M1,
        kind: "preventCombine",
      },
      adapter,
    });
    const part = runCommand({
      state: range.state,
      type: SET_PART_LAYOUT_DIRECTIVE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        projectInstrumentId: INST_FL,
        allowPartOnlySystemBreaks: true,
        enableMultimeasureRests: true,
      },
      adapter,
    });
    const snapshot = {
      layoutProfiles: part.state.layoutProfiles,
      engravingDirectives: part.state.engravingDirectives,
    };
    const roundTrip = JSON.parse(JSON.stringify(snapshot));
    expect(roundTrip.engravingDirectives).toHaveLength(3);
    const reloaded = makeState({
      layoutProfiles: roundTrip.layoutProfiles,
      engravingDirectives: roundTrip.engravingDirectives,
    });
    expect(resolvePart(reloaded).enabled).toBe(true);
  });

  it("27. No content copy into part profile", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_PART_LAYOUT_DIRECTIVE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        projectInstrumentId: INST_FL,
        allowPartOnlySpacing: true,
        allowPartOnlyMeasureWidth: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const profile = result.state.layoutProfiles!.find(
      (p) => String(p.id) === String(PROFILE_PART)
    )!;
    const check = assertNoCopiedMusicalContentInProfile(profile);
    expect(check).toBe(true);
    const json = JSON.stringify(profile);
    expect(json).not.toMatch(/"notes"/);
    expect(json).not.toMatch(/"scoreEvents"/);
    expect(json).not.toMatch(/"tracks"/);
    const dir = result.state.engravingDirectives!.find(
      (d) => d.family === "partLayoutDirective"
    )!;
    expect(JSON.stringify(dir.payload)).not.toMatch(/"pitch"/);
  });

  it("28. Full Score/part layout isolation", () => {
    const partEnabled = enablePartMmR(makeState(), adapter);
    const fsEnabled = runCommand({
      state: partEnabled.state,
      type: SET_MULTIMEASURE_REST_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: enabledPolicy({ enabled: true }),
      },
      adapter,
    });
    expect(fsEnabled.status).toBe("applied");

    // Part-only forceSplit must not affect Full Score groups
    const split = runCommand({
      state: fsEnabled.state,
      type: SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        startMeasureId: M2,
        endMeasureId: M2,
        kind: "forceSplit",
      },
      adapter,
    });
    const partGroups = resolvePart(split.state).groups;
    const fullGroups = resolveFull(split.state).groups;
    expect(partGroups.length).toBeGreaterThan(1);
    expect(fullGroups).toHaveLength(1);
    expect(fullGroups[0]!.measureCount).toBe(5);

    const remove = runCommand({
      state: split.state,
      type: REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        directiveId: split.state.engravingDirectives!.find(
          (d) => d.family === "multimeasureRestRangeOverride"
        )!.id,
      },
      adapter,
    });
    expect(remove.status).toBe("applied");

    const removePart = runCommand({
      state: remove.state,
      type: REMOVE_PART_LAYOUT_DIRECTIVE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        directiveId: "missing" as EngravingDirective["id"],
      },
      adapter,
    });
    expect(removePart.status).toBe("rejected");
  });

  it("module stays free of React/Zustand/VexFlow and PDF extract", () => {
    for (const path of readModuleSources()) {
      const src = stripComments(readFileSync(path, "utf8"));
      expect(src).not.toMatch(/from ["']react["']/);
      expect(src).not.toMatch(/\b(zustand|useMusicStore)\b/);
      expect(src).not.toMatch(/\b(vexflow|VexFlow)\b/);
      expect(src).not.toMatch(/\bgeneratePdf\b/i);
      expect(src).not.toMatch(/\bextractPartFile\b/i);
    }
  });
});
