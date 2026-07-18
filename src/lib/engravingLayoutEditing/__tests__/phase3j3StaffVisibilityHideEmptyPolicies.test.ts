/**
 * Phase 3J.3 — Staff visibility and hide-empty-staves policies.
 * No spacing. No Phase 3J.4. No React UI.
 * Does not conflate Phase 3H project-instrument visibility.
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
  REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  REMOVE_STAFF_VISIBILITY_OVERRIDE_V1,
  SET_HIDE_EMPTY_STAVES_POLICY_V1,
  SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  SET_STAFF_VISIBILITY_OVERRIDE_V1,
  createVisibilityDirectiveRegistry,
  effectiveHideEmptyMode,
  resolveConnectorMembership,
  resolveStaffLabelMembership,
  resolveStaffSemanticEmptiness,
  resolveStaffVisibility,
  type LayoutProfile,
  type StaffVisibilityCandidate,
} from "@/lib/engravingLayoutEditing";
import {
  asGroupId,
  asInstrumentId,
  asLayoutProfileId,
  asMeasureId,
  asNoteId,
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { asDynamicMarkId } from "@/types/expressiveMarks";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";

const MODULE_ROOT = join(process.cwd(), "src/lib/engravingLayoutEditing");
const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const M3 = asMeasureId("m-delta");
const PROFILE_FS = asLayoutProfileId("profile-full");
const PROFILE_PART = asLayoutProfileId("profile-part-piano");
const INST_FL = asInstrumentId("inst-fl");
const INST_PN = asInstrumentId("inst-pn");
const INST_HP = asInstrumentId("inst-hp");
const STAFF_FL = asStaffId("staff-fl");
const STAFF_PN_UP = asStaffId("staff-pn-up");
const STAFF_PN_LO = asStaffId("staff-pn-lo");
const STAFF_HP_UP = asStaffId("staff-hp-up");
const STAFF_HP_LO = asStaffId("staff-hp-lo");
const STAFF_DIV = asStaffId("staff-fl-div");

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
      supportsDivisi: true,
      supportsMultipleVoices: true,
      visible: true,
    },
    {
      id: INST_PN,
      templateKey: "piano",
      displayName: "Piano",
      shortName: "Pno",
      family: "keyboard",
      scoreOrder: 2,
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
      scoreOrder: 3,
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
    {
      id: STAFF_DIV,
      instrumentId: INST_FL,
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
      name: "Piano Part",
      target: { type: "part", projectInstrumentId: INST_PN },
      enabled: true,
    },
  ];
}

function candidates(): StaffVisibilityCandidate[] {
  return [
    {
      staffId: STAFF_FL,
      instrumentId: INST_FL,
      family: "woodwinds",
      role: "main",
      isPrimary: true,
      shortName: "Fl",
    },
    {
      staffId: STAFF_PN_UP,
      instrumentId: INST_PN,
      family: "keyboard",
      role: "upper",
      isPrimary: true,
      shortName: "Pno",
    },
    {
      staffId: STAFF_PN_LO,
      instrumentId: INST_PN,
      family: "keyboard",
      role: "lower",
      shortName: "Pno",
    },
    {
      staffId: STAFF_HP_UP,
      instrumentId: INST_HP,
      family: "other",
      role: "upper",
      shortName: "Hp",
    },
    {
      staffId: STAFF_HP_LO,
      instrumentId: INST_HP,
      family: "other",
      role: "lower",
      shortName: "Hp",
    },
    {
      staffId: STAFF_DIV,
      instrumentId: INST_FL,
      family: "woodwinds",
      role: "divisi",
      shortName: "Fl div",
    },
  ];
}

function populateFlute(tracks: Tracks, noteRouting = emptyNoteRoutingState()) {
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

function populatePianoUpper(
  tracks: Tracks,
  noteRouting = emptyNoteRoutingState(),
  time = 0
) {
  const note = createNote({
    id: "n-pn-up",
    pitch: "E4",
    duration: 1,
    velocity: 70,
    time,
    instrument: "piano",
    track: "percussion",
  });
  tracks.percussion.push(note);
  noteRouting.assignments[note.id] = {
    noteId: asNoteId(note.id),
    staffId: STAFF_PN_UP,
    origin: "explicit",
  };
  return { tracks, noteRouting };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    timeline: baseTimeline(),
    tracks: emptyTracks(),
    noteRouting: emptyNoteRoutingState(),
    scoreEvents: {
      tempoEvents: [...EMPTY_SCORE_EVENTS.tempoEvents],
      keySignatureEvents: [...EMPTY_SCORE_EVENTS.keySignatureEvents],
      timeSignatureEvents: [...EMPTY_SCORE_EVENTS.timeSignatureEvents],
      clefEvents: [...EMPTY_SCORE_EVENTS.clefEvents],
      rehearsalMarkEvents: [...EMPTY_SCORE_EVENTS.rehearsalMarkEvents],
    },
    layoutProfiles: profiles(),
    engravingDirectives: [],
    scoreTopology: {
      instruments: instruments(),
      staves: staves(),
      groups: [
        {
          id: asGroupId("grp-ww"),
          staffIds: [STAFF_FL, STAFF_DIV],
          name: "Woodwinds",
          connector: "bracket",
          barlinePolicy: "group",
          family: "woodwinds",
        },
        {
          id: asGroupId("grp-pn"),
          staffIds: [STAFF_PN_UP, STAFF_PN_LO],
          name: "Piano",
          connector: "brace",
          barlinePolicy: "group",
          family: "keyboard",
        },
      ],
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
    prefix: "j3",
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
    registry: createVisibilityDirectiveRegistry(),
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

describe("Phase 3J.3 — staff visibility and hide-empty policies", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Force-show staff", () => {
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
    const resolved = resolveVisible(result.state);
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_FL));
    expect(resolved.reasons[String(STAFF_FL)]).toBe("forceShow");
  });

  it("2. Force-hide empty staff", () => {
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
    expect(result.status).toBe("applied");
    const resolved = resolveVisible(result.state);
    expect(resolved.hiddenStaffIds.map(String)).toContain(String(STAFF_FL));
    expect(resolved.reasons[String(STAFF_FL)]).toBe("forceHide");
  });

  it("3. Force-hide populated staff rejection", () => {
    const populated = populateFlute(emptyTracks());
    const result = runCommand({
      state: makeState({
        tracks: populated.tracks,
        noteRouting: populated.noteRouting,
      }),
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
    expect(
      result.transactionResult.diagnostics.some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_VISIBILITY_POPULATED_HIDE_REJECTED
      )
    ).toBe(true);
  });

  it("4. Explicit destructive/visibility policy where supported", () => {
    const populated = populateFlute(emptyTracks());
    const result = runCommand({
      state: makeState({
        tracks: populated.tracks,
        noteRouting: populated.noteRouting,
      }),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        staffId: STAFF_FL,
        instrumentId: INST_FL,
        range: { type: "entireScore" },
        visibility: "forceHide",
        populatedHidePolicy: "allowHidePopulated",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const resolved = resolveVisible(result.state);
    expect(resolved.hiddenStaffIds.map(String)).toContain(String(STAFF_FL));
  });

  it("5. Automatic visibility", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        staffId: STAFF_FL,
        instrumentId: INST_FL,
        range: { type: "entireScore" },
        visibility: "automatic",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    // With hide-empty off (default), empty staff stays visible under automatic.
    const resolved = resolveVisible(result.state);
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_FL));
  });

  it("6. System hide-empty policy", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "system",
          preserveFirstSystem: "namedStaves",
          showWhenContextEventPresent: false,
        },
      },
      adapter,
    });
    expect(withPolicy.status).toBe("applied");
    const populated = populatePianoUpper(emptyTracks(), emptyNoteRoutingState(), 4);
    const state = {
      ...withPolicy.state,
      tracks: populated.tracks,
      noteRouting: populated.noteRouting,
    };
    const resolved = resolveVisible(state, {
      unitMeasureIds: [M1, M2],
      isFirstSystem: false,
    });
    expect(resolved.effectiveMode).toBe("system");
    expect(resolved.hiddenStaffIds.map(String)).toContain(String(STAFF_FL));
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_PN_UP));
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_PN_LO));
  });

  it("7. Page hide-empty policy", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "page",
          preserveFirstSystem: "namedStaves",
          showWhenContextEventPresent: false,
        },
      },
      adapter,
    });
    const populated = populateFlute(emptyTracks());
    const resolved = resolveVisible(
      {
        ...withPolicy.state,
        tracks: populated.tracks,
        noteRouting: populated.noteRouting,
      },
      { unitMeasureIds: [M0, M1, M2, M3], scrollMode: "page", isFirstSystem: false }
    );
    expect(resolved.effectiveMode).toBe("page");
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_FL));
    expect(resolved.hiddenStaffIds.map(String)).toContain(String(STAFF_HP_UP));
  });

  it("8. First-system preservation", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "system",
          preserveFirstSystem: "allStaves",
          showWhenContextEventPresent: false,
        },
      },
      adapter,
    });
    const resolved = resolveVisible(withPolicy.state, {
      isFirstSystem: true,
      unitMeasureIds: [M0],
    });
    expect(resolved.visibleStaffIds).toHaveLength(candidates().length);
    expect(
      Object.values(resolved.reasons).every((r) => r === "preserveFirstSystem")
    ).toBe(true);
  });

  it("9. Preserve family", () => {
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
    const resolved = resolveVisible(withPolicy.state, { isFirstSystem: false });
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_FL));
    expect(resolved.reasons[String(STAFF_FL)]).toBe("preserveFamily");
    expect(resolved.hiddenStaffIds.map(String)).toContain(String(STAFF_HP_UP));
  });

  it("10. Minimum visible staff per family", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "system",
          preserveFirstSystem: "namedStaves",
          minimumVisibleStavesPerFamily: 1,
          showWhenContextEventPresent: false,
        },
      },
      adapter,
    });
    const resolved = resolveVisible(withPolicy.state, { isFirstSystem: false });
    const woodwindVisible = resolved.visibleStaffIds.filter((id) =>
      [STAFF_FL, STAFF_DIV].map(String).includes(String(id))
    );
    expect(woodwindVisible.length).toBeGreaterThanOrEqual(1);
    expect(
      woodwindVisible.some(
        (id) =>
          resolved.reasons[String(id)] === "minimumVisibleStavesPerFamily"
      )
    ).toBe(true);
  });

  it("11. Context event prevents hiding", () => {
    const withPolicy = runCommand({
      state: makeState({
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [
            {
              id: "reh-a",
              position: { measureId: String(M1), beat: 0 },
              label: "A",
            },
          ],
        },
      }),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "system",
          preserveFirstSystem: "namedStaves",
          showWhenContextEventPresent: true,
        },
      },
      adapter,
    });
    const emptiness = resolveStaffSemanticEmptiness({
      state: withPolicy.state,
      staffId: STAFF_FL,
      instrumentId: INST_FL,
      range: {
        type: "measureRange",
        startMeasureId: M1,
        endMeasureId: M1,
      },
      showWhenContextEventPresent: true,
    });
    expect(emptiness.empty).toBe(false);
    expect(emptiness.reasons).toContain("rehearsalContext");
    const resolved = resolveVisible(withPolicy.state, {
      unitMeasureIds: [M1],
      isFirstSystem: false,
    });
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_FL));
  });

  it("12. Dynamic/mark prevents hiding under policy", () => {
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics[String(asDynamicMarkId("dyn-1"))] = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-1"),
      anchor: {
        instrumentId: INST_FL,
        staffId: STAFF_FL,
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
      },
      kind: "f",
      placement: "below",
      origin: "explicit",
    };
    const withPolicy = runCommand({
      state: makeState({ expressiveMarks: expressive }),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "system",
          preserveFirstSystem: "namedStaves",
          showWhenContextEventPresent: false,
        },
      },
      adapter,
    });
    const emptiness = resolveStaffSemanticEmptiness({
      state: withPolicy.state,
      staffId: STAFF_FL,
      instrumentId: INST_FL,
    });
    expect(emptiness.empty).toBe(false);
    expect(emptiness.reasons).toContain("dynamics");
    const resolved = resolveVisible(withPolicy.state, { isFirstSystem: false });
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_FL));
  });

  it("13. Piano upper/lower independence", () => {
    const hideLower = runCommand({
      state: makeState(),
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
    const resolved = resolveVisible(hideLower.state);
    expect(resolved.hiddenStaffIds.map(String)).toContain(String(STAFF_PN_LO));
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_PN_UP));
  });

  it("14. Harp upper/lower independence", () => {
    const hideUpper = runCommand({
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
    const resolved = resolveVisible(hideUpper.state);
    expect(resolved.hiddenStaffIds.map(String)).toContain(String(STAFF_HP_UP));
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_HP_LO));
  });

  it("15. Divisi active staff remains visible", () => {
    const withPolicy = runCommand({
      state: makeState({
        scoreTopology: {
          instruments: instruments(),
          staves: staves(),
          groups: [],
          staffTrackMappings: [],
          divisiStructures: [
            {
              id: "div-1" as never,
              instrumentId: INST_FL,
              sourceStaffId: STAFF_FL,
              divisionStaffIds: [STAFF_DIV],
              labels: ["div."],
              mode: "divisi",
              start: {
                measureId: M0,
                position: { numerator: 0, denominator: 1 },
              },
            },
          ],
        },
      }),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "system",
          preserveFirstSystem: "namedStaves",
          showWhenContextEventPresent: false,
        },
      },
      adapter,
    });
    const emptiness = resolveStaffSemanticEmptiness({
      state: withPolicy.state,
      staffId: STAFF_DIV,
      instrumentId: INST_FL,
    });
    expect(emptiness.empty).toBe(false);
    expect(emptiness.reasons).toContain("divisi");
    const resolved = resolveVisible(withPolicy.state, { isFirstSystem: false });
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_DIV));
  });

  it("16. Current Part primary staff remains visible", () => {
    const hide = runCommand({
      state: makeState(),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        staffId: STAFF_PN_UP,
        instrumentId: INST_PN,
        range: { type: "entireScore" },
        visibility: "forceHide",
      },
      adapter,
    });
    expect(hide.status).toBe("rejected");
    expect(
      hide.transactionResult.diagnostics.some(
        (d) =>
          d.code ===
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PRIMARY_PART_STAFF_HIDE_REJECTED
      )
    ).toBe(true);

    // Lower staff may still be force-hidden on part profile.
    const hideLower = runCommand({
      state: makeState(),
      type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_PART,
        staffId: STAFF_PN_LO,
        instrumentId: INST_PN,
        range: { type: "entireScore" },
        visibility: "forceHide",
      },
      adapter,
    });
    expect(hideLower.status).toBe("applied");
    const resolved = resolveVisible(hideLower.state, {
      profileId: PROFILE_PART,
      surface: "currentPart",
      activeInstrumentId: INST_PN,
    });
    expect(resolved.visibleStaffIds.map(String)).toContain(String(STAFF_PN_UP));
  });

  it("17. Group connectors update", () => {
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "system",
          preserveFirstSystem: "namedStaves",
          showWhenContextEventPresent: false,
        },
      },
      adapter,
    });
    const populated = populateFlute(emptyTracks());
    const resolved = resolveVisible(
      {
        ...withPolicy.state,
        tracks: populated.tracks,
        noteRouting: populated.noteRouting,
      },
      { isFirstSystem: false }
    );
    const connectors = resolveConnectorMembership({
      groups: withPolicy.state.scoreTopology!.groups,
      visibleStaffIds: resolved.visibleStaffIds,
    });
    const ww = connectors.find((c) => c.groupId === "grp-ww")!;
    expect(ww.visibleStaffIds.map(String)).toEqual([String(STAFF_FL)]);
    expect(ww.connector).toBe("none");
    const pn = connectors.find((c) => c.groupId === "grp-pn")!;
    expect(pn.visibleStaffIds).toHaveLength(0);
    expect(pn.connector).toBe("none");
  });

  it("18. Staff label list updates", () => {
    const hide = runCommand({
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
    const resolved = resolveVisible(hide.state);
    const labels = resolveStaffLabelMembership({
      candidates: candidates(),
      visibleStaffIds: resolved.visibleStaffIds,
    });
    expect(labels.map((l) => String(l.staffId))).not.toContain(
      String(STAFF_HP_UP)
    );
    expect(labels.map((l) => String(l.staffId))).toContain(String(STAFF_FL));
  });

  it("19. One history/revision", () => {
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
    expect(Number(result.state.editRevision)).toBe(1);
    expect(result.transactionResult.changeSet).toBeDefined();
  });

  it("20. Undo/Redo exact directive IDs", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "system",
          preserveFirstSystem: "automatic",
          showWhenContextEventPresent: false,
        },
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

  it("21. No staff deletion", () => {
    const before = makeState();
    const staffCount = before.scoreTopology!.staves.length;
    const result = runCommand({
      state: before,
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
    expect(result.state.scoreTopology!.staves).toHaveLength(staffCount);
    expect(
      result.state.scoreTopology!.staves.map((s) => String(s.id))
    ).toEqual(before.scoreTopology!.staves.map((s) => String(s.id)));
  });

  it("22. No note/content mutation", () => {
    const populated = populateFlute(emptyTracks());
    const before = makeState({
      tracks: populated.tracks,
      noteRouting: populated.noteRouting,
    });
    const noteSnapshot = JSON.stringify(before.tracks);
    const routingSnapshot = JSON.stringify(before.noteRouting);
    const result = runCommand({
      state: before,
      type: SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        instrumentId: INST_HP,
        visibility: "forceHide",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(JSON.stringify(result.state.tracks)).toBe(noteSnapshot);
    expect(JSON.stringify(result.state.noteRouting)).toBe(routingSnapshot);
    const removed = runCommand({
      state: result.state,
      type: REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        directiveId: result.state.engravingDirectives![0]!.id,
      },
      adapter,
    });
    expect(removed.status).toBe("applied");
    expect(removed.state.engravingDirectives).toHaveLength(0);
  });

  it("23. Page/Continuous consistency", () => {
    expect(
      effectiveHideEmptyMode({
        policy: {
          mode: "page",
          preserveFirstSystem: "automatic",
          showWhenContextEventPresent: false,
        },
        scrollMode: "continuous",
      })
    ).toBe("system");
    const withPolicy = runCommand({
      state: makeState(),
      type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        policy: {
          mode: "page",
          preserveFirstSystem: "namedStaves",
          showWhenContextEventPresent: false,
        },
      },
      adapter,
    });
    const continuous = resolveVisible(withPolicy.state, {
      scrollMode: "continuous",
      isFirstSystem: false,
    });
    expect(continuous.effectiveMode).toBe("system");
  });

  it("24. No glyph-count-based emptiness", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bglyphCount\b/);
      expect(src).not.toMatch(/\bVexFlow\b/);
      expect(src).not.toMatch(/\bdocument\.(getElementById|querySelector)\b/);
      expect(src).not.toMatch(/from ["']react["']/);
      expect(src).not.toMatch(/\bSET_VERTICAL_SPACING_OVERRIDE_V1\b.*execute/);
    }
    // Empty staff with no semantic content is empty even if a renderer would draw staff lines.
    const emptiness = resolveStaffSemanticEmptiness({
      state: makeState(),
      staffId: STAFF_FL,
      instrumentId: INST_FL,
    });
    expect(emptiness.empty).toBe(true);
    expect(emptiness.reasons).toEqual([]);

    // Remove override path covered.
    const set = runCommand({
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
    const removed = runCommand({
      state: set.state,
      type: REMOVE_STAFF_VISIBILITY_OVERRIDE_V1,
      payload: {
        layoutProfileId: PROFILE_FS,
        directiveId: set.state.engravingDirectives![0]!.id,
      },
      adapter,
    });
    expect(removed.status).toBe("applied");
    expect(removed.state.engravingDirectives).toHaveLength(0);
  });
});
