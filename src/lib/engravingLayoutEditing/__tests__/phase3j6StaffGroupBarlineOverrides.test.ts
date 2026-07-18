/**
 * Phase 3J.6 — Bracket, brace, barline, and staff-group overrides.
 * No ownership mutation. No Phase 3J.7. No React UI. No SVG geometry.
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
  REMOVE_STAFF_GROUP_OVERRIDE_V1,
  SET_BARLINE_OVERRIDE_V1,
  SET_STAFF_GROUP_OVERRIDE_V1,
  UPDATE_STAFF_GROUP_OVERRIDE_V1,
  createStaffGroupDirectiveRegistry,
  resolveBarlineOverrides,
  resolveStaffGroupOverrides,
  staffOrderFingerprint,
  staffOwnershipFingerprint,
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
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";

const MODULE_ROOT = join(process.cwd(), "src/lib/engravingLayoutEditing");
const M0 = asMeasureId("m-alpha");
const PROFILE_FS = asLayoutProfileId("profile-full");
const PROFILE_PART = asLayoutProfileId("profile-part");
const INST_PN = asInstrumentId("inst-pn");
const INST_HP = asInstrumentId("inst-hp");
const INST_FL = asInstrumentId("inst-fl");
const INST_OB = asInstrumentId("inst-ob");
const INST_VN = asInstrumentId("inst-vn");
const INST_VA = asInstrumentId("inst-va");
const STAFF_PN_UP = asStaffId("staff-pn-up");
const STAFF_PN_LO = asStaffId("staff-pn-lo");
const STAFF_HP_UP = asStaffId("staff-hp-up");
const STAFF_HP_LO = asStaffId("staff-hp-lo");
const STAFF_FL = asStaffId("staff-fl");
const STAFF_OB = asStaffId("staff-ob");
const STAFF_VN = asStaffId("staff-vn");
const STAFF_VA = asStaffId("staff-va");
const STAFF_VN_DIV = asStaffId("staff-vn-div");
const STAFF_FL_AUX = asStaffId("staff-fl-aux");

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
      id: INST_OB,
      templateKey: "oboe",
      displayName: "Oboe",
      shortName: "Ob",
      family: "woodwinds",
      scoreOrder: 2,
      staffTemplates: [{ staffIndex: 0, defaultClef: "treble", role: "main" }],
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
      scoreOrder: 3,
      staffTemplates: [
        { staffIndex: 0, defaultClef: "treble", role: "main" },
        { staffIndex: 1, defaultClef: "treble", role: "divisi" },
      ],
      supportsDivisi: true,
      supportsMultipleVoices: true,
      visible: true,
    },
    {
      id: INST_VA,
      templateKey: "viola",
      displayName: "Viola",
      shortName: "Va",
      family: "strings",
      scoreOrder: 4,
      staffTemplates: [{ staffIndex: 0, defaultClef: "alto", role: "main" }],
      supportsDivisi: false,
      supportsMultipleVoices: true,
      visible: true,
    },
    {
      id: INST_PN,
      templateKey: "piano",
      displayName: "Piano",
      shortName: "Pno",
      family: "keyboard",
      scoreOrder: 5,
      staffTemplates: [
        { staffIndex: 0, defaultClef: "treble", role: "upper" },
        { staffIndex: 1, defaultClef: "bass", role: "lower" },
      ],
      supportsDivisi: false,
      supportsMultipleVoices: true,
      visible: true,
    },
    {
      id: INST_HP,
      templateKey: "harp",
      displayName: "Harp",
      shortName: "Hp",
      family: "other",
      scoreOrder: 6,
      staffTemplates: [
        { staffIndex: 0, defaultClef: "treble", role: "upper" },
        { staffIndex: 1, defaultClef: "bass", role: "lower" },
      ],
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
    {
      id: STAFF_FL_AUX,
      instrumentId: INST_FL,
      staffIndex: 1,
      defaultClef: "treble",
      visible: true,
      showEmptyStaff: true,
    },
    {
      id: STAFF_OB,
      instrumentId: INST_OB,
      staffIndex: 0,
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
      id: STAFF_VN_DIV,
      instrumentId: INST_VN,
      staffIndex: 1,
      defaultClef: "treble",
      visible: true,
      showEmptyStaff: true,
    },
    {
      id: STAFF_VA,
      instrumentId: INST_VA,
      staffIndex: 0,
      defaultClef: "alto",
      visible: true,
      showEmptyStaff: true,
    },
    {
      id: STAFF_PN_UP,
      instrumentId: INST_PN,
      staffIndex: 0,
      defaultClef: "treble",
      visible: true,
      showEmptyStaff: true,
    },
    {
      id: STAFF_PN_LO,
      instrumentId: INST_PN,
      staffIndex: 1,
      defaultClef: "bass",
      visible: true,
      showEmptyStaff: true,
    },
    {
      id: STAFF_HP_UP,
      instrumentId: INST_HP,
      staffIndex: 0,
      defaultClef: "treble",
      visible: true,
      showEmptyStaff: true,
    },
    {
      id: STAFF_HP_LO,
      instrumentId: INST_HP,
      staffIndex: 1,
      defaultClef: "bass",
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
      name: "Part",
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
    timeline: {
      measures: [{ id: M0, order: 0, implicit: false }],
    },
    tracks: emptyTracks(),
    scoreEvents: {
      ...EMPTY_SCORE_EVENTS,
      // Repeat semantics live here — must remain untouched by barline overrides.
      navigationMarkEvents: [
        {
          id: "nav-rep",
          position: { measureId: M0, beat: 0 },
          kind: "repeatText",
          label: "D.C.",
        },
      ],
    },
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
    prefix: "j6",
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
    registry: createStaffGroupDirectiveRegistry(),
    historyAdapter: input.adapter,
  });
}

function allVisible(state: CommandBusHistoryState) {
  return (state.scoreTopology?.staves ?? []).map((s) => ({
    staffId: s.id,
    instrumentId: String(s.instrumentId),
  }));
}

describe("Phase 3J.6 — staff group and barline overrides", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Piano brace override", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_PN_UP, STAFF_PN_LO],
        connector: "brace",
        barlinePolicy: "connectMembers",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const resolved = resolveStaffGroupOverrides({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      orderedVisibleStaves: allVisible(result.state),
    });
    expect(resolved[0]?.connector).toBe("brace");
    expect(resolved[0]?.effectiveConnector).toBe("brace");
  });

  it("2. Harp brace override", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_HP_UP, STAFF_HP_LO],
        connector: "brace",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const resolved = resolveStaffGroupOverrides({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      orderedVisibleStaves: allVisible(result.state),
    });
    expect(resolved[0]?.connector).toBe("brace");
  });

  it("3. Woodwind bracket", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX, STAFF_OB],
        connector: "bracket",
        label: "Woodwinds",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const resolved = resolveStaffGroupOverrides({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      orderedVisibleStaves: allVisible(result.state),
    });
    expect(resolved[0]?.connector).toBe("bracket");
  });

  it("4. String bracket", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_VN, STAFF_VN_DIV, STAFF_VA],
        connector: "bracket",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      resolveStaffGroupOverrides({
        layoutProfileId: PROFILE_FS,
        directives: result.state.engravingDirectives ?? [],
        orderedVisibleStaves: allVisible(result.state),
      })[0]?.connector
    ).toBe("bracket");
  });

  it("5. Sub-bracket", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_VN, STAFF_VN_DIV],
        connector: "subBracket",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      (result.state.engravingDirectives ?? [])[0] &&
        "connector" in ((result.state.engravingDirectives ?? [])[0]!.payload ?? {})
        ? (result.state.engravingDirectives ?? [])[0]!.payload
        : null
    ).toMatchObject({ connector: "subBracket" });
  });

  it("6. Custom label", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX, STAFF_OB],
        connector: "bracket",
        label: "Ww.",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      resolveStaffGroupOverrides({
        layoutProfileId: PROFILE_FS,
        directives: result.state.engravingDirectives ?? [],
        orderedVisibleStaves: allVisible(result.state),
      })[0]?.label
    ).toBe("Ww.");
  });

  it("7. Short label", () => {
    let state = makeState();
    state = runCommand({
      state,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX, STAFF_OB],
        connector: "bracket",
        label: "Woodwinds",
        shortLabel: "Ww",
      },
      adapter,
    }).state;
    expect(state.engravingDirectives?.length).toBeGreaterThan(0);
    const id = state.engravingDirectives![0]!.id;
    state = runCommand({
      state,
      type: UPDATE_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        directiveId: id,
        shortLabel: "W.W.",
      },
      adapter,
    }).state;
    expect(
      resolveStaffGroupOverrides({
        layoutProfileId: PROFILE_FS,
        directives: state.engravingDirectives ?? [],
        orderedVisibleStaves: allVisible(state),
      })[0]?.shortLabel
    ).toBe("W.W.");
  });

  it("8. Non-contiguous member rejection", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_VN],
        connector: "bracket",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_NON_CONTIGUOUS
      )
    ).toBe(true);
  });

  it("9. Duplicate member rejection", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL],
        connector: "bracket",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_DUPLICATE_MEMBERS
      )
    ).toBe(true);
  });

  it("10. Overlap conflict rejection", () => {
    let state = makeState();
    state = runCommand({
      state,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX, STAFF_OB],
        connector: "bracket",
      },
      adapter,
    }).state;
    const conflict = runCommand({
      state,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_OB, STAFF_VN],
        connector: "bracket",
      },
      adapter,
    });
    // OB+VN may also be non-contiguous; either rejection is acceptable.
    expect(conflict.status).toBe("rejected");
    expect(
      conflict.diagnostics.some(
        (d) =>
          d.code ===
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_OVERLAP_CONFLICT ||
          d.code ===
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_NON_CONTIGUOUS
      )
    ).toBe(true);

    // Contiguous partial overlap: FL+AUX vs FL+AUX+OB
    const overlap = runCommand({
      state,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX],
        connector: "subBracket",
      },
      adapter,
    });
    expect(overlap.status).toBe("rejected");
    expect(
      overlap.diagnostics.some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_STAFF_GROUP_OVERLAP_CONFLICT
      )
    ).toBe(true);
  });

  it("11. Staff ownership unchanged", () => {
    const before = makeState();
    const fp = staffOwnershipFingerprint(
      before.scoreTopology!.staves.map((s) => ({
        id: s.id,
        instrumentId: String(s.instrumentId),
      }))
    );
    const result = runCommand({
      state: before,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_PN_UP, STAFF_PN_LO],
        connector: "none",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      staffOwnershipFingerprint(
        result.state.scoreTopology!.staves.map((s) => ({
          id: s.id,
          instrumentId: String(s.instrumentId),
        }))
      )
    ).toBe(fp);
  });

  it("12. Staff order unchanged", () => {
    const before = makeState();
    const order = staffOrderFingerprint(
      before.scoreTopology!.staves.map((s) => s.id)
    );
    const result = runCommand({
      state: before,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_VN, STAFF_VN_DIV],
        connector: "subBracket",
      },
      adapter,
    });
    expect(
      staffOrderFingerprint(result.state.scoreTopology!.staves.map((s) => s.id))
    ).toBe(order);
  });

  it("13. Connected barline", () => {
    let state = makeState();
    state = runCommand({
      state,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX, STAFF_OB],
        connector: "bracket",
        barlinePolicy: "connectMembers",
      },
      adapter,
    }).state;
    expect(state.engravingDirectives?.length).toBeGreaterThan(0);
    const groupId = state.engravingDirectives![0]!.id;
    state = runCommand({
      state,
      type: SET_BARLINE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        mode: "connectMembers",
        groupDirectiveId: groupId,
      },
      adapter,
    }).state;
    const bars = resolveBarlineOverrides({
      layoutProfileId: PROFILE_FS,
      directives: state.engravingDirectives ?? [],
      orderedVisibleStaves: allVisible(state),
    });
    expect(bars.some((b) => b.connects)).toBe(true);
  });

  it("14. Independent barline", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_BARLINE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        mode: "independent",
        staffIds: [STAFF_FL, STAFF_FL_AUX],
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const bars = resolveBarlineOverrides({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      orderedVisibleStaves: allVisible(result.state),
    });
    expect(bars[0]?.connects).toBe(false);
    expect(bars[0]?.mode).toBe("independent");
  });

  it("15. Barline break between groups", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_BARLINE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        mode: "breakBefore",
        staffIds: [STAFF_VN],
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const bars = resolveBarlineOverrides({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      orderedVisibleStaves: allVisible(result.state),
    });
    expect(String(bars[0]?.breakBeforeStaffId)).toBe(String(STAFF_VN));
  });

  it("16. Repeat semantics unchanged", () => {
    const before = makeState();
    const nav = JSON.stringify(before.scoreEvents.navigationMarkEvents);
    const result = runCommand({
      state: before,
      type: SET_BARLINE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        mode: "connectThroughFamily",
        staffIds: [STAFF_VN, STAFF_VA],
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(JSON.stringify(result.state.scoreEvents.navigationMarkEvents)).toBe(
      nav
    );
  });

  it("17. Hidden member resolution", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX, STAFF_OB],
        connector: "bracket",
      },
      adapter,
    });
    const resolved = resolveStaffGroupOverrides({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      orderedVisibleStaves: [
        { staffId: STAFF_FL },
        { staffId: STAFF_OB },
      ],
    });
    expect(resolved[0]?.visibleMemberStaffIds.map(String)).toEqual([
      String(STAFF_FL),
      String(STAFF_OB),
    ]);
    expect(resolved[0]?.effectiveConnector).toBe("bracket");
    expect(resolved[0]?.memberStaffIds).toHaveLength(3);
  });

  it("18. Single surviving staff behavior", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_PN_UP, STAFF_PN_LO],
        connector: "brace",
      },
      adapter,
    });
    const resolved = resolveStaffGroupOverrides({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      orderedVisibleStaves: [{ staffId: STAFF_PN_UP }],
    });
    expect(resolved[0]?.effectiveConnector).toBe("none");
    expect(resolved[0]?.suppressedForSingleSurvivor).toBe(true);
    expect(resolved[0]?.connector).toBe("brace");
  });

  it("19. Divisi group", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_VN, STAFF_VN_DIV],
        connector: "subBracket",
        label: "Vn div.",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      resolveStaffGroupOverrides({
        layoutProfileId: PROFILE_FS,
        directives: result.state.engravingDirectives ?? [],
        orderedVisibleStaves: allVisible(result.state),
      })[0]?.visibleMemberStaffIds
    ).toHaveLength(2);
  });

  it("20. Auxiliary staff group", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX],
        connector: "bracket",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      (result.state.engravingDirectives ?? [])[0]?.payload
    ).toMatchObject({
      memberStaffIds: [STAFF_FL, STAFF_FL_AUX],
    });
  });

  it("21. One history/revision", () => {
    const before = makeState();
    const result = runCommand({
      state: before,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_HP_UP, STAFF_HP_LO],
        connector: "brace",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(
      Number(before.editRevision) + 1
    );
  });

  it("22. Undo/Redo exact IDs", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_PN_UP, STAFF_PN_LO],
        connector: "brace",
      },
      adapter,
    });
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

  it("23. No SVG geometry persisted", () => {
    for (const path of readModuleSources()) {
      const src = stripComments(readFileSync(path, "utf8"));
      expect(src).not.toMatch(/\bSVGPath\b/);
      expect(src).not.toMatch(/barlinePath\s*:/);
      expect(src).not.toMatch(/connectorY\s*:/);
    }
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX],
        connector: "bracket",
      },
      adapter,
    });
    const json = JSON.stringify(result.state.engravingDirectives);
    expect(json).not.toMatch(/"x"\s*:/);
    expect(json).not.toMatch(/"y"\s*:/);
    expect(json).not.toMatch(/svg/i);
  });

  it("24. Full Score/part profile isolation", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_FL_AUX, STAFF_OB],
        connector: "bracket",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      resolveStaffGroupOverrides({
        layoutProfileId: PROFILE_PART,
        directives: result.state.engravingDirectives ?? [],
        orderedVisibleStaves: allVisible(result.state),
      })
    ).toHaveLength(0);
    expect(
      resolveStaffGroupOverrides({
        layoutProfileId: PROFILE_FS,
        directives: result.state.engravingDirectives ?? [],
        orderedVisibleStaves: allVisible(result.state),
      })
    ).toHaveLength(1);

    // Remove path covered
    const removed = runCommand({
      state: result.state,
      type: REMOVE_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        directiveId: result.state.engravingDirectives![0]!.id,
      },
      adapter,
    });
    expect(removed.status).toBe("applied");
    expect(removed.state.engravingDirectives ?? []).toHaveLength(0);
  });
});
