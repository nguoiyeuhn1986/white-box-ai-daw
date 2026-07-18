/**
 * Phase 3J.2 — System breaks, page breaks, and measure grouping directives.
 * No visibility/spacing. No Phase 3J.3. No React UI.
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
  ADD_PAGE_BREAK_V1,
  ADD_SYSTEM_BREAK_V1,
  BREAK_PRECEDENCE,
  ENGRAVING_COMMAND_VERSION,
  ENGRAVING_DIAGNOSTIC_CODES,
  REMOVE_KEEP_MEASURES_TOGETHER_V1,
  REMOVE_SYSTEM_BREAK_V1,
  SET_KEEP_MEASURES_TOGETHER_V1,
  collectKeepTogetherGroups,
  createBreakDirectiveRegistry,
  materializeMeasureBreakFlags,
  measuresPerSystemWithKeepTogether,
  remapEngravingDirectivesAfterStructuralEdit,
  resolveBreakFlagsForProfile,
  type LayoutProfile,
} from "@/lib/engravingLayoutEditing";
import {
  asInstrumentId,
  asLayoutProfileId,
  asMeasureId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyTracks } from "@/types/music";
import {
  buildContinuousViewLayout,
  CONTINUOUS_EXPLICIT_PAGE_BREAK_GAP,
  CONTINUOUS_SYSTEM_GAP,
} from "@/lib/engraving/continuousViewLayout";
import {
  buildEngravedSystemPlans,
  packSystemsIntoPages,
} from "@/lib/engraving/engravedSystemPlan";

const MODULE_ROOT = join(process.cwd(), "src/lib/engravingLayoutEditing");
const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const M3 = asMeasureId("m-delta");
const PROFILE_FS = asLayoutProfileId("profile-full");
const PROFILE_PART = asLayoutProfileId("profile-part");
const INST = asInstrumentId("inst-fl");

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
      target: { type: "part", projectInstrumentId: INST },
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
    prefix: "j2",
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
    registry: createBreakDirectiveRegistry(),
    historyAdapter: input.adapter,
  });
}

function plansFromState(
  state: CommandBusHistoryState,
  profileId = PROFILE_FS
) {
  const measures = materializeMeasureBreakFlags({
    layoutProfileId: profileId,
    measures: state.timeline!.measures,
    directives: state.engravingDirectives ?? [],
  });
  return buildEngravedSystemPlans({
    measureCount: measures.length,
    measures,
    allNotes: [],
    measureBeats: 4,
    renderStaves: [
      {
        staffId: asStaffId("staff-fl"),
        instrumentId: INST,
        staffIndex: 0,
        clef: "treble",
        family: "woodwinds",
        displayName: "Flute",
        shortName: "Fl",
        visible: true,
        scoreOrder: 1,
        role: "main",
        noteIds: [],
        transposition: {
          direction: "writtenToConcert",
          chromaticSemitones: 0,
          diatonicSteps: 0,
          displayName: "Concert",
          keySignatureFifthsOffset: 0,
        },
        transpositionSource: "defaultConcert",
      },
    ],
    groups: [],
  });
}

describe("Phase 3J.2 — system/page breaks and keep-together", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Add system break before measure", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M2,
        edge: "before",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const flags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    expect(flags.find((f) => f.measureId === M2)?.systemBreakBefore).toBe(
      true
    );
  });

  it("2. Add system break after measure", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M1,
        edge: "after",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const flags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    // after M1 → break before M2
    expect(flags.find((f) => f.measureId === M2)?.systemBreakBefore).toBe(
      true
    );
  });

  it("3. Remove system break", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const id = added.state.engravingDirectives![0]!.id;
    const removed = runCommand({
      state: added.state,
      type: REMOVE_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, directiveId: id },
      adapter,
    });
    expect(removed.status).toBe("applied");
    expect(removed.state.engravingDirectives).toHaveLength(0);
  });

  it("4. Add page break", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.transactionResult.changeSet).toBeDefined();
    expect(
      result.state.engravingDirectives!.some((d) => d.family === "pageBreak")
    ).toBe(true);
  });

  it("5. Page break implies system boundary", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const flags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    const f = flags.find((x) => x.measureId === M2)!;
    expect(f.pageBreakBefore).toBe(true);
    expect(f.systemBreakBefore).toBe(true);
    expect(BREAK_PRECEDENCE.pageBreak).toBeLessThan(
      BREAK_PRECEDENCE.systemBreak
    );
  });

  it("6. Continuous mode respects semantic boundary", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const systems = plansFromState(result.state);
    const continuous = buildContinuousViewLayout({ systemPlans: systems });
    const broken = continuous.systems.find((s) => s.isExplicitPageBreakBoundary);
    expect(broken).toBeTruthy();
    // Semantic gap without inventing a canonical page object in directives.
    expect(CONTINUOUS_EXPLICIT_PAGE_BREAK_GAP).toBeGreaterThan(
      CONTINUOUS_SYSTEM_GAP
    );
    expect(
      JSON.stringify(result.state.engravingDirectives).includes("pageIndex")
    ).toBe(false);
  });

  it("7. Full Score profile isolation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2 },
      adapter,
    });
    const partFlags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_PART,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    expect(partFlags.every((f) => !f.systemBreakBefore)).toBe(true);
  });

  it("8. Part-profile break isolation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_PART, measureId: M2 },
      adapter,
    });
    const fsFlags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    expect(fsFlags.every((f) => !f.pageBreakBefore)).toBe(true);
  });

  it("9. Duplicate break rejection", () => {
    const first = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const dup = runCommand({
      state: first.state,
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    expect(dup.status).toBe("rejected");
    expect(
      dup.diagnostics.some(
        (d) => d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_BREAK_DUPLICATE
      )
    ).toBe(true);
  });

  it("10. System/page precedence", () => {
    expect(BREAK_PRECEDENCE.pageBreak).toBe(1);
    expect(BREAK_PRECEDENCE.systemBreak).toBe(2);
    expect(BREAK_PRECEDENCE.requiredKeepTogether).toBe(3);
    expect(BREAK_PRECEDENCE.preferredKeepTogether).toBe(4);
    expect(BREAK_PRECEDENCE.automatic).toBe(5);
    const withPage = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2 },
      adapter,
    });
    const flags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_FS,
      measures: withPage.state.timeline!.measures,
      directives: withPage.state.engravingDirectives ?? [],
    });
    // Page break materializes both flags (page implies system).
    expect(flags.find((f) => f.measureId === M2)?.pageBreakBefore).toBe(true);
    expect(flags.find((f) => f.measureId === M2)?.systemBreakBefore).toBe(true);
  });

  it("11. Required keep-together", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M0,
        endMeasureId: M1,
        strength: "required",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const groups = collectKeepTogetherGroups({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    expect(groups[0]?.strength).toBe("required");
    const measures = materializeMeasureBreakFlags({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    const take = measuresPerSystemWithKeepTogether({
      measureIndex: 0,
      measureCount: measures.length,
      measures,
      noteCount: 0,
      keepTogether: groups,
      maxMeasuresPerSystem: 2,
    });
    expect(take).toBe(2);
  });

  it("12. Preferred keep-together", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M0,
        endMeasureId: M1,
        strength: "preferred",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.engravingDirectives![0]!.payload
    ).toMatchObject({ strength: "preferred" });
  });

  it("13. Reversed range rejection", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M2,
        endMeasureId: M0,
        strength: "required",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_KEEP_TOGETHER_RANGE_INVALID
      )
    ).toBe(true);
  });

  it("14. Non-contiguous range rejection", () => {
    const state = makeState({
      timeline: {
        measures: [
          { id: M0, order: 0, implicit: false },
          { id: M1, order: 1, implicit: false },
          // gap at order 2
          { id: M3, order: 3, implicit: false },
        ],
      },
    });
    const result = runCommand({
      state,
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M0,
        endMeasureId: M3,
        strength: "required",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_KEEP_TOGETHER_RANGE_INVALID
      )
    ).toBe(true);
  });

  it("15. Overlapping required conflict", () => {
    const first = runCommand({
      state: makeState(),
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M0,
        endMeasureId: M1,
        strength: "required",
      },
      adapter,
    });
    const overlap = runCommand({
      state: first.state,
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M1,
        endMeasureId: M2,
        strength: "required",
      },
      adapter,
    });
    expect(overlap.status).toBe("rejected");
    expect(
      overlap.diagnostics.some(
        (d) =>
          d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_KEEP_TOGETHER_OVERLAP
      )
    ).toBe(true);
  });

  it("16. Oversized required group fails safely", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M0,
        endMeasureId: M3,
        strength: "required",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_KEEP_TOGETHER_OVERSIZE
      )
    ).toBe(true);
  });

  it("17. Insert measure before anchored break", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const M_NEW = asMeasureId("m-inserted");
    // Structural insert before M2: surviving anchors unchanged (still M2).
    const remapped = remapEngravingDirectivesAfterStructuralEdit({
      directives: added.state.engravingDirectives ?? [],
      measureIdMap: {
        [String(M0)]: M0,
        [String(M1)]: M1,
        [String(M2)]: M2,
        [String(M3)]: M3,
        [String(M_NEW)]: M_NEW,
      },
    });
    expect(remapped.directives[0]!.payload).toMatchObject({
      anchor: { measureId: M2, edge: "before" },
    });
  });

  it("18. Delete break-target measure cleanup", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2 },
      adapter,
    });
    const remapped = remapEngravingDirectivesAfterStructuralEdit({
      directives: added.state.engravingDirectives ?? [],
      measureIdMap: {
        [String(M0)]: M0,
        [String(M1)]: M1,
        [String(M2)]: null,
        [String(M3)]: M3,
      },
    });
    expect(remapped.directives).toHaveLength(0);
    expect(remapped.removedDirectiveIds).toHaveLength(1);
  });

  it("19. Split/join range remapping", () => {
    const kept = runCommand({
      state: makeState(),
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M1,
        endMeasureId: M2,
        strength: "required",
      },
      adapter,
    });
    const M1a = asMeasureId("m-beta-a");
    const remapped = remapEngravingDirectivesAfterStructuralEdit({
      directives: kept.state.engravingDirectives ?? [],
      measureIdMap: {
        [String(M1)]: M1a,
        [String(M2)]: M2,
      },
    });
    expect(remapped.directives[0]!.payload).toMatchObject({
      startMeasureId: M1a,
      endMeasureId: M2,
    });
  });

  it("20. One transaction/history/revision", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2 },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(adapter.getEntries()).toHaveLength(1);
    expect(Number(result.state.editRevision)).toBe(1);
  });

  it("21. Undo/Redo exact directive IDs", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2 },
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

  it("22. Page/Continuous plan invalidation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2 },
      adapter,
    });
    expect(result.transactionResult.changeSet.measureIds.length).toBeGreaterThan(
      0
    );
    const systems = plansFromState(result.state);
    const pages = packSystemsIntoPages({ systems });
    expect(pages.length).toBeGreaterThan(1);
    const continuous = buildContinuousViewLayout({ systemPlans: systems });
    expect(
      continuous.systems.some((s) => s.isExplicitPageBreakBoundary)
    ).toBe(true);
  });

  it("23. No note/event/topology mutation", () => {
    const before = makeState();
    const tracksJson = JSON.stringify(before.tracks);
    const eventsJson = JSON.stringify(before.scoreEvents);
    const result = runCommand({
      state: before,
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2 },
      adapter,
    });
    expect(JSON.stringify(result.state.tracks)).toBe(tracksJson);
    expect(JSON.stringify(result.state.scoreEvents)).toBe(eventsJson);
    expect(result.state.scoreTopology).toBe(before.scoreTopology);
  });

  it("24. No page/system index persisted", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2 },
      adapter,
    });
    const serialized = JSON.stringify({
      layoutProfiles: result.state.layoutProfiles,
      engravingDirectives: result.state.engravingDirectives,
    });
    expect(serialized).not.toMatch(/"pageIndex"/);
    expect(serialized).not.toMatch(/"systemIndex"/);
    expect(serialized).not.toMatch(/"pixelX"/);
    for (const file of readModuleSources()) {
      if (file.endsWith("breakCommands.ts") || file.endsWith("planBreakDirectives.ts")) {
        const src = stripComments(readFileSync(file, "utf8"));
        expect(src).not.toMatch(/from ["']react["']/);
        expect(src).not.toMatch(/\b(zustand|useMusicStore)\b/);
        expect(src).not.toMatch(/\bvexflow\b/i);
      }
    }
    // Remove keep-together path also registered.
    const kept = runCommand({
      state: result.state,
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M0,
        endMeasureId: M1,
        strength: "preferred",
      },
      adapter,
    });
    const kid = kept.state.engravingDirectives!.find(
      (d) => d.family === "keepMeasuresTogether"
    )!.id;
    const removed = runCommand({
      state: kept.state,
      type: REMOVE_KEEP_MEASURES_TOGETHER_V1,
      payload: { layoutProfileId: PROFILE_FS, directiveId: kid },
      adapter,
    });
    expect(removed.status).toBe("applied");
  });
});
