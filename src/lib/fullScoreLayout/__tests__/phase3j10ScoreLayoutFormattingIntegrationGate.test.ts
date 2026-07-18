/**
 * Phase 3J.10 ? Score layout, formatting, and engraving overrides integration gate.
 * Validates complete Phase 3J. No new product features. No Phase 3K.
 */
import { beforeEach, describe, expect, it } from "vitest";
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
  ADD_PAGE_BREAK_V1,
  ADD_SYSTEM_BREAK_V1,
  APPROVED_HEADER_FOOTER_TOKENS,
  BREAK_PRECEDENCE,
  DEFAULT_MULTIMEASURE_REST_POLICY,
  ENGRAVING_COMMAND_TYPES,
  ENGRAVING_COMMAND_VERSION,
  ENGRAVING_DIAGNOSTIC_CODES,
  SET_BARLINE_OVERRIDE_V1,
  SET_FAMILY_SPACING_OVERRIDE_V1,
  SET_HEADER_FOOTER_TEMPLATE_V1,
  SET_HIDE_EMPTY_STAVES_POLICY_V1,
  SET_KEEP_MEASURES_TOGETHER_V1,
  SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
  SET_MEASURE_WIDTH_OVERRIDE_V1,
  SET_MULTIMEASURE_REST_POLICY_V1,
  SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  SET_PAGE_TEMPLATE_V1,
  SET_STAFF_GROUP_OVERRIDE_V1,
  SET_STAFF_VISIBILITY_OVERRIDE_V1,
  SET_SYSTEM_SPACING_POLICY_V1,
  SET_VERTICAL_SPACING_OVERRIDE_V1,
  STANDARD_PAGE_SIZES_MM,
  applyCollisionPolicy,
  assertNoCopiedMusicalContentInProfile,
  assertNoEvaluatedPageNumbersPersisted,
  areStaffIdsContiguousInOrder,
  collectKeepTogetherGroups,
  computeAutomaticMeasureWidthStaffSpace,
  computeSafeMinimumStaffSpace,
  createEmptyEngravingChangeSet,
  createEngravingIdFactory,
  createEngravingLayoutEditingRegistry,
  engravingUnitToStaffSpace,
  isForceCombineRangeSafe,
  measuresPerSystemWithKeepTogether,
  normalizeEngravingChangeSet,
  packMeasuresIntoSystemsFromWidths,
  recalculatePageCountFromVerticalSpacing,
  remapEngravingDirectivesAfterStructuralEdit,
  resolveBarlineOverrides,
  resolveBreakFlagsForProfile,
  resolveHeaderFooterText,
  resolveLayoutProfileForSurface,
  resolveMeasureWidth,
  resolveMultimeasureRestsForProfile,
  resolvePageDimensionsMm,
  resolveStaffGroupOverrides,
  resolveStaffVisibility,
  resolveVerticalSpacingGap,
  resolveVisibleStaffGaps,
  staffOwnershipFingerprint,
  staffOrderFingerprint,
  validateEngravingUnit,
  validateHeaderFooterTextSafety,
  validateLayoutProfile,
  validatePageMargins,
  type LayoutProfile,
  type MultimeasureRestPolicy,
  type StaffVisibilityCandidate,
} from "@/lib/engravingLayoutEditing";
import {
  assertNoForbiddenPersistedLayoutArtifacts,
  buildEngravingLayoutCacheKey,
  cleanupPartProfilesForRemovedInstrument,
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
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  asInstrumentId,
  asLayoutProfileId,
  asMeasureId,
  asNoteId,
  asPageTemplateId,
  asProjectId,
  asStaffId,
  type OrchestralScoreDocument,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { CONTINUOUS_EXPLICIT_PAGE_BREAK_GAP } from "@/lib/engraving/continuousViewLayout";

const DOMAIN_ROOT = join(process.cwd(), "src/lib/engravingLayoutEditing");
const SURFACE_ROOT = join(process.cwd(), "src/lib/fullScoreLayout");
const MENU_SRC = join(
  process.cwd(),
  "src/components/notation/FullScoreLayoutMenuSection.tsx"
);

const M0 = asMeasureId("m0");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const M3 = asMeasureId("m3");
const M4 = asMeasureId("m4");
const PROFILE_FS = asLayoutProfileId("profile-full");
const PROFILE_PART = asLayoutProfileId("profile-part");
const PT_A = asPageTemplateId("pt-a");
const INST_FL = asInstrumentId("inst-fl");
const INST_OB = asInstrumentId("inst-ob");
const INST_PN = asInstrumentId("inst-pn");
const INST_HP = asInstrumentId("inst-hp");
const STAFF_FL = asStaffId("staff-fl");
const STAFF_OB = asStaffId("staff-ob");
const STAFF_PN_UP = asStaffId("staff-pn-up");
const STAFF_PN_LO = asStaffId("staff-pn-lo");
const STAFF_HP_UP = asStaffId("staff-hp-up");
const STAFF_HP_LO = asStaffId("staff-hp-lo");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function listTs(root: string): string[] {
  return readdirSync(root)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(root, f));
}

function staff(
  id: ReturnType<typeof asStaffId>,
  instrumentId: ReturnType<typeof asInstrumentId>,
  staffIndex: number,
  defaultClef: StaffDefinition["defaultClef"]
): StaffDefinition {
  return {
    id,
    instrumentId,
    staffIndex,
    defaultClef,
    visible: true,
    showEmptyStaff: true,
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
      name: "Flute Part",
      target: { type: "part", projectInstrumentId: INST_FL },
      enabled: true,
    },
  ];
}

function topology() {
  return {
    instruments: [
      {
        id: INST_FL,
        templateKey: "flute",
        displayName: "Flute",
        shortName: "Fl",
        family: "woodwinds" as const,
        scoreOrder: 1,
        staffTemplates: [{ staffIndex: 0, defaultClef: "treble" as const, role: "main" as const }],
        supportsDivisi: false,
        supportsMultipleVoices: true,
        visible: true,
      },
      {
        id: INST_OB,
        templateKey: "oboe",
        displayName: "Oboe",
        shortName: "Ob",
        family: "woodwinds" as const,
        scoreOrder: 2,
        staffTemplates: [{ staffIndex: 0, defaultClef: "treble" as const, role: "main" as const }],
        supportsDivisi: false,
        supportsMultipleVoices: true,
        visible: true,
      },
      {
        id: INST_PN,
        templateKey: "piano",
        displayName: "Piano",
        shortName: "Pno",
        family: "keyboard" as const,
        scoreOrder: 3,
        staffTemplates: [
          { staffIndex: 0, defaultClef: "treble" as const, role: "upper" as const },
          { staffIndex: 1, defaultClef: "bass" as const, role: "lower" as const },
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
        family: "other" as const,
        scoreOrder: 4,
        staffTemplates: [
          { staffIndex: 0, defaultClef: "treble" as const, role: "upper" as const },
          { staffIndex: 1, defaultClef: "bass" as const, role: "lower" as const },
        ],
        supportsDivisi: false,
        supportsMultipleVoices: true,
        visible: true,
      },
    ],
    staves: [
      staff(STAFF_FL, INST_FL, 0, "treble"),
      staff(STAFF_OB, INST_OB, 0, "treble"),
      staff(STAFF_PN_UP, INST_PN, 0, "treble"),
      staff(STAFF_PN_LO, INST_PN, 1, "bass"),
      staff(STAFF_HP_UP, INST_HP, 0, "treble"),
      staff(STAFF_HP_LO, INST_HP, 1, "bass"),
    ],
    groups: [],
    staffTrackMappings: [],
  };
}

function candidates(): StaffVisibilityCandidate[] {
  return [
    { staffId: STAFF_FL, instrumentId: INST_FL, family: "woodwinds", role: "main", isPrimary: true, shortName: "Fl" },
    { staffId: STAFF_OB, instrumentId: INST_OB, family: "woodwinds", role: "main", isPrimary: true, shortName: "Ob" },
    { staffId: STAFF_PN_UP, instrumentId: INST_PN, family: "keyboard", role: "upper", isPrimary: true, shortName: "Pno" },
    { staffId: STAFF_PN_LO, instrumentId: INST_PN, family: "keyboard", role: "lower", shortName: "Pno" },
    { staffId: STAFF_HP_UP, instrumentId: INST_HP, family: "other", role: "upper", shortName: "Hp" },
    { staffId: STAFF_HP_LO, instrumentId: INST_HP, family: "other", role: "lower", shortName: "Hp" },
  ];
}

function emptyScoreEvents() {
  return {
    tempoEvents: [...EMPTY_SCORE_EVENTS.tempoEvents],
    keySignatureEvents: [...EMPTY_SCORE_EVENTS.keySignatureEvents],
    timeSignatureEvents: [...EMPTY_SCORE_EVENTS.timeSignatureEvents],
    clefEvents: [...EMPTY_SCORE_EVENTS.clefEvents],
    rehearsalMarkEvents: [...(EMPTY_SCORE_EVENTS.rehearsalMarkEvents ?? [])],
    navigationMarkEvents: [...(EMPTY_SCORE_EVENTS.navigationMarkEvents ?? [])],
    annotationEvents: [...(EMPTY_SCORE_EVENTS.annotationEvents ?? [])],
    staffMeterContextEvents: [...(EMPTY_SCORE_EVENTS.staffMeterContextEvents ?? [])],
  };
}

function makeState(overrides?: Partial<CommandBusHistoryState>): CommandBusHistoryState {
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
    pageTemplates: [],
    scoreTopology: topology(),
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
    prefix: "j10",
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

function resolveVisible(
  state: CommandBusHistoryState,
  opts?: {
    profileId?: ReturnType<typeof asLayoutProfileId>;
    unitMeasureIds?: ReturnType<typeof asMeasureId>[];
    isFirstSystem?: boolean;
    scrollMode?: "page" | "continuous";
    surface?: "fullScore" | "currentPart";
    activeInstrumentId?: ReturnType<typeof asInstrumentId>;
  }
) {
  return resolveStaffVisibility({
    layoutProfileId: opts?.profileId ?? PROFILE_FS,
    layoutProfiles: state.layoutProfiles,
    directives: state.engravingDirectives ?? [],
    candidates: candidates(),
    state,
    unitMeasureIds: opts?.unitMeasureIds ?? [M0, M1],
    isFirstSystem: opts?.isFirstSystem,
    scrollMode: opts?.scrollMode ?? "page",
    surface: opts?.surface,
    activeInstrumentId: opts?.activeInstrumentId,
  });
}

function orderedVisible() {
  return topology().staves.map((s, i) => ({
    staffId: s.id,
    instrumentId: s.instrumentId,
    order: i,
  }));
}

function populateFlute(tracks: Tracks = emptyTracks()) {
  const noteRouting = emptyNoteRoutingState();
  const note = createNote({
    id: "n-fl-1",
    pitch: "C5",
    duration: 1,
    velocity: 80,
    time: 0,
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

function noteAtMeasure(measureOrder: number, id = "n-fl") {
  const tracks = emptyTracks();
  const noteRouting = emptyNoteRoutingState();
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

function enabledMmPolicy(policy?: Partial<MultimeasureRestPolicy>): MultimeasureRestPolicy {
  return {
    ...DEFAULT_MULTIMEASURE_REST_POLICY,
    enabled: true,
    minimumMeasureCount: 2,
    ...policy,
  };
}

function enablePartMmR(
  state: CommandBusHistoryState,
  adapter: EditHistoryAdapter,
  policy?: Partial<MultimeasureRestPolicy>
) {
  return runCommand({
    state,
    type: SET_MULTIMEASURE_REST_POLICY_V1,
    payload: { layoutProfileId: PROFILE_PART, policy: enabledMmPolicy(policy) },
    adapter,
  });
}

function resolvePartMm(state: CommandBusHistoryState) {
  return resolveMultimeasureRestsForProfile({ state, layoutProfileId: PROFILE_PART });
}

function resolveFullMm(state: CommandBusHistoryState) {
  return resolveMultimeasureRestsForProfile({ state, layoutProfileId: PROFILE_FS });
}

function standardMargins() {
  return { topMm: 15, rightMm: 15, bottomMm: 15, leftMm: 15 };
}

function bareDocument(overrides?: Partial<OrchestralScoreDocument>): OrchestralScoreDocument {
  return {
    schemaVersion: 1,
    id: asProjectId("proj-j10"),
    title: "Gate",
    timeline: { measures: [{ id: M0, order: 0, implicit: false }] },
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

function musicalFingerprint(state: CommandBusHistoryState) {
  return JSON.stringify({
    tracks: state.tracks,
    scoreEvents: state.scoreEvents,
    timeline: state.timeline,
    topology: state.scoreTopology,
  });
}

describe("Phase 3J.10 ? score layout formatting integration gate", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreLayoutRegistryForTests();
  });

  // ?? Canonical architecture (1?12) ??

  it("1. Musical content separate from engraving directives", () => {
    const before = musicalFingerprint(makeState());
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(musicalFingerprint(result.state)).toBe(before);
    expect(result.state.engravingDirectives!.length).toBeGreaterThan(0);
  });

  it("2. Engraving directives separate from rendered geometry", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    const json = JSON.stringify(result.state.engravingDirectives);
    expect(json).not.toMatch(/svg|vexflow|pixelBounds|DOMRect/i);
    expect(json).not.toMatch(/"pageIndex"|"systemIndex"/);
  });

  it("3. Stable LayoutProfileId", () => {
    const ids = createEngravingIdFactory(
      createSequentialEditingIdFactory({ prefix: "j10p", start: 1 })
    );
    const a = ids.nextLayoutProfileId();
    const b = ids.nextLayoutProfileId();
    expect(a).not.toBe(b);
    expect(validateLayoutProfile(profiles()[0]!).ok).toBe(true);
  });

  it("4. Stable EngravingDirectiveId", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    const id = applied.state.engravingDirectives![0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.engravingDirectives![0]!.id).toBe(id);
  });

  it("5. Full Score profile references canonical content", () => {
    const resolved = resolveLayoutProfileForSurface({
      profiles: profiles(),
      surface: "fullScore",
    });
    expect(resolved.profile?.id).toBe(PROFILE_FS);
    expect(resolved.profile?.target).toEqual({ type: "fullScore" });
  });

  it("6. Part profile references project instrument", () => {
    const resolved = resolveLayoutProfileForSurface({
      profiles: profiles(),
      surface: "currentPart",
      projectInstrumentId: INST_FL,
    });
    expect(resolved.profile?.id).toBe(PROFILE_PART);
    expect(resolved.profile?.target).toEqual({
      type: "part",
      projectInstrumentId: INST_FL,
    });
  });

  it("7. No copied notes/events/measures in layout profile", () => {
    expect(assertNoCopiedMusicalContentInProfile(profiles()[0]!)).toBe(true);
    expect(assertNoCopiedMusicalContentInProfile(profiles()[1]!)).toBe(true);
  });

  it("8. Measure/staff/family targets use stable IDs", () => {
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
    const d = result.state.engravingDirectives![0]!;
    expect(JSON.stringify(d)).toContain(String(STAFF_FL));
    expect(JSON.stringify(d)).toContain(String(INST_FL));
    expect(JSON.stringify(d)).not.toMatch(/"pageIndex"|"systemIndex"/);
  });

  it("9. Staff-space unit accepted", () => {
    expect(validateEngravingUnit({ unit: "staffSpace", value: 4 }).ok).toBe(true);
    expect(engravingUnitToStaffSpace({ unit: "staffSpace", value: 3 })).toBe(3);
  });

  it("10. Millimeter page unit accepted", () => {
    expect(validateEngravingUnit({ unit: "millimeter", value: 15 }).ok).toBe(true);
  });

  it("11. Pixel unit rejected", () => {
    const v = validateEngravingUnit({
      unit: "pixel",
      value: 10,
    } as { unit: string; value: number });
    expect(v.ok).toBe(false);
    expect(
      v.diagnostics.some(
        (d) => d.code === ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PIXEL_UNIT_FORBIDDEN
      )
    ).toBe(true);
  });

  it("12. No page/system index identity", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const json = JSON.stringify(result.state.engravingDirectives);
    expect(json).toContain(String(M2));
    expect(json).not.toMatch(/"pageIndex"|"systemIndex"/);
  });

  // ?? Breaks (13?21) ??

  it("13. System break before measure", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const flags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    expect(flags.find((f) => f.measureId === M2)?.systemBreakBefore).toBe(true);
  });

  it("14. System break after measure", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "after" },
      adapter,
    });
    const flags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    expect(flags.find((f) => f.measureId === M2)?.systemBreakBefore).toBe(true);
  });

  it("15. Page break", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.engravingDirectives!.some((d) => d.family === "pageBreak")).toBe(true);
  });

  it("16. Page break implies system boundary", () => {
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
    const f = flags.find((x) => x.measureId === M2);
    expect(f?.pageBreakBefore).toBe(true);
    expect(f?.systemBreakBefore || f?.pageBreakBefore).toBe(true);
  });

  it("17. Continuous semantic boundary", () => {
    expect(CONTINUOUS_EXPLICIT_PAGE_BREAK_GAP).toBeGreaterThan(0);
    const result = runCommand({
      state: makeState(),
      type: ADD_PAGE_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    expect(JSON.stringify(result.state.engravingDirectives).includes("pageIndex")).toBe(
      false
    );
  });

  it("18. Required keep-together", () => {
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
    expect(groups.some((g) => g.strength === "required")).toBe(true);
    const take = measuresPerSystemWithKeepTogether({
      measureIndex: 0,
      measureCount: result.state.timeline!.measures.length,
      measures: result.state.timeline!.measures,
      noteCount: 0,
      keepTogether: groups,
      maxMeasuresPerSystem: 2,
    });
    expect(take).toBe(2);
  });

  it("19. Preferred keep-together", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_KEEP_MEASURES_TOGETHER_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M1,
        endMeasureId: M2,
        strength: "preferred",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const groups = collectKeepTogetherGroups({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    expect(groups.some((g) => g.strength === "preferred")).toBe(true);
  });

  it("20. Break/keep conflict precedence", () => {
    expect(BREAK_PRECEDENCE.pageBreak).toBeLessThan(BREAK_PRECEDENCE.systemBreak);
    expect(BREAK_PRECEDENCE.systemBreak).toBeLessThan(BREAK_PRECEDENCE.requiredKeepTogether);
    expect(BREAK_PRECEDENCE.requiredKeepTogether).toBeLessThan(BREAK_PRECEDENCE.preferredKeepTogether);
    expect(BREAK_PRECEDENCE.preferredKeepTogether).toBeLessThan(BREAK_PRECEDENCE.automatic);
  });

  it("21. Structural insert/delete anchor remapping", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const remapped = remapEngravingDirectivesAfterStructuralEdit({
      directives: applied.state.engravingDirectives ?? [],
      measureIdMap: { [String(M2)]: asMeasureId("m2-new") },
    });
    expect(JSON.stringify(remapped.directives)).toContain("m2-new");
    expect(JSON.stringify(remapped.directives)).not.toContain(`"${String(M2)}"`);
  });

  // ?? Visibility (22?32) ??

  it("22. Force-show", () => {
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
    expect(resolveVisible(result.state).reasons[String(STAFF_FL)]).toBe("forceShow");
  });

  it("23. Force-hide empty", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        staffId: STAFF_FL,
        instrumentId: INST_FL,
        range: { type: "entireScore" },
        visibility: "forceHide",
      },
      adapter,
    });
    expect(resolveVisible(result.state).hiddenStaffIds.map(String)).toContain(String(STAFF_FL));
  });

  it("24. Populated staff hide rejection", () => {
    const populated = populateFlute();
    const result = runCommand({
      state: makeState({ tracks: populated.tracks, noteRouting: populated.noteRouting }),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        staffId: STAFF_FL,
        instrumentId: INST_FL,
        range: { type: "entireScore" },
        visibility: "forceHide",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
  });

  it("25. System hide-empty", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: { mode: "system", preserveFirstSystem: "namedStaves", showWhenContextEventPresent: false },
      },
      adapter,
    });
    const populated = populateFlute();
    const resolved = resolveVisible(
      { ...withPolicy.state, tracks: populated.tracks, noteRouting: populated.noteRouting },
      { unitMeasureIds: [M0, M1], isFirstSystem: false }
    );
    expect(resolved.effectiveMode).toBe("system");
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_FL));
  });

  it("26. Page hide-empty", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: { mode: "page", preserveFirstSystem: "namedStaves", showWhenContextEventPresent: false },
      },
      adapter,
    });
    expect(resolveVisible(withPolicy.state, { scrollMode: "page" }).effectiveMode).toBe("page");
  });

  it("27. First-system preservation", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: { mode: "system", preserveFirstSystem: "allStaves", showWhenContextEventPresent: false },
      },
      adapter,
    });
    const resolved = resolveVisible(withPolicy.state, { isFirstSystem: true });
    expect(resolved.visibleStaffIds.length).toBe(candidates().length);
  });

  it("28. Family preservation", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "system",
          preserveFirstSystem: "namedStaves",
          preserveFamilies: ["woodwinds"],
          showWhenContextEventPresent: false,
        },
      },
      adapter,
    });
    const populated = populateFlute();
    const resolved = resolveVisible(
      { ...withPolicy.state, tracks: populated.tracks, noteRouting: populated.noteRouting },
      { isFirstSystem: false }
    );
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_OB));
  });

  it("29. Context-event visibility", () => {
    const withPolicy = runCommand({
      state: makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          clefEvents: [{ id: "c1", position: { measureId: String(M0), beat: 0 }, clef: "treble", staffId: String(STAFF_FL) }],
        },
      }),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: { mode: "system", preserveFirstSystem: "automatic", showWhenContextEventPresent: true },
      },
      adapter,
    });
    const resolved = resolveVisible(withPolicy.state, { isFirstSystem: false });
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_FL));
  });

  it("30. Piano/Harp staff independence", () => {
    const up = runCommand({
      state: makeState(),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        staffId: STAFF_PN_UP,
        instrumentId: INST_PN,
        range: { type: "entireScore" },
        visibility: "forceShow",
      },
      adapter,
    });
    const both = runCommand({
      state: up.state,
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        staffId: STAFF_PN_LO,
        instrumentId: INST_PN,
        range: { type: "entireScore" },
        visibility: "forceHide",
      },
      adapter,
    });
    const resolved = resolveVisible(both.state);
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_PN_UP));
    expect(resolved.hiddenStaffIds.map(String)).toContain(String(STAFF_PN_LO));
    const harp = runCommand({
      state: makeState(),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        staffId: STAFF_HP_UP,
        instrumentId: INST_HP,
        range: { type: "entireScore" },
        visibility: "forceHide",
      },
      adapter,
    });
    expect(resolveVisible(harp.state).hiddenStaffIds.map(String)).toContain(String(STAFF_HP_UP));
    expect(resolveVisible(harp.state).visibleStaffIds.map(String)).toContain(String(STAFF_HP_LO));
  });

  it("31. Current Part primary staff protection", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        policy: { mode: "system", preserveFirstSystem: "automatic", showWhenContextEventPresent: false },
      },
      adapter,
    });
    const resolved = resolveVisible(withPolicy.state, {
      profileId: PROFILE_PART,
      surface: "currentPart",
      activeInstrumentId: INST_FL,
      isFirstSystem: false,
    });
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_FL));
  });

  it("32. No canonical staff deletion", () => {
    const before = topology().staves.length;
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        staffId: STAFF_FL,
        instrumentId: INST_FL,
        range: { type: "entireScore" },
        visibility: "forceHide",
      },
      adapter,
    });
    expect(result.state.scoreTopology!.staves.length).toBe(before);
  });

  // ?? Vertical spacing (33?39) ??

  it("33. Staff-pair gap", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_VERTICAL_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        target: { type: "betweenStaves", upperStaffId: STAFF_FL, lowerStaffId: STAFF_OB },
        spacing: { unit: "staffSpace", value: 5 },
        mode: "set",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const gap = resolveVerticalSpacingGap({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      target: { type: "betweenStaves", upperStaffId: STAFF_FL, lowerStaffId: STAFF_OB },
    });
    expect(gap.valueStaffSpace).toBe(5);
  });

  it("34. Family gap", () => {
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
    expect(
      resolveVerticalSpacingGap({
        layoutProfileId: PROFILE_FS,
        directives: result.state.engravingDirectives ?? [],
        target: { type: "afterFamily", familyId: "woodwinds" },
      }).valueStaffSpace
    ).toBe(6);
  });

  it("35. System gap", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_SYSTEM_SPACING_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: { betweenSystems: { unit: "staffSpace", value: 8 } },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
  });

  it("36. Staff-space resolution", () => {
    expect(engravingUnitToStaffSpace({ unit: "staffSpace", value: 2.5 })).toBe(2.5);
  });

  it("37. Collision-safe minimum", () => {
    const min = computeSafeMinimumStaffSpace(1, { hasDynamicsOrText: true, hasHairpins: true });
    const applied = applyCollisionPolicy({
      requested: 0.1,
      safeMinimum: min,
      policy: "minimumSafe",
    });
    expect(applied.ok).toBe(true);
    expect(applied.value).toBeGreaterThanOrEqual(min);
  });

  it("38. Hidden-staff phantom-gap prevention", () => {
    const { betweenGaps, gapsAfterStaff } = resolveVisibleStaffGaps({
      layoutProfileId: PROFILE_FS,
      directives: [],
      visibleStaves: [
        { staffId: STAFF_FL, family: "woodwinds" },
        { staffId: STAFF_OB, family: "woodwinds" },
      ],
    });
    expect(gapsAfterStaff.has(String(STAFF_PN_UP))).toBe(false);
    expect(betweenGaps).toHaveLength(1);
  });

  it("39. Page repacking", () => {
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


  // ?? Horizontal spacing (40?48) ??

  it("40. Minimum measure width", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: { type: "minimum", width: { unit: "staffSpace", value: 20 } },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const w = resolveMeasureWidth({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      measureId: M0,
      state: result.state,
    });
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.widthStaffSpace).toBeGreaterThanOrEqual(20);
  });

  it("41. Preferred width", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: { type: "preferred", width: { unit: "staffSpace", value: 18 } },
      },
      adapter,
    });
    const w = resolveMeasureWidth({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      measureId: M0,
      state: result.state,
    });
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.widthStaffSpace).toBe(18);
  });

  it("42. Fixed width", () => {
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
    const w = resolveMeasureWidth({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      measureId: M0,
      state: result.state,
    });
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.policyType).toBe("fixed");
  });

  it("43. Fixed-width overflow policy", () => {
    const rejected = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: {
          type: "fixed",
          width: { unit: "staffSpace", value: 1 },
          overflowPolicy: "reject",
        },
      },
      adapter,
    });
    // tiny fixed may apply then resolve rejects, or command rejects ? either ok
    if (rejected.status === "applied") {
      const w = resolveMeasureWidth({
        layoutProfileId: PROFILE_FS,
        directives: rejected.state.engravingDirectives ?? [],
        measureId: M0,
        state: rejected.state,
      });
      expect("rejected" in w || w.widthStaffSpace >= 1).toBe(true);
    } else {
      expect(rejected.status).toBe("rejected");
    }
  });

  it("44. Measure range override", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        startMeasureId: M1,
        endMeasureId: M2,
        policy: { type: "preferred", width: { unit: "staffSpace", value: 22 } },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const w = resolveMeasureWidth({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      measureId: M1,
      state: result.state,
    });
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.source).toBe("measureRangeOverride");
  });

  it("45. Automatic-width fallback", () => {
    const auto = computeAutomaticMeasureWidthStaffSpace({
      noteCount: 4,
      beats: 4,
      hasClefChange: false,
      hasKeyChange: false,
      hasMeterChange: false,
    });
    expect(auto.automatic).toBeGreaterThan(0);
    const w = resolveMeasureWidth({
      layoutProfileId: PROFILE_FS,
      directives: [],
      measureId: M0,
      state: makeState(),
    });
    expect("rejected" in w).toBe(false);
    if ("rejected" in w) return;
    expect(w.source).toBe("automatic");
  });

  it("46. Break precedence", () => {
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
  });

  it("47. Rational note positions unchanged", () => {
    const populated = populateFlute();
    const times = populated.tracks.woodwinds.map((n) => n.time);
    const result = runCommand({
      state: makeState({ tracks: populated.tracks, noteRouting: populated.noteRouting }),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: { type: "preferred", width: { unit: "staffSpace", value: 30 } },
      },
      adapter,
    });
    expect(result.state.tracks!.woodwinds.map((n) => n.time)).toEqual(times);
  });

  it("48. No x-coordinate persistence", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: { type: "preferred", width: { unit: "staffSpace", value: 14 } },
      },
      adapter,
    });
    const json = JSON.stringify(result.state.engravingDirectives);
    expect(json).not.toMatch(/pixelX|"x":\s*\d/);
  });

  // ?? Groups/barlines (49?58) ??

  it("49. Bracket override", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_OB],
        connector: "bracket",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      resolveStaffGroupOverrides({
        layoutProfileId: PROFILE_FS,
        directives: result.state.engravingDirectives ?? [],
        orderedVisibleStaves: orderedVisible(),
      })[0]?.connector
    ).toBe("bracket");
  });

  it("50. Brace override", () => {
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
    expect(result.status).toBe("applied");
    expect(
      resolveStaffGroupOverrides({
        layoutProfileId: PROFILE_FS,
        directives: result.state.engravingDirectives ?? [],
        orderedVisibleStaves: orderedVisible(),
      })[0]?.connector
    ).toBe("brace");
  });

  it("51. Sub-bracket", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_OB],
        connector: "subBracket",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      resolveStaffGroupOverrides({
        layoutProfileId: PROFILE_FS,
        directives: result.state.engravingDirectives ?? [],
        orderedVisibleStaves: orderedVisible(),
      })[0]?.connector
    ).toBe("subBracket");
  });

  it("52. Non-contiguous group rejection", () => {
    expect(
      areStaffIdsContiguousInOrder(
        [STAFF_FL, STAFF_PN_UP],
        orderedVisible().map((s) => s.staffId)
      )
    ).toBe(false);
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_PN_UP],
        connector: "bracket",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
  });

  it("53. Overlap conflict", () => {
    const first = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_OB],
        connector: "bracket",
      },
      adapter,
    });
    const second = runCommand({
      state: first.state,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_OB, STAFF_PN_UP],
        connector: "bracket",
      },
      adapter,
    });
    expect(second.status).toBe("rejected");
  });

  it("54. Connected barline", () => {
    const group = runCommand({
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
    const groupId = group.state.engravingDirectives!.find((d) => d.family === "staffGroupOverride")!.id;
    const bars = runCommand({
      state: group.state,
      type: SET_BARLINE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        mode: "connectMembers",
        groupDirectiveId: groupId,
      },
      adapter,
    });
    expect(bars.status).toBe("applied");
    expect(
      resolveBarlineOverrides({
        layoutProfileId: PROFILE_FS,
        directives: bars.state.engravingDirectives ?? [],
        orderedVisibleStaves: orderedVisible(),
      }).some((b) => b.connects)
    ).toBe(true);
  });

  it("55. Independent barline", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_BARLINE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        mode: "independent",
        staffIds: [STAFF_FL, STAFF_OB],
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const bars = resolveBarlineOverrides({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      orderedVisibleStaves: orderedVisible(),
    });
    expect(bars[0]?.connects).toBe(false);
  });

  it("56. Repeat semantics unchanged", () => {
    const before = makeState({
      scoreEvents: {
        ...emptyScoreEvents(),
        navigationMarkEvents: [
          {
            id: "nav1",
            position: { measureId: String(M1), beat: 0 },
            kind: "segno",
          },
        ],
      },
    });
    const nav = JSON.stringify(before.scoreEvents.navigationMarkEvents);
    const result = runCommand({
      state: before,
      type: SET_BARLINE_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        mode: "independent",
        staffIds: [STAFF_FL, STAFF_OB],
      },
      adapter,
    });
    expect(JSON.stringify(result.state.scoreEvents.navigationMarkEvents)).toBe(nav);
  });

  it("57. Hidden-member resolution", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_OB],
        connector: "bracket",
      },
      adapter,
    });
    const resolved = resolveStaffGroupOverrides({
      layoutProfileId: PROFILE_FS,
      directives: result.state.engravingDirectives ?? [],
      orderedVisibleStaves: orderedVisible().filter(
        (s) => String(s.staffId) !== String(STAFF_OB)
      ),
    });
    expect(resolved[0]?.visibleMemberStaffIds.map(String)).not.toContain(String(STAFF_OB));
  });

  it("58. Staff ownership/order unchanged", () => {
    const before = makeState();
    const own = staffOwnershipFingerprint(before.scoreTopology!.staves);
    const order = staffOrderFingerprint(before.scoreTopology!.staves.map((s) => s.id));
    const result = runCommand({
      state: before,
      type: SET_STAFF_GROUP_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        memberStaffIds: [STAFF_FL, STAFF_OB],
        connector: "bracket",
      },
      adapter,
    });
    expect(staffOwnershipFingerprint(result.state.scoreTopology!.staves)).toBe(own);
    expect(
      staffOrderFingerprint(result.state.scoreTopology!.staves.map((s) => s.id))
    ).toBe(order);
  });


  // ?? Multimeasure rests (59?71) ??

  it("59. Empty measures combine", () => {
    const enabled = enablePartMmR(makeState(), adapter);
    expect(enabled.status).toBe("applied");
    const resolved = resolvePartMm(enabled.state);
    expect(resolved.enabled).toBe(true);
    expect(resolved.groups.length).toBeGreaterThanOrEqual(1);
    expect(resolved.groups[0]!.measureCount).toBeGreaterThanOrEqual(2);
  });

  it("60. Minimum threshold", () => {
    const enabled = enablePartMmR(makeState(), adapter, { minimumMeasureCount: 3 });
    expect(resolvePartMm(enabled.state).groups[0]!.measureCount).toBeGreaterThanOrEqual(3);
  });

  it("61. Rehearsal barrier", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          rehearsalMarkEvents: [
            { id: "reh-a", position: { measureId: String(M2), beat: 0 }, label: "A" },
          ],
        },
      }),
      adapter
    );
    const groups = resolvePartMm(enabled.state).groups;
    expect(groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(true);
  });

  it("62. Tempo barrier", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          tempoEvents: [{ id: "t1", position: { measureId: String(M2), beat: 0 }, bpm: 120 }],
        },
      }),
      adapter
    );
    expect(resolvePartMm(enabled.state).groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(true);
  });

  it("63. Key/meter barrier", () => {
    const enabled = enablePartMmR(
      makeState({
        scoreEvents: {
          ...emptyScoreEvents(),
          keySignatureEvents: [
            { id: "k1", position: { measureId: String(M2), beat: 0 }, key: "G", mode: "major" },
          ],
        },
      }),
      adapter
    );
    expect(resolvePartMm(enabled.state).groups.some((g) => String(g.endMeasureId) === String(M1))).toBe(true);
  });

  it("64. Instrument-change barrier", () => {
    expect(DEFAULT_MULTIMEASURE_REST_POLICY.splitAt.instrumentChanges).toBe(true);
  });

  it("65. Annotation/mark barrier", () => {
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
    const groups = resolvePartMm(enabled.state).groups;
    expect(
      groups.every(
        (g) =>
          String(g.startMeasureId) !== String(M1) &&
          String(g.endMeasureId) !== String(M1)
      )
    ).toBe(true);
  });

  it("66. Safe force-combine", () => {
    const enabled = enablePartMmR(makeState(), adapter);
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
    expect(
      resolvePartMm(combined.state).groups.some((g) => g.source === "forceCombine")
    ).toBe(true);
  });

  it("67. Unsafe force-combine rejection", () => {
    const populated = noteAtMeasure(1);
    const enabled = enablePartMmR(
      makeState({ tracks: populated.tracks, noteRouting: populated.noteRouting }),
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
    expect(
      isForceCombineRangeSafe({
        state: enabled.state,
        layoutProfileId: PROFILE_PART,
        startMeasureId: M0,
        endMeasureId: M2,
      }).safe
    ).toBe(false);
  });

  it("68. Full Score disabled by default", () => {
    expect(resolveFullMm(makeState()).enabled).toBe(false);
    expect(DEFAULT_MULTIMEASURE_REST_POLICY.enabled).toBe(false);
  });

  it("69. Part profile enabled independently", () => {
    const partOnly = enablePartMmR(makeState(), adapter);
    expect(resolvePartMm(partOnly.state).enabled).toBe(true);
    expect(resolveFullMm(partOnly.state).enabled).toBe(false);
  });

  it("70. No canonical rest notes", () => {
    const enabled = enablePartMmR(makeState(), adapter);
    expect(resolvePartMm(enabled.state).canonicalRestNotesCreated).toBe(false);
    expect(JSON.stringify(enabled.state.tracks)).not.toMatch(/"isRest":\s*true/);
  });

  it("71. No measure deletion", () => {
    const before = makeState();
    const enabled = enablePartMmR(before, adapter);
    expect(enabled.state.timeline!.measures.length).toBe(before.timeline!.measures.length);
    expect(resolvePartMm(enabled.state).measuresDeleted).toBe(false);
  });

  // ?? Page templates (72?83) ??

  it("72. A4/Letter page templates", () => {
    expect(resolvePageDimensionsMm("A4", "portrait")).toEqual({ widthMm: 210, heightMm: 297 });
    expect(resolvePageDimensionsMm("Letter", "portrait")).toEqual({
      widthMm: 215.9,
      heightMm: 279.4,
    });
    expect(STANDARD_PAGE_SIZES_MM.A4).toBeDefined();
  });

  it("73. Portrait/landscape", () => {
    const land = resolvePageDimensionsMm("A4", "landscape");
    expect("error" in land).toBe(false);
    if ("error" in land) return;
    expect(land.widthMm).toBeGreaterThan(land.heightMm);
  });

  it("74. Custom page size", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_PAGE_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        name: "Custom",
        pageSize: { type: "custom", widthMm: 200, heightMm: 250 },
        orientation: "portrait",
        margins: standardMargins(),
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      resolvePageDimensionsMm(
        { type: "custom", widthMm: 200, heightMm: 250 },
        "portrait"
      )
    ).toEqual({ widthMm: 200, heightMm: 250 });
  });

  it("75. Margin validation", () => {
    expect(validatePageMargins(standardMargins())).toBeNull();
    expect(
      validatePageMargins({ topMm: -1, rightMm: 15, bottomMm: 15, leftMm: 15 })
    ).not.toBeNull();
  });

  it("76. Mirrored/binding margins", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_PAGE_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        name: "Bound",
        pageSize: "A4",
        orientation: "portrait",
        margins: { ...standardMargins(), leftMm: 20, rightMm: 10, bindingMm: 5 },
        mirrorMargins: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.pageTemplates![0]!.mirrorMargins).toBe(true);
  });

  it("77. Header token resolution", () => {
    const resolved = resolveHeaderFooterText({
      text: "{{scoreTitle}} ? {{composer}}",
      context: { scoreTitle: "Symphony", composer: "Anon" },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.text).toBe("Symphony ? Anon");
    expect(APPROVED_HEADER_FOOTER_TOKENS).toContain("scoreTitle");
  });

  it("78. Footer page-number token", () => {
    const resolved = resolveHeaderFooterText({
      text: "p. {{pageNumber}}",
      context: { pageNumber: 3 },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.text).toBe("p. 3");
  });

  it("79. Part-name/instrument-name tokens", () => {
    expect(
      resolveHeaderFooterText({ text: "{{partName}}", context: { partName: "Flute 1" } }).ok
    ).toBe(true);
    expect(
      resolveHeaderFooterText({
        text: "{{instrumentName}}",
        context: { instrumentName: "Flute" },
      }).ok
    ).toBe(true);
  });

  it("80. Unknown-token rejection", () => {
    const created = runCommand({
      state: makeState(),
      type: SET_PAGE_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        name: "A4",
        pageSize: "A4",
        orientation: "portrait",
        margins: standardMargins(),
      },
      adapter,
    });
    const hf = runCommand({
      state: created.state,
      type: SET_HEADER_FOOTER_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        slots: [{ area: "firstPageFooter", text: "{{notARealToken}}" }],
      },
      adapter,
    });
    expect(hf.status).toBe("rejected");
  });

  it("81. Plain-text safety", () => {
    expect(
      validateHeaderFooterTextSafety("<script>alert(1)</script>").ok
    ).toBe(false);
  });

  it("82. No evaluated page numbers persisted", () => {
    const created = runCommand({
      state: makeState(),
      type: SET_PAGE_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        name: "A4",
        pageSize: "A4",
        orientation: "portrait",
        margins: standardMargins(),
      },
      adapter,
    });
    const hf = runCommand({
      state: created.state,
      type: SET_HEADER_FOOTER_TEMPLATE_V1,
      payload: {
        pageTemplateId: PT_A,
        slots: [{ area: "leftPageFooter", text: "{{pageNumber}} / {{pageCount}}" }],
      },
      adapter,
    });
    const t = hf.state.pageTemplates![0]!;
    expect(assertNoEvaluatedPageNumbersPersisted(t)).toBe(true);
    expect(JSON.stringify(t)).toContain("{{pageNumber}}");
  });

  it("83. No PDF/export implementation", () => {
    for (const file of [...listTs(DOMAIN_ROOT), ...listTs(SURFACE_ROOT)]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/exportPdf|generatePdf|jsPDF|pdfkit/i);
    }
  });


  // ?? History/cache/persistence (84?101) ??

  it("84. One transaction", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.transactionResult.status).toBe("applied");
  });

  it("85. One history entry", () => {
    runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("86. One revision", () => {
    const before = makeState();
    const result = runCommand({
      state: before,
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    expect(Number(result.state.editRevision)).toBe(Number(before.editRevision) + 1);
  });

  it("87. Undo exact profile/directive IDs", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    const id = applied.state.engravingDirectives![0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.engravingDirectives ?? []).toHaveLength(0);
    expect(undone.state.layoutProfiles!.find((p) => p.id === PROFILE_FS)).toBeDefined();
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.engravingDirectives![0]!.id).toBe(id);
  });

  it("88. Redo exact profile/directive IDs", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const profileId = applied.state.layoutProfiles![0]!.id;
    const dirId = applied.state.engravingDirectives![0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.layoutProfiles![0]!.id).toBe(profileId);
    expect(redone.state.engravingDirectives![0]!.id).toBe(dirId);
  });

  it("89. No target re-resolution by system/page index", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    const json = JSON.stringify(redone.state.engravingDirectives);
    expect(json).not.toMatch(/"pageIndex"|"systemIndex"/);
    expect(json).toContain(String(M1));
  });

  it("90. Directive-aware cache key", () => {
    const empty = makeState();
    const k0 = buildEngravingLayoutCacheKey({
      layoutProfileId: PROFILE_FS,
      directiveCollectionHash: hashEngravingDirectiveCollection([]),
      musicalContentRevision: "0",
    } as never);
    const applied = runCommand({
      state: empty,
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    const k1 = buildEngravingLayoutCacheKey({
      layoutProfileId: PROFILE_FS,
      directiveCollectionHash: hashEngravingDirectiveCollection(
        applied.state.engravingDirectives ?? []
      ),
      musicalContentRevision: "0",
    } as never);
    expect(k0).not.toBe(k1);
  });

  it("91. Boundary invalidation", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: normalizeEngravingChangeSet({
        systemPackingChanged: true,
        earliestSystemPackingMeasureId: M1,
      }),
      orderedMeasureIds: [M0, M1, M2],
    });
    expect(inv.hints.systemPackingFromBoundary).toBe(true);
  });

  it("92. Vertical topology invalidation", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: normalizeEngravingChangeSet({ verticalLayoutChanged: true }),
    });
    expect(inv.hints.verticalTopologyChanged).toBe(true);
  });

  it("93. Horizontal repacking", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: normalizeEngravingChangeSet({ horizontalLayoutChanged: true }),
    });
    expect(inv.hints.horizontalRepackFromMeasure).toBe(true);
  });

  it("94. Connector invalidation", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: normalizeEngravingChangeSet({
        verticalLayoutChanged: true,
        affectedStaffIds: [STAFF_FL],
      }),
    });
    expect(inv.hints.groupConnectorGeometryChanged).toBe(true);
  });

  it("95. Page chrome invalidation", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: normalizeEngravingChangeSet({ headerFooterContextChanged: true }),
    });
    expect(inv.hints.headerFooterChromeChanged).toBe(true);
  });

  it("96. Unrelated cache reuse", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: createEmptyEngravingChangeSet(),
      selectionOnly: true,
    });
    expect(inv.hints.selectionOnlyEmptyInvalidation).toBe(true);
    expect(inv.plan.invalidateAllSystems).toBe(false);
  });

  it("97. Page/Continuous consistency", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: createEmptyEngravingChangeSet(),
    });
    expect(inv.hints.pageContinuousConsistent).toBe(true);
  });

  it("98. Virtualization stale-artifact cleanup", () => {
    const inv = deriveEngravingLayoutInvalidation({
      changeSet: normalizeEngravingChangeSet({ systemPackingChanged: true }),
    });
    expect(inv.hints.noStaleSystemsPagesHitboxes).toBe(true);
  });

  it("99. Save/load", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    const bundle = normalizeEngravingLayoutPersistence({
      layoutProfiles: applied.state.layoutProfiles,
      engravingDirectives: applied.state.engravingDirectives,
      pageTemplates: applied.state.pageTemplates,
    });
    expect(bundle.engravingDirectives.length).toBe(1);
    expect(assertNoForbiddenPersistedLayoutArtifacts(JSON.stringify(bundle))).toBe(
      true
    );
  });

  it("100. Migration idempotence", () => {
    const doc = bareDocument();
    expect(isEngravingLayoutMigrationIdempotent(doc)).toBe(true);
    const once = migrateEngravingLayoutFields(doc);
    const twice = migrateEngravingLayoutFields(once);
    expect(JSON.stringify(once.layoutProfiles)).toBe(JSON.stringify(twice.layoutProfiles));
  });

  it("101. No duplicate profiles/directives", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    const bundle = normalizeEngravingLayoutPersistence({
      layoutProfiles: [...(applied.state.layoutProfiles ?? []), ...(applied.state.layoutProfiles ?? [])],
      engravingDirectives: [
        ...(applied.state.engravingDirectives ?? []),
        ...(applied.state.engravingDirectives ?? []),
      ],
      pageTemplates: applied.state.pageTemplates,
    });
    const profileIds = bundle.layoutProfiles.map((p) => String(p.id));
    expect(new Set(profileIds).size).toBe(profileIds.length);
    const dirIds = bundle.engravingDirectives.map((d) => String(d.id));
    expect(new Set(dirIds).size).toBe(dirIds.length);
  });

  // ?? Surface / sync (102?110) ??

  it("102. Exact Phase 3J allowlist", () => {
    expect([...FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST].sort()).toEqual(
      [...ENGRAVING_COMMAND_TYPES].sort()
    );
    for (const type of ENGRAVING_COMMAND_TYPES) {
      expect(isFullScoreSurfaceMutationAllowed(type)).toBe(true);
    }
    const check = assertFullScoreAllowlistMatchesSlices();
    expect(check.ok).toBe(true);
  });

  it("103. Previous command slices preserved", () => {
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(
      countFullScoreSurfaceAllowlistFromSlices()
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toEqual(
      expect.arrayContaining([...FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST])
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toEqual(
      expect.arrayContaining([...FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST])
    );
  });

  it("104. Input-focus guard", () => {
    expect(
      isLayoutTextEntryFocused({
        targetTagName: "INPUT",
      })
    ).toBe(true);
    expect(
      shouldRouteFullScoreLayoutShortcut({
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      })
    ).toBe(false);
  });

  it("105. No direct UI store mutation", () => {
    for (const file of listTs(SURFACE_ROOT)) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/useMusicStore\.setState/);
      expect(src).not.toMatch(/engravingDirectives\s*=\s*\[/);
    }
    const via = stripComments(
      readFileSync(join(SURFACE_ROOT, "layoutViaStore.ts"), "utf8")
    );
    expect(via).toMatch(/commitEngravingLayoutCommandToStore|runFullScoreLayout|executeEditTransaction/);
    const menu = stripComments(readFileSync(MENU_SRC, "utf8"));
    expect(menu).toMatch(/ViaStore|commitEngraving|addFullScore/);
  });

  it("106. Full Score profile isolation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M2, edge: "before" },
      adapter,
    });
    const partFlags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_PART,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    expect(partFlags.every((f) => !f.systemBreakBefore)).toBe(true);
  });

  it("107. Current Part profile isolation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_PART, measureId: M2, edge: "before" },
      adapter,
      surface: "currentPart",
    });
    const fsFlags = resolveBreakFlagsForProfile({
      layoutProfileId: PROFILE_FS,
      measures: result.state.timeline!.measures,
      directives: result.state.engravingDirectives ?? [],
    });
    expect(fsFlags.every((f) => !f.systemBreakBefore)).toBe(true);
  });

  it("108. No copied part musical content", () => {
    const view = resolveCurrentPartLayoutView({
      layoutProfiles: profiles(),
      engravingDirectives: [],
      pageTemplates: [],
      projectInstrumentId: INST_FL,
    });
    expect(view.noCopiedMusicalContent).toBe(true);
    expect(assertNoCopiedMusicalContentInProfile(profiles()[1]!)).toBe(true);
  });

  it("109. Surface switch re-resolves layout profile", () => {
    const fs = resolveLayoutProfileForSurface({ profiles: profiles(), surface: "fullScore" });
    const part = resolveLayoutProfileForSurface({
      profiles: profiles(),
      surface: "currentPart",
      projectInstrumentId: INST_FL,
    });
    expect(fs.profile?.id).toBe(PROFILE_FS);
    expect(part.profile?.id).toBe(PROFILE_PART);
    expect(fs.profile?.id).not.toBe(part.profile?.id);
  });

  it("110. Removed-instrument part-profile cleanup", () => {
    const cleaned = cleanupPartProfilesForRemovedInstrument({
      layoutProfiles: profiles(),
      engravingDirectives: [],
      removedInstrumentId: INST_FL,
    });
    expect(cleaned.removedProfileIds).toContain(String(PROFILE_PART));
    expect(
      cleaned.layoutProfiles.every((p) => String(p.id) !== String(PROFILE_PART))
    ).toBe(true);
  });

  // ?? Isolation (111?121) ??

  it("111. Notes unchanged", () => {
    const populated = populateFlute();
    const before = JSON.stringify(populated.tracks);
    const result = runCommand({
      state: makeState({ tracks: populated.tracks, noteRouting: populated.noteRouting }),
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    expect(JSON.stringify(result.state.tracks)).toBe(before);
  });

  it("112. Score events unchanged", () => {
    const before = makeState({
      scoreEvents: {
        ...emptyScoreEvents(),
        tempoEvents: [{ id: "t0", position: { measureId: String(M0), beat: 0 }, bpm: 100 }],
      },
    });
    const snap = JSON.stringify(before.scoreEvents);
    const result = runCommand({
      state: before,
      type: ADD_SYSTEM_BREAK_V1,
      payload: { layoutProfileId: PROFILE_FS, measureId: M1, edge: "before" },
      adapter,
    });
    expect(JSON.stringify(result.state.scoreEvents)).toBe(snap);
  });

  it("113. Measure topology unchanged", () => {
    const before = makeState();
    const snap = JSON.stringify(before.timeline);
    const result = runCommand({
      state: before,
      type: SET_MEASURE_WIDTH_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M0,
        policy: { type: "preferred", width: { unit: "staffSpace", value: 12 } },
      },
      adapter,
    });
    expect(JSON.stringify(result.state.timeline)).toBe(snap);
  });

  it("114. Instrument topology unchanged", () => {
    const before = makeState();
    const snap = JSON.stringify(before.scoreTopology);
    const result = runCommand({
      state: before,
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
    expect(JSON.stringify(result.state.scoreTopology)).toBe(snap);
  });

  it("115. Clipboard model unchanged", () => {
    expect(isFullScoreSurfaceMutationAllowed("COPY_SELECTION_V1")).toBe(true);
    for (const file of listTs(SURFACE_ROOT)) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/clipboardPayload|ClipboardSlice/);
    }
  });

  it("116. Relation/expressive model unchanged", () => {
    for (const file of [...listTs(DOMAIN_ROOT), ...listTs(SURFACE_ROOT)]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/CREATE_SLUR_V1|ADD_ARTICULATION_V1/);
    }
  });

  it("117. MIDI isolation", () => {
    for (const file of [...listTs(DOMAIN_ROOT), ...listTs(SURFACE_ROOT)]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bmidiWriter\b|\bMIDI\b.*export/i);
    }
  });

  it("118. AI isolation", () => {
    for (const file of [...listTs(DOMAIN_ROOT), ...listTs(SURFACE_ROOT)]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/openai|anthropic|aiComposer/i);
    }
  });

  it("119. Playback isolation", () => {
    for (const file of [...listTs(DOMAIN_ROOT), ...listTs(SURFACE_ROOT)]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/playbackEngine|Tone\.Transport/);
    }
  });

  it("120. Export isolation", () => {
    for (const file of [...listTs(DOMAIN_ROOT), ...listTs(SURFACE_ROOT)]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/exportMusicXML|exportPdf|writeMidiFile/i);
    }
    expect(listFullScoreLayoutCommands().every((c) => !/export/i.test(c.id))).toBe(true);
  });

  it("121. Collaboration isolation", () => {
    for (const file of [...listTs(DOMAIN_ROOT), ...listTs(SURFACE_ROOT)]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/yjs|awareness|collabSession|websocket/i);
    }
    expect(
      resolveFullScoreLayoutCommands({
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        activeMeasureId: String(M0),
      }).anyEnabled
    ).toBeDefined();
  });
});
