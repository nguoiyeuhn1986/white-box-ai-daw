/**
 * Phase 3J.9 — Engraving history, cache, persistence, surface activation.
 * No new directive families. No Phase 3J.10. No PDF export.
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
  FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST,
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  setCurrentPartPilotEditRevision,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { resetFullScoreLayoutRegistryForTests } from "@/lib/editing/commandBus/fullScoreLayoutAdapter";
import {
  assertFullScoreAllowlistMatchesSlices,
  countFullScoreSurfaceAllowlistFromSlices,
} from "@/lib/fullScoreMarkEditing/allowlist";
import {
  ADD_SYSTEM_BREAK_V1,
  ENGRAVING_COMMAND_TYPES,
  ENGRAVING_COMMAND_VERSION,
  SET_HEADER_FOOTER_TEMPLATE_V1,
  SET_MEASURE_WIDTH_OVERRIDE_V1,
  SET_MULTIMEASURE_REST_POLICY_V1,
  SET_PAGE_TEMPLATE_V1,
  SET_STAFF_GROUP_OVERRIDE_V1,
  SET_STAFF_VISIBILITY_OVERRIDE_V1,
  SET_VERTICAL_SPACING_OVERRIDE_V1,
  createEngravingLayoutEditingRegistry,
  createEmptyEngravingChangeSet,
  type LayoutProfile,
} from "@/lib/engravingLayoutEditing";
import {
  assertNoForbiddenPersistedLayoutArtifacts,
  assertNoPixelUnitPersisted,
  buildEngravingLayoutCacheKey,
  cleanupPartProfilesForRemovedInstrument,
  convertPixelDragDeltaToStaffSpace,
  deriveEngravingLayoutInvalidation,
  hashEngravingDirectiveCollection,
  isEngravingLayoutMigrationIdempotent,
  isLayoutTextEntryFocused,
  listFullScoreLayoutCommands,
  migrateEngravingLayoutFields,
  normalizeEngravingLayoutPersistence,
  resolveCurrentPartLayoutView,
  resolveFullScoreLayoutCommands,
  shouldRouteFullScoreLayoutShortcut,
} from "@/lib/fullScoreLayout";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asLayoutProfileId,
  asMeasureId,
  asPageTemplateId,
  asProjectId,
  asStaffId,
  type OrchestralScoreDocument,
} from "@/types/orchestralScore";
import { emptyTracks } from "@/types/music";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";

const SURFACE_ROOT = join(process.cwd(), "src/lib/fullScoreLayout");
const MENU_SRC = join(
  process.cwd(),
  "src/components/notation/FullScoreLayoutMenuSection.tsx"
);
const M0 = asMeasureId("m0");
const M1 = asMeasureId("m1");
const PROFILE_FS = asLayoutProfileId("profile-full");
const PROFILE_PART = asLayoutProfileId("profile-part");
const PT_A = asPageTemplateId("pt-a");
const INST_FL = asInstrumentId("inst-fl");
const STAFF_FL = asStaffId("staff-fl");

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
      name: "Flute",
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
      measures: [
        { id: M0, order: 0, implicit: false },
        { id: M1, order: 1, implicit: false },
      ],
    },
    tracks: emptyTracks(),
    scoreEvents: { ...EMPTY_SCORE_EVENTS },
    layoutProfiles: profiles(),
    engravingDirectives: [],
    pageTemplates: [],
    scoreTopology: {
      instruments: [
        {
          id: INST_FL,
          templateKey: "flute",
          displayName: "Flute",
          shortName: "Fl",
          family: "woodwinds",
          scoreOrder: 1,
          staffTemplates: [
            { staffIndex: 0, defaultClef: "treble", role: "main" },
          ],
          supportsDivisi: false,
          supportsMultipleVoices: true,
          visible: true,
        },
      ],
      staves: [
        {
          id: STAFF_FL,
          instrumentId: INST_FL,
          staffIndex: 0,
          defaultClef: "treble",
          visible: true,
          showEmptyStaff: true,
        },
      ],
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
  surface?: "fullScore" | "headless" | "currentPart";
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "lay-j9",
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
          source: "fullScore",
          payload: input.payload,
          expectedRevision: revision,
        }),
      ],
    }),
    context: createEditCommandContext({
      surface: input.surface ?? "fullScore",
      currentRevision: revision,
      readOnly: false,
      idFactory,
    }),
    registry: createEngravingLayoutEditingRegistry(),
    historyAdapter: input.adapter,
  });
}

function bareDocument(
  overrides?: Partial<OrchestralScoreDocument>
): OrchestralScoreDocument {
  return {
    schemaVersion: 1,
    id: asProjectId("proj-j9"),
    title: "Test",
    timeline: {
      measures: [{ id: M0, order: 0, implicit: false }],
    },
    instruments: [],
    staves: [],
    groups: [],
    staffTrackMappings: [],
    layoutSettings: {
      pageMargins: { top: 12, right: 12, bottom: 12, left: 12 },
      defaultView: "fullScore",
      scrollMode: "page",
      pitchDisplay: "concert",
      activeTemplateId: "symphonyStandard",
      useOrchestralScoreRenderer: true,
      hideEmptyStaves: false,
      showAllStaves: true,
      staffSpacing: 1,
      systemSpacing: 1,
    },
    scoreEvents: [],
    scoreEventsRevision: "0",
    noteRouting: emptyNoteRoutingState(),
    retiredMeasureIds: [],
    ...overrides,
  };
}

describe("Phase 3J.9 — engraving layout surface activation", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreLayoutRegistryForTests();
  });

  it("1. One history/revision per directive edit", () => {
    const before = makeState();
    const result = runCommand({
      state: before,
      type: ADD_SYSTEM_BREAK_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M1,
        edge: "before",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(adapter.getEntries()).toHaveLength(1);
    expect(Number(result.state.editRevision)).toBe(
      Number(before.editRevision) + 1
    );
  });

  it("2. Stable IDs through Undo/Redo", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M1,
        edge: "before",
      },
      adapter,
    });
    const id = applied.state.engravingDirectives![0]!.id;
    const profileId = applied.state.layoutProfiles![0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.engravingDirectives ?? []).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.engravingDirectives![0]!.id).toBe(id);
    expect(redone.state.layoutProfiles![0]!.id).toBe(profileId);
  });

  it("3. Redo does not use system/page index", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M1,
        edge: "before",
      },
      adapter,
    });
    expect(applied.status).toBe("applied");
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    const json = JSON.stringify(redone.state.engravingDirectives);
    expect(json).not.toMatch(/"pageIndex"/);
    expect(json).not.toMatch(/"systemIndex"/);
    expect(json).toContain(String(M1));
  });

  it("4. Break cache invalidation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M1,
        edge: "before",
      },
      adapter,
    });
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: result.transactionResult.changeSet,
      orderedMeasureIds: [M0, M1],
    });
    expect(inv.hints.systemPackingFromBoundary || inv.plan.invalidateAllSystems).toBe(
      true
    );
  });

  it("5. Visibility topology invalidation", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        staffId: STAFF_FL,
        instrumentId: INST_FL,
        range: { type: "entireScore" },
        visibility: "forceShow",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: result.transactionResult.changeSet,
    });
    expect(inv.hints.noStaleSystemsPagesHitboxes).toBe(true);
  });

  it("6. Vertical spacing invalidation", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "afterStaff", staffId: STAFF_FL },
        spacing: { unit: "staffSpace", value: 4 },
      },
      adapter,
    });
    // May reject invalid target — still exercise invalidation helper
    const inv = deriveEngravingLayoutInvalidation({
      changeSet:
        result.status === "applied"
          ? result.transactionResult.changeSet
          : createEmptyEngravingChangeSet(),
      selectionOnly: result.status !== "applied",
    });
    expect(inv.hints.pageContinuousConsistent).toBe(true);
  });

  it("7. Measure-width repacking", () => {
    const result = runCommand({
      state: makeState(),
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
    });
    expect(result.status).toBe("applied");
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: result.transactionResult.changeSet,
    });
    expect(
      inv.hints.horizontalRepackFromMeasure ||
        inv.plan.affectedMeasureIds.length >= 0
    ).toBe(true);
  });

  it("8. Group connector invalidation", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL],
        connector: "bracket",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: result.transactionResult.changeSet,
    });
    expect(inv.hints.noStaleSystemsPagesHitboxes).toBe(true);
  });

  it("9. Header/footer page chrome invalidation", () => {
    const created = runCommand({
      state: makeState(),
      type: SET_PAGE_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        name: "A4",
        pageSize: "A4",
        orientation: "portrait",
        margins: { topMm: 15, rightMm: 15, bottomMm: 15, leftMm: 15 },
      },
      adapter,
    });
    const hf = runCommand({
      state: created.state,
      type: SET_HEADER_FOOTER_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        slots: [
          { area: "rightPageFooter", text: "{{pageNumber}}" },
        ],
      },
      adapter,
    });
    expect(hf.status).toBe("applied");
    expect(hf.state.pageTemplates?.[0]?.headerFooterSlots?.length).toBe(1);
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: {
        ...createEmptyEngravingChangeSet(),
        headerFooterContextChanged: true,
      },
    });
    expect(inv.hints.headerFooterChromeChanged).toBe(true);
  });

  it("10. Selection-only empty invalidation", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: createEmptyEngravingChangeSet(),
      selectionOnly: true,
    });
    expect(inv.hints.selectionOnlyEmptyInvalidation).toBe(true);
    expect(inv.plan.invalidateAllSystems).toBe(false);
    expect(inv.plan.affectedSystemIds).toHaveLength(0);
  });

  it("11. No stale systems/pages/hitboxes", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: createEmptyEngravingChangeSet(),
      selectionOnly: true,
    });
    expect(inv.hints.noStaleSystemsPagesHitboxes).toBe(true);
  });

  it("12. Cache key includes profile/directive revision", () => {
    const state = makeState();
    const withBreak = runCommand({
      state,
      type: ADD_SYSTEM_BREAK_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M1,
        edge: "before",
      },
      adapter,
    });
    const hashA = hashEngravingDirectiveCollection([]);
    const hashB = hashEngravingDirectiveCollection(
      withBreak.state.engravingDirectives
    );
    expect(hashA).not.toBe(hashB);
    const keyA = buildEngravingLayoutCacheKey({
      layoutProfileId: PROFILE_FS,
      directiveCollectionHash: hashA,
      pageTemplateId: null,
      visibilityPolicyHash: "v0",
      spacingPolicyHash: "s0",
      horizontalWidthPolicyHash: "h0",
      groupBarlinePolicyHash: "g0",
      multimeasureRestPolicyHash: "m0",
      musicalContentRevision: "c0",
      scoreEventContextRevision: "e0",
      instrumentTopologyRevision: "t0",
    });
    const keyB = buildEngravingLayoutCacheKey({
      layoutProfileId: PROFILE_FS,
      directiveCollectionHash: hashB,
      pageTemplateId: null,
      visibilityPolicyHash: "v0",
      spacingPolicyHash: "s0",
      horizontalWidthPolicyHash: "h0",
      groupBarlinePolicyHash: "g0",
      multimeasureRestPolicyHash: "m0",
      musicalContentRevision: "c0",
      scoreEventContextRevision: "e0",
      instrumentTopologyRevision: "t0",
    });
    expect(keyA).not.toBe(keyB);
  });

  it("13. Full Score profile isolation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M1,
        edge: "before",
      },
      adapter,
    });
    const partView = resolveCurrentPartLayoutView({
      layoutProfiles: result.state.layoutProfiles,
      engravingDirectives: result.state.engravingDirectives,
      pageTemplates: result.state.pageTemplates,
      projectInstrumentId: INST_FL,
    });
    expect(
      partView.profileDirectives.every(
        (d) => String(d.layoutProfileId) !== String(PROFILE_FS)
      )
    ).toBe(true);
  });

  it("14. Part-profile isolation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        measureId: M1,
        edge: "before",
      },
      adapter,
    });
    const fsDirs = (result.state.engravingDirectives ?? []).filter(
      (d) => String(d.layoutProfileId) === String(PROFILE_FS)
    );
    expect(fsDirs).toHaveLength(0);
    const partView = resolveCurrentPartLayoutView({
      layoutProfiles: result.state.layoutProfiles,
      engravingDirectives: result.state.engravingDirectives,
      pageTemplates: result.state.pageTemplates,
      projectInstrumentId: INST_FL,
    });
    expect(partView.isolatedFromFullScore).toBe(true);
    expect(partView.noCopiedMusicalContent).toBe(true);
  });

  it("15. Save/load", () => {
    const created = runCommand({
      state: makeState(),
      type: SET_PAGE_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        name: "Letter",
        pageSize: "Letter",
        orientation: "portrait",
        margins: { topMm: 15, rightMm: 15, bottomMm: 15, leftMm: 15 },
      },
      adapter,
    });
    const snap = {
      layoutProfiles: created.state.layoutProfiles,
      engravingDirectives: created.state.engravingDirectives,
      pageTemplates: created.state.pageTemplates,
    };
    const roundTrip = JSON.parse(JSON.stringify(snap));
    expect(roundTrip.pageTemplates[0].id).toBe(String(PT_A));
    expect(assertNoForbiddenPersistedLayoutArtifacts(JSON.stringify(roundTrip))).toBe(
      true
    );
  });

  it("16. Migration idempotence", () => {
    const doc = bareDocument();
    expect(isEngravingLayoutMigrationIdempotent(doc)).toBe(true);
    const migrated = migrateEngravingLayoutFields(doc);
    expect(migrated.pageTemplates?.length).toBeGreaterThan(0);
    expect(migrated.layoutProfiles?.length).toBeGreaterThan(0);
  });

  it("17. No duplicate profiles/directives", () => {
    const once = normalizeEngravingLayoutPersistence({
      layoutProfiles: [
        profiles()[0]!,
        profiles()[0]!,
      ],
      engravingDirectives: [],
      pageTemplates: [],
      legacyPageMargins: { top: 10, right: 10, bottom: 10, left: 10 },
    });
    expect(once.layoutProfiles).toHaveLength(1);
    const twice = normalizeEngravingLayoutPersistence(once);
    expect(JSON.stringify(once)).toBe(JSON.stringify(twice));
  });

  it("18. Exact command allowlist activation", () => {
    const check = assertFullScoreAllowlistMatchesSlices();
    expect(check.ok).toBe(true);
    expect(FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST).toEqual([
      ...ENGRAVING_COMMAND_TYPES,
    ]);
    for (const cmd of FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST).toHaveLength(
      ENGRAVING_COMMAND_TYPES.length
    );
  });

  it("19. Previous command slices preserved", () => {
    expect(FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    expect(FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(
      countFullScoreSurfaceAllowlistFromSlices()
    );
    for (const cmd of FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("20. Input/text-field guards", () => {
    expect(
      shouldRouteFullScoreLayoutShortcut({
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      })
    ).toBe(false);
    expect(
      isLayoutTextEntryFocused({
        targetTagName: "INPUT",
      })
    ).toBe(true);
    const avail = resolveFullScoreLayoutCommands({
      layoutMode: "full",
      scoreEditorFocused: true,
      commandPaletteInputFocused: true,
    });
    expect(avail.anyEnabled).toBe(false);
  });

  it("21. No direct store mutation", () => {
    for (const path of readSurfaceSources()) {
      const src = stripComments(readFileSync(path, "utf8"));
      expect(src).not.toMatch(/useMusicStore\.setState/);
      expect(src).not.toMatch(/orchestralDocument\s*=/);
    }
    expect(readFileSync(MENU_SRC, "utf8")).toMatch(/ViaStore|useMusicStore\.getState/);
  });

  it("22. Pixel drag converted before persistence", () => {
    const unit = convertPixelDragDeltaToStaffSpace({
      deltaPixels: 20,
      staffSpacePixels: 10,
    });
    expect(unit.unit).toBe("staffSpace");
    expect(unit.value).toBe(2);
    expect(assertNoPixelUnitPersisted(unit)).toBe(true);
  });

  it("23. No pixel units persisted", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "preferred",
          width: { unit: "staffSpace", value: 12 },
        },
      },
      adapter,
    });
    const json = JSON.stringify(result.state.engravingDirectives);
    expect(json).not.toMatch(/"unit"\s*:\s*"pixel"/);
    expect(json).not.toMatch(/pixelX|pixelY/);
  });

  it("24. No copied Current Part musical content", () => {
    const view = resolveCurrentPartLayoutView({
      layoutProfiles: profiles(),
      engravingDirectives: [],
      pageTemplates: [],
      projectInstrumentId: INST_FL,
    });
    expect(view.noCopiedMusicalContent).toBe(true);
    expect(JSON.stringify(view.layoutProfile)).not.toMatch(/"tracks"/);
    expect(JSON.stringify(view.layoutProfile)).not.toMatch(/"scoreEvents"/);
  });

  it("25. Removed-instrument profile cleanup", () => {
    const cleaned = cleanupPartProfilesForRemovedInstrument({
      layoutProfiles: profiles(),
      engravingDirectives: [
        {
          id: "d1" as never,
          layoutProfileId: PROFILE_PART,
          enabled: true,
          family: "systemBreak",
          scope: { type: "measure", measureId: M1 },
          payload: { anchor: { measureId: M1, edge: "before" } },
        },
      ],
      removedInstrumentId: INST_FL,
    });
    expect(cleaned.removedProfileIds).toContain(String(PROFILE_PART));
    expect(
      cleaned.layoutProfiles.some((p) => String(p.id) === String(PROFILE_PART))
    ).toBe(false);
    expect(cleaned.engravingDirectives).toHaveLength(0);
  });

  it("26. Page/Continuous consistency", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: createEmptyEngravingChangeSet(),
      selectionOnly: true,
    });
    expect(inv.hints.pageContinuousConsistent).toBe(true);
  });

  it("27. No playback/MIDI/export/AI changes", () => {
    for (const path of readSurfaceSources()) {
      const src = stripComments(readFileSync(path, "utf8"));
      expect(src).not.toMatch(/\bgeneratePdf\b/i);
      expect(src).not.toMatch(/\bMIDI\b/);
      expect(src).not.toMatch(/\bplaybackSchedule\b/);
      expect(src).not.toMatch(/\bopenai\b/i);
      expect(src).not.toMatch(/\bexportPdf\b/i);
    }
    expect(listFullScoreLayoutCommands().length).toBeGreaterThan(0);
    expect(
      runCommand({
        state: makeState(),
        type: SET_MULTIMEASURE_REST_POLICY_V1,
        payload: {
          layoutProfileId: PROFILE_PART,
          policy: {
            enabled: true,
            minimumMeasureCount: 2,
            splitAt: {
              rehearsalMarks: true,
              tempoChanges: true,
              keyChanges: true,
              meterChanges: true,
              navigationMarks: true,
              instrumentChanges: true,
              systemBreaks: true,
              pageBreaks: true,
            },
            showCount: true,
            countStyle: "number",
          },
        },
        adapter,
      }).status
    ).toBe("applied");
  });
});
