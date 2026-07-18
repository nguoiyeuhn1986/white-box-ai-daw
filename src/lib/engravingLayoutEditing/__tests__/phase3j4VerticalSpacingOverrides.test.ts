/**
 * Phase 3J.4 — Staff, system, and family spacing overrides.
 * No measure-width. No Phase 3J.5. No React UI. No persisted y-coordinates.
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
  CANONICAL_VERTICAL_SPACING_DEFAULTS,
  ENGRAVING_COMMAND_VERSION,
  ENGRAVING_DIAGNOSTIC_CODES,
  SET_FAMILY_SPACING_OVERRIDE_V1,
  SET_SYSTEM_SPACING_POLICY_V1,
  SET_VERTICAL_SPACING_OVERRIDE_V1,
  createSpacingDirectiveRegistry,
  estimateSystemHeightStaffSpace,
  planSetVerticalSpacingOverride,
  recalculateContinuousExtentFromVerticalSpacing,
  recalculatePageCountFromVerticalSpacing,
  resolveVerticalSpacingGap,
  resolveVisibleStaffGaps,
  type LayoutProfile,
} from "@/lib/engravingLayoutEditing";
import {
  asInstrumentId,
  asLayoutProfileId,
  asMeasureId,
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { emptyTracks } from "@/types/music";

const MODULE_ROOT = join(process.cwd(), "src/lib/engravingLayoutEditing");
const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const PROFILE_FS = asLayoutProfileId("profile-full");
const PROFILE_PART = asLayoutProfileId("profile-part");
const INST_FL = asInstrumentId("inst-fl");
const INST_VN = asInstrumentId("inst-vn");
const STAFF_FL = asStaffId("staff-fl");
const STAFF_VN = asStaffId("staff-vn");
const STAFF_DIV = asStaffId("staff-vn-div");
const STAFF_AUX = asStaffId("staff-fl-aux");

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
    ],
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
      staffTemplates: [
        { staffIndex: 0, defaultClef: "treble", role: "main" },
        { staffIndex: 1, defaultClef: "treble", role: "auxiliary" },
      ],
      supportsDivisi: false,
      supportsMultipleVoices: true,
      visible: true,
    },
    {
      id: INST_VN,
      templateKey: "violin",
      displayName: "Violin I",
      shortName: "Vn I",
      family: "strings",
      scoreOrder: 2,
      staffTemplates: [
        { staffIndex: 0, defaultClef: "treble", role: "main" },
        { staffIndex: 1, defaultClef: "treble", role: "divisi" },
      ],
      supportsDivisi: true,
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
    {
      id: STAFF_AUX,
      instrumentId: INST_FL,
      staffIndex: 1,
      defaultClef: "treble",
      visible: true,
      showEmptyStaff: true,
    },
    {
      id: STAFF_VN,
      instrumentId: INST_VN,
      staffIndex: 0,
      defaultClef: "treble",
      visible: true,
      showEmptyStaff: true,
    },
    {
      id: STAFF_DIV,
      instrumentId: INST_VN,
      staffIndex: 1,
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
    prefix: "j4",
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
    registry: createSpacingDirectiveRegistry(),
    historyAdapter: input.adapter,
  });
}

describe("Phase 3J.4 — vertical spacing overrides", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Gap after staff", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 4 },
        mode: "set",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      target: { type: "afterStaff", staffId: STAFF_FL },
    });
    expect(gap.valueStaffSpace).toBe(4);
    expect(gap.source).toBe("staffOverride");
  });

  it("2. Gap between explicit staff pair", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: {
          type: "betweenStaves",
          upperStaffId: STAFF_FL,
          lowerStaffId: STAFF_VN,
        },
        spacing: { unit: "staffSpace", value: 5 },
        mode: "set",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      target: {
        type: "betweenStaves",
        upperStaffId: STAFF_FL,
        lowerStaffId: STAFF_VN,
      },
    });
    expect(gap.valueStaffSpace).toBe(5);
    expect(gap.source).toBe("pairOverride");
  });

  it("3. Family gap override", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_FAMILY_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        familyId: "woodwinds",
        spacing: { unit: "staffSpace", value: 6 },
        mode: "set",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      target: { type: "afterFamily", familyId: "woodwinds" },
    });
    expect(gap.valueStaffSpace).toBe(6);
    expect(gap.source).toBe("familyOverride");
  });

  it("4. System spacing override", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_SYSTEM_SPACING_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          betweenSystems: { unit: "staffSpace", value: 10 },
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      target: { type: "betweenSystems", boundaryMeasureId: M1 },
    });
    expect(gap.valueStaffSpace).toBe(10);
    expect(gap.source).toBe("systemPolicy");
  });

  it("5. First-system top offset", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_SYSTEM_SPACING_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          firstSystemTop: { unit: "staffSpace", value: 8 },
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      target: { type: "firstSystemTop" },
    });
    expect(gap.valueStaffSpace).toBe(8);
    expect(gap.source).toBe("systemPolicy");
  });

  it("6. Staff-space unit", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 3.25 },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const d = (result.state.engravingDirectives ?? [])[0]!;
    expect(JSON.stringify(d)).toContain("staffSpace");
    expect(JSON.stringify(d)).not.toMatch(/"unit":"pixel"/);
  });

  it("7. Millimeter system/page unit", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_SYSTEM_SPACING_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          betweenSystems: { unit: "millimeter", value: 12 },
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      target: { type: "betweenSystems", boundaryMeasureId: M1 },
    });
    expect(gap.valueStaffSpace).toBe(12);
  });

  it("8. Invalid negative spacing rejection", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: -1 },
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_NEGATIVE_REJECTED ||
          d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_UNIT_INVALID
      )
    ).toBe(true);
  });

  it("9. Excessive value validation", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 60 },
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_EXCESSIVE ||
          d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_UNIT_INVALID
      )
    ).toBe(true);
  });

  it("10. Set vs add mode", () => {
    const setResult = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 3 },
        mode: "set",
      },
      adapter,
    });
    expect(setResult.status).toBe("applied");
    const setGap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: setResult.state.engravingDirectives ?? [],
      target: { type: "afterStaff", staffId: STAFF_FL },
    });
    expect(setGap.valueStaffSpace).toBe(3);

    const addResult = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_VN },
        spacing: { unit: "staffSpace", value: 1 },
        mode: "add",
      },
      adapter,
    });
    expect(addResult.status).toBe("applied");
    const addGap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: addResult.state.engravingDirectives ?? [],
      target: { type: "afterStaff", staffId: STAFF_VN },
    });
    expect(addGap.valueStaffSpace).toBe(
      CANONICAL_VERTICAL_SPACING_DEFAULTS.afterStaff + 1
    );
  });

  it("11. Pair override precedence", () => {
    let state = makeState();
    state = runCommand({
      state,
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 4 },
      },
      adapter,
    }).state;
    state = runCommand({
      state,
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: {
          type: "betweenStaves",
          upperStaffId: STAFF_FL,
          lowerStaffId: STAFF_VN,
        },
        spacing: { unit: "staffSpace", value: 7 },
      },
      adapter,
    }).state;
    const { betweenGaps } = resolveVisibleStaffGaps({
      layoutProfileId: PROFILE_FS,
      directives: state.engravingDirectives ?? [],
      visibleStaves: [
        { staffId: STAFF_FL, family: "woodwinds" },
        { staffId: STAFF_VN, family: "strings" },
      ],
    });
    expect(betweenGaps[0]?.source).toBe("pairOverride");
    expect(betweenGaps[0]?.valueStaffSpace).toBe(7);
  });

  it("12. Family override precedence", () => {
    let state = makeState();
    state = runCommand({
      state,
      type: SET_SYSTEM_SPACING_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: { betweenSystems: { unit: "staffSpace", value: 9 } },
      },
      adapter,
    }).state;
    state = runCommand({
      state,
      type: SET_FAMILY_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        familyId: "woodwinds",
        spacing: { unit: "staffSpace", value: 5.5 },
      },
      adapter,
    }).state;
    const familyGap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: state.engravingDirectives ?? [],
      target: { type: "afterFamily", familyId: "woodwinds" },
    });
    expect(familyGap.source).toBe("familyOverride");
    expect(familyGap.valueStaffSpace).toBe(5.5);
  });

  it("13. Hidden staff removes phantom gap", () => {
    const state = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_AUX },
        spacing: { unit: "staffSpace", value: 9 },
      },
      adapter,
    }).state;
    // AUX is hidden — only FL and VN visible; no phantom gap for AUX.
    const { betweenGaps, gapsAfterStaff } = resolveVisibleStaffGaps({
      layoutProfileId: PROFILE_FS,
      directives: state.engravingDirectives ?? [],
      visibleStaves: [
        { staffId: STAFF_FL, family: "woodwinds" },
        { staffId: STAFF_VN, family: "strings" },
      ],
    });
    expect(gapsAfterStaff.has(String(STAFF_AUX))).toBe(false);
    expect(betweenGaps).toHaveLength(1);
    expect(betweenGaps[0]?.valueStaffSpace).not.toBe(9);
  });

  it("14. Divisi staff target", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_DIV },
        spacing: { unit: "staffSpace", value: 3 },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      target: { type: "afterStaff", staffId: STAFF_DIV },
    });
    expect(gap.valueStaffSpace).toBe(3);
  });

  it("15. Auxiliary staff target", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "beforeStaff", staffId: STAFF_AUX },
        spacing: { unit: "staffSpace", value: 2.5 },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      target: { type: "beforeStaff", staffId: STAFF_AUX },
    });
    expect(gap.valueStaffSpace).toBe(2.5);
  });

  it("16. Collision-safe minimum", () => {
    const planned = planSetVerticalSpacingOverride({
      state: makeState(),
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 0.5 },
        mode: "set",
        collisionPolicy: "minimumSafe",
      },
      expectedRevision: 0,
      currentRevision: 0,
      collisionContext: { hasDynamicsOrText: true, hasHairpins: true },
    });
    expect(planned.ok).toBe(true);
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: planned.details!.nextDirectives,
      target: { type: "afterStaff", staffId: STAFF_FL },
      collisionContext: { hasDynamicsOrText: true, hasHairpins: true },
      collisionPolicy: "minimumSafe",
    });
    expect(gap.clamped).toBe(true);
    expect(gap.valueStaffSpace).toBeGreaterThanOrEqual(
      CANONICAL_VERTICAL_SPACING_DEFAULTS.minimumSafeStaffGap
    );
  });

  it("17. Strict collision rejection", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 0.25 },
        mode: "set",
        collisionPolicy: "strict",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_SPACING_COLLISION_REJECTED
      )
    ).toBe(true);
  });

  it("18. Page count recalculation", () => {
    const base = recalculatePageCountFromVerticalSpacing({
      systemHeightsStaffSpace: [20, 20, 20],
      betweenSystemGapsStaffSpace: [7, 7],
      firstSystemTopStaffSpace: 4,
      finalSystemBottomStaffSpace: 4,
      usablePageHeightStaffSpace: 50,
    });
    const wider = recalculatePageCountFromVerticalSpacing({
      systemHeightsStaffSpace: [20, 20, 20],
      betweenSystemGapsStaffSpace: [14, 14],
      firstSystemTopStaffSpace: 4,
      finalSystemBottomStaffSpace: 4,
      usablePageHeightStaffSpace: 50,
    });
    expect(wider.pageCount).toBeGreaterThanOrEqual(base.pageCount);
  });

  it("19. Continuous extent recalculation", () => {
    const tight = recalculateContinuousExtentFromVerticalSpacing({
      systemHeightsStaffSpace: [20, 20],
      betweenSystemGapsStaffSpace: [7],
      firstSystemTopStaffSpace: 4,
      finalSystemBottomStaffSpace: 4,
    });
    const loose = recalculateContinuousExtentFromVerticalSpacing({
      systemHeightsStaffSpace: [20, 20],
      betweenSystemGapsStaffSpace: [14],
      firstSystemTopStaffSpace: 4,
      finalSystemBottomStaffSpace: 4,
    });
    expect(loose.extentStaffSpace).toBeGreaterThan(tight.extentStaffSpace);
    expect(loose.extentMillimeters).toBeGreaterThan(tight.extentMillimeters);
  });

  it("20. One history/revision", () => {
    const before = makeState();
    const result = runCommand({
      state: before,
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 3 },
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
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 3 },
      },
      adapter,
    });
    expect(applied.status).toBe("applied");
    const id = String((applied.state.engravingDirectives ?? [])[0]?.id);
    expect(id.length).toBeGreaterThan(0);

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.engravingDirectives ?? []).toHaveLength(0);

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(String((redone.state.engravingDirectives ?? [])[0]?.id)).toBe(id);
  });

  it("22. No persisted y-coordinate", () => {
    for (const path of readModuleSources()) {
      const src = stripComments(readFileSync(path, "utf8"));
      expect(src).not.toMatch(/\bpersist(?:ed)?Y\b/i);
      expect(src).not.toMatch(/staffY\s*:/);
      expect(src).not.toMatch(/"y"\s*:\s*\d/);
    }
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 3 },
      },
      adapter,
    });
    const json = JSON.stringify(result.state.engravingDirectives);
    expect(json).not.toMatch(/"y"\s*:/);
    expect(json).not.toMatch(/staffY/);
  });

  it("23. No musical content mutation", () => {
    const before = makeState();
    const tracksJson = JSON.stringify(before.tracks);
    const topologyJson = JSON.stringify(before.scoreTopology);
    const result = runCommand({
      state: before,
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 3 },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(JSON.stringify(result.state.tracks)).toBe(tracksJson);
    expect(JSON.stringify(result.state.scoreTopology)).toBe(topologyJson);
  });

  it("24. Full Score/part profile isolation", () => {
    let state = makeState();
    state = runCommand({
      state,
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 5 },
      },
      adapter,
    }).state;
    const partGap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_PART,
      directives: state.engravingDirectives ?? [],
      target: { type: "afterStaff", staffId: STAFF_FL },
    });
    expect(partGap.source).toBe("canonicalDefault");
    expect(partGap.valueStaffSpace).toBe(
      CANONICAL_VERTICAL_SPACING_DEFAULTS.afterStaff
    );
    const fsGap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: state.engravingDirectives ?? [],
      target: { type: "afterStaff", staffId: STAFF_FL },
    });
    expect(fsGap.valueStaffSpace).toBe(5);

    // Sanity: estimateSystemHeight uses gaps without y.
    const height = estimateSystemHeightStaffSpace({
      visibleStaffCount: 2,
      betweenGaps: [{ valueStaffSpace: 5, source: "pairOverride", clamped: false }],
    });
    expect(height).toBeGreaterThan(5);
  });
});
