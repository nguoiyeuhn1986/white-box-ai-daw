/**
 * Phase 3D.7 — Full Score note editing UI wiring + Inspector allowlist tests.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { emptyTracks, createNote, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import {
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  DELETE_FULL_SCORE_NOTES_V1,
  REPITCH_FULL_SCORE_NOTES_V1,
  SET_FULL_SCORE_NOTE_DURATION_V1,
  MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
  REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
  REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
  INSERT_FULL_SCORE_NOTE_V1,
  INSERT_FULL_SCORE_CHORD_V1,
} from "@/lib/editing/commandBus";
import {
  canCommitFullScoreInspectorNoteEdit,
  canCommitFullScoreInspectorRelationEdit,
  canCommitCompositionInspectorEdit,
  createEmptyFullScoreSelection,
  evaluateFullScoreMutationAttempt,
  getFullScoreInteractionSnapshot,
  isFullScoreBlockedMutationKey,
  isFullScoreBlockedScoreShortcutAction,
  resetFullScoreInteractionForTests,
  selectFullScoreEntityAction,
  toggleFullScoreEntityAction,
} from "@/lib/fullScoreInteraction";
import {
  buildRepitchChangesFromAbsolutePitch,
  buildRepitchChangesFromSemitoneDelta,
  deleteFullScoreSelectionViaStore,
  moveFullScoreSelectionInTimeViaStore,
  parsePitchStringToFullScoreInput,
  reassignFullScoreSelectionStaffViaStore,
  reassignFullScoreSelectionVoiceViaStore,
  repitchFullScoreSelectionViaStore,
  resolveFullScoreStaffMoveCommands,
  resolveFullScoreStaffTargetsByDirection,
  resolveFullScoreVoiceAssignCommands,
  resolveFullScoreVoiceTargetsByOrdinal,
  selectionIsNoteOrChordEdit,
  setFullScoreSelectionDurationViaStore,
  shouldHandleFullScoreEditShortcut,
  shouldRouteFullScoreEditShortcut,
  type FullScoreEditStoreHooks,
} from "@/lib/fullScoreEdit";
import { coordinateFullScorePostEdit } from "@/lib/fullScoreEditing/postEditCoordination";
import { buildCompositionInspector } from "@/lib/compositionInspector";
import { buildSystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";
import type { FullScoreEntityRef } from "@/lib/fullScoreInteraction/types";

const projectId = asProjectId("phase3d7");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function voiceCatalog(instrumentId = "piano") {
  return resolvePartVoiceCatalog({
    instrumentId,
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceForStaff(
  staffId: ReturnType<typeof pianoStaff>,
  ordinal = 1,
  instrumentId = "piano"
) {
  return voiceCatalog(instrumentId).voices.find(
    (v) =>
      v.ordinal === ordinal && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function noteEntity(
  noteId: string,
  opts?: { instrumentId?: string; staffIndex?: 0 | 1; voiceOrdinal?: number }
): FullScoreEntityRef {
  const instrumentId = opts?.instrumentId ?? "piano";
  const staff = findStaffForLegacyInstrument(
    documentSlice,
    instrumentId,
    opts?.staffIndex ?? 0
  )!;
  return {
    type: "note",
    noteId: asNoteId(noteId),
    instrumentId: asInstrumentId(instrumentId),
    staffId: staff,
    voiceId: voiceForStaff(staff, opts?.voiceOrdinal ?? 1, instrumentId),
    measureId: asMeasureId("m-0"),
    systemId: asSystemId("sys-a"),
  };
}

function makeDocument(routing: Array<{
  noteId: string;
  staffId: ReturnType<typeof pianoStaff>;
  voiceId: ReturnType<typeof voiceForStaff>;
}>) {
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const entry of routing) {
    noteRouting.assignments[entry.noteId] = {
      noteId: asNoteId(entry.noteId),
      staffId: entry.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[entry.noteId] = {
      noteId: asNoteId(entry.noteId),
      voiceId: entry.voiceId,
      origin: "explicit",
    };
  }
  return {
    ...documentSlice,
    timeline: {
      measures: [{ id: asMeasureId("m-0"), order: 0 }],
    },
    noteRouting,
    voiceRouting,
  } as never;
}

function makeHooks(initial: {
  tracks: Tracks;
  document: ReturnType<typeof makeDocument>;
}): FullScoreEditStoreHooks & {
  getState: () => { tracks: Tracks; document: ReturnType<typeof makeDocument> };
} {
  let tracks = initial.tracks;
  let document = initial.document;
  return {
    getTracks: () => tracks,
    getScoreEvents: () => ({}) as never,
    getDocument: () => document as never,
    pushHistory: () => undefined,
    setScoreState: (patch) => {
      tracks = patch.tracks;
      document = patch.orchestralDocument as never;
    },
    runValidation: () => undefined,
    getState: () => ({ tracks, document }),
  };
}

describe("Phase 3D.7 — Full Score note editing UI wiring", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
  });

  it("1. Delete shortcut routes when Full Score has note selection", () => {
    selectFullScoreEntityAction(noteEntity("del-1"));
    expect(
      shouldRouteFullScoreEditShortcut({
        action: "delete",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasNoteSelection: true,
        inputMode: "navigate",
      })
    ).toBe(true);
    expect(isFullScoreBlockedScoreShortcutAction("delete")).toBe(false);
  });

  it("2. Delete blocked in text field", () => {
    expect(
      shouldRouteFullScoreEditShortcut({
        action: "delete",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasNoteSelection: true,
        inputMode: "navigate",
      })
    ).toBe(false);
  });

  it("3. Delete multi-instrument selection", () => {
    const upper = pianoStaff(0);
    const violinStaff = findStaffForLegacyInstrument(
      documentSlice,
      "violin1",
      0
    )!;
    const tracks: Tracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "p1",
          pitch: "C5",
          duration: 1,
          time: 0,
          instrument: "piano",
          velocity: 80,
        }),
        createNote({
          id: "v1",
          pitch: "G4",
          duration: 1,
          time: 0,
          instrument: "violin1",
          velocity: 80,
        }),
      ],
    };
    selectFullScoreEntityAction(noteEntity("p1"));
    toggleFullScoreEntityAction(noteEntity("v1", { instrumentId: "violin1" }));
    const hooks = makeHooks({
      tracks,
      document: makeDocument([
        { noteId: "p1", staffId: upper, voiceId: voiceForStaff(upper) },
        {
          noteId: "v1",
          staffId: violinStaff,
          voiceId: voiceForStaff(violinStaff, 1, "violin1"),
        },
      ]),
    });
    const result = deleteFullScoreSelectionViaStore(hooks);
    expect(result?.status).toBe("applied");
    expect(hooks.getState().tracks.strings).toHaveLength(0);
  });

  it("4. Repitch keyboard builds explicit target pitches", () => {
    const changes = buildRepitchChangesFromSemitoneDelta({
      noteIds: ["n1"],
      pitchesByNoteId: { n1: "C4" },
      semitones: 1,
    });
    expect(changes?.[0]?.pitch).toEqual(
      parsePitchStringToFullScoreInput("C#4")
    );
  });

  it("5. Repitch Inspector builds absolute pitch command payload", () => {
    const changes = buildRepitchChangesFromAbsolutePitch({
      noteIds: ["n1", "n2"],
      pitchesByNoteId: { n1: "C4", n2: "E4" },
      targetPitch: "G4",
    });
    expect(changes).toHaveLength(2);
    expect(changes?.[0]?.pitch).toEqual(parsePitchStringToFullScoreInput("G4"));
  });

  it("6. Duration toolbar command", () => {
    const upper = pianoStaff(0);
    const tracks: Tracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "d1",
          pitch: "C5",
          duration: 1,
          time: 0,
          instrument: "piano",
          velocity: 80,
          writtenDuration: "q",
        }),
      ],
    };
    selectFullScoreEntityAction(noteEntity("d1"));
    const hooks = makeHooks({
      tracks,
      document: makeDocument([
        { noteId: "d1", staffId: upper, voiceId: voiceForStaff(upper) },
      ]),
    });
    const result = setFullScoreSelectionDurationViaStore(
      hooks,
      { base: "half", dots: 0 },
      "selectedNotes"
    );
    expect(result?.status).toBe("applied");
    expect(hooks.getState().tracks.strings[0]?.writtenDuration).toBe("h");
  });

  it("7. Duration mixed-selection state", () => {
    const snap = buildCompositionInspector({
      layoutMode: "full",
      selectedNoteIds: ["m1", "m2"],
      tracks: {
        ...emptyTracks(),
        strings: [
          createNote({
            id: "m1",
            pitch: "C5",
            duration: 1,
            time: 0,
            instrument: "piano",
            velocity: 80,
            writtenDuration: "q",
          }),
          createNote({
            id: "m2",
            pitch: "E5",
            duration: 2,
            time: 0,
            instrument: "piano",
            velocity: 80,
            writtenDuration: "h",
          }),
        ],
      },
      activeTrack: "strings",
      projectTree: {
        id: "root",
        name: "Root",
        type: "symphony",
        measureStart: 0,
        children: [],
      },
      selectedProjectNodeId: null,
      activeMeasure: 0,
      globalSettings: {
        tempo: 120,
        key: "C",
        density: 0.5,
        year: 2020,
        style: "classical",
      },
      measureChords: {},
      timeSignature: "4/4",
      aiPrompt: "",
      leitmotif: null,
      step: "ORCHESTRATION",
      themeLibrary: [],
      tempoWord: "Allegro",
      validationIssues: [],
      selectedNotationRelation: null,
      selectedExpressiveMark: null,
      selectedPerformanceMark: null,
    } as never);
    const duration = snap.fields.find((f) => f.id === "duration");
    expect(duration?.value).toBe("Mixed");
    expect(duration?.editable).toBe(false);
  });

  it("8. Time move by grid", () => {
    const upper = pianoStaff(0);
    const tracks: Tracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "t1",
          pitch: "C5",
          duration: 1,
          time: 1,
          instrument: "piano",
          velocity: 80,
          writtenDuration: "q",
        }),
      ],
    };
    selectFullScoreEntityAction(noteEntity("t1"));
    const hooks = makeHooks({
      tracks,
      document: makeDocument([
        { noteId: "t1", staffId: upper, voiceId: voiceForStaff(upper) },
      ]),
    });
    const before = hooks.getState().tracks.strings[0]!.time;
    const result = moveFullScoreSelectionInTimeViaStore(hooks, {
      deltaSubdivisions: -1,
      subdivision: { numerator: 1, denominator: 4 },
    });
    expect(result?.status).toBe("applied");
    expect(hooks.getState().tracks.strings[0]!.time).toBeLessThan(before);
  });

  it("9. Staff reassignment control", () => {
    selectFullScoreEntityAction(noteEntity("s1", { staffIndex: 0 }));
    const resolved = resolveFullScoreStaffTargetsByDirection({
      selection: getFullScoreInteractionSnapshot().selection,
      document: makeDocument([]) as never,
      direction: "lower",
    });
    expect(resolved.ok).toBe(true);
    const availability = resolveFullScoreStaffMoveCommands({
      layoutMode: "full",
      selection: getFullScoreInteractionSnapshot().selection,
      document: makeDocument([]) as never,
      scoreEditorFocused: true,
    });
    expect(availability.lower.enabled).toBe(true);
  });

  it("10. Voice reassignment control", () => {
    selectFullScoreEntityAction(noteEntity("v1", { staffIndex: 0 }));
    const resolved = resolveFullScoreVoiceTargetsByOrdinal({
      selection: getFullScoreInteractionSnapshot().selection,
      document: makeDocument([]) as never,
      ordinal: 2,
    });
    expect(resolved.ok).toBe(true);
    const availability = resolveFullScoreVoiceAssignCommands({
      layoutMode: "full",
      selection: getFullScoreInteractionSnapshot().selection,
      document: makeDocument([]) as never,
      scoreEditorFocused: true,
    });
    expect(availability.byOrdinal[2].enabled).toBe(true);
  });

  it("11. Unsupported mixed target disabled", () => {
    selectFullScoreEntityAction(noteEntity("p1"));
    toggleFullScoreEntityAction(noteEntity("v1", { instrumentId: "violin1" }));
    const availability = resolveFullScoreStaffMoveCommands({
      layoutMode: "full",
      selection: getFullScoreInteractionSnapshot().selection,
      document: makeDocument([]) as never,
      scoreEditorFocused: true,
    });
    expect(availability.anyEnabled).toBe(false);
  });

  it("12. Relation selection does not delete notes", () => {
    expect(selectionIsNoteOrChordEdit(createEmptyFullScoreSelection())).toBe(
      false
    );
    expect(
      shouldRouteFullScoreEditShortcut({
        action: "delete",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasNoteSelection: false,
        inputMode: "navigate",
      })
    ).toBe(false);
  });

  it("13. Inspector Cancel creates no command", () => {
    expect(canCommitFullScoreInspectorNoteEdit("full", "pitch")).toBe(true);
    expect(canCommitFullScoreInspectorRelationEdit("full", "tie-placement")).toBe(
      true
    );
    expect(canCommitFullScoreInspectorNoteEdit("full", "tie-placement")).toBe(
      false
    );
  });

  it("14. Inspector commit creates one transaction", () => {
    const upper = pianoStaff(0);
    const tracks: Tracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "rp1",
          pitch: "C5",
          duration: 1,
          time: 0,
          instrument: "piano",
          velocity: 80,
        }),
      ],
    };
    selectFullScoreEntityAction(noteEntity("rp1"));
    const hooks = makeHooks({
      tracks,
      document: makeDocument([
        { noteId: "rp1", staffId: upper, voiceId: voiceForStaff(upper) },
      ]),
    });
    const changes = buildRepitchChangesFromAbsolutePitch({
      noteIds: ["rp1"],
      pitchesByNoteId: { rp1: "C5" },
      targetPitch: "D5",
    })!;
    const result = repitchFullScoreSelectionViaStore(hooks, changes);
    expect(result?.status).toBe("applied");
    expect(hooks.getState().tracks.strings[0]?.pitch).toBe("D5");
  });

  it("15. Selection reconciliation after delete", () => {
    selectFullScoreEntityAction(noteEntity("gone"));
    const post = coordinateFullScorePostEdit({
      editApplied: true,
      operationType: "delete",
      selection: getFullScoreInteractionSnapshot().selection,
      caret: null,
      survivingNoteIds: [],
      deletedNoteIds: ["gone"],
    });
    expect(post.selection.selectedEntities).toHaveLength(0);
  });

  it("16. Selection retained after repitch", () => {
    selectFullScoreEntityAction(noteEntity("keep"));
    const post = coordinateFullScorePostEdit({
      editApplied: true,
      operationType: "repitch",
      selection: getFullScoreInteractionSnapshot().selection,
      caret: null,
      survivingNoteIds: ["keep"],
      deletedNoteIds: [],
    });
    expect(post.selection.selectedEntities).toHaveLength(1);
  });

  it("17. Caret reconciliation", () => {
    selectFullScoreEntityAction(noteEntity("c1"));
    const post = coordinateFullScorePostEdit({
      editApplied: true,
      operationType: "timeMove",
      selection: getFullScoreInteractionSnapshot().selection,
      caret: {
        instrumentId: asInstrumentId("piano"),
        staffId: pianoStaff(0),
        measureId: asMeasureId("m-0"),
        position: { numerator: 0, denominator: 1 },
        systemId: asSystemId("sys-a"),
        visible: true,
        affinity: "nearest",
      },
      survivingNoteIds: ["c1"],
      deletedNoteIds: [],
    });
    expect(post.caret).not.toBeNull();
  });

  it("18. Exact allowlist permits Phase 3D + 3E.9 + 3F.9 + 3G.2 commands", () => {
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toEqual([
      INSERT_FULL_SCORE_NOTE_V1,
      INSERT_FULL_SCORE_CHORD_V1,
      DELETE_FULL_SCORE_NOTES_V1,
      REPITCH_FULL_SCORE_NOTES_V1,
      SET_FULL_SCORE_NOTE_DURATION_V1,
      MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
      REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
      REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
      "COPY_SELECTION_V1",
      "CUT_SELECTION_V1",
      "PASTE_CLIPBOARD_V1",
      "DELETE_RANGE_V1",
      "DUPLICATE_RANGE_V1",
      "TRANSPOSE_RANGE_V1",
      "INSERT_MEASURE_V1",
      "DELETE_MEASURE_V1",
      "SPLIT_MEASURE_V1",
      "JOIN_MEASURES_V1",
      "INSERT_MEASURE_RANGE_V1",
      "DELETE_MEASURE_RANGE_V1",
      "CREATE_TIE_V1",
      "REMOVE_TIE_V1",
      "SET_TIE_PLACEMENT_V1",
      "CREATE_SLUR_V1",
      "REMOVE_SLUR_V1",
      "SET_SLUR_PLACEMENT_V1",
      "CREATE_TUPLET_V1",
      "UPDATE_TUPLET_V1",
      "REMOVE_TUPLET_V1",
      "CREATE_BEAM_GROUP_V1",
      "BREAK_BEAM_V1",
      "REMOVE_BEAM_OVERRIDE_V1",
      "RESTORE_AUTOMATIC_BEAMING_V1",
      "CREATE_CROSS_STAFF_BEAM_V1",
      "REMOVE_CROSS_STAFF_BEAM_V1",
      "ADD_ARTICULATION_V1",
      "REMOVE_ARTICULATION_V1",
      "SET_ARTICULATION_KIND_V1",
      "SET_ARTICULATION_PLACEMENT_V1",
      "ADD_DYNAMIC_V1",
      "REPLACE_DYNAMIC_V1",
      "REMOVE_DYNAMIC_V1",
      "SET_DYNAMIC_KIND_V1",
      "SET_DYNAMIC_PLACEMENT_V1",
      "CREATE_HAIRPIN_V1",
      "REMOVE_HAIRPIN_V1",
      "SET_HAIRPIN_KIND_V1",
      "SET_HAIRPIN_PLACEMENT_V1",
      "UPDATE_HAIRPIN_RANGE_V1",
      "ADD_EXPRESSION_TEXT_V1",
      "UPDATE_EXPRESSION_TEXT_V1",
      "REMOVE_EXPRESSION_TEXT_V1",
      "SET_EXPRESSION_CATEGORY_V1",
      "SET_EXPRESSION_PLACEMENT_V1",
      "SET_EXPRESSION_STYLE_V1",
      "CREATE_PEDAL_SPAN_V1",
      "REMOVE_PEDAL_SPAN_V1",
      "UPDATE_PEDAL_RANGE_V1",
      "SET_PEDAL_KIND_V1",
      "SET_PEDAL_STYLE_V1",
      "ADD_PEDAL_CHANGE_V1",
      "REMOVE_PEDAL_CHANGE_V1",
      "CREATE_OTTAVA_SPAN_V1",
      "REMOVE_OTTAVA_SPAN_V1",
      "UPDATE_OTTAVA_RANGE_V1",
      "SET_OTTAVA_KIND_V1",
      "SET_OTTAVA_PLACEMENT_V1",
      "SET_OTTAVA_TEXT_V1",
      "ADD_SINGLE_EVENT_TREMOLO_V1",
      "REMOVE_SINGLE_EVENT_TREMOLO_V1",
      "SET_TREMOLO_STROKES_V1",
      "CREATE_BETWEEN_EVENT_TREMOLO_V1",
      "REMOVE_BETWEEN_EVENT_TREMOLO_V1",
      "ADD_ARPEGGIO_V1",
      "REMOVE_ARPEGGIO_V1",
      "SET_ARPEGGIO_DIRECTION_V1",
      "SET_ARPEGGIO_STYLE_V1",
      "SET_ARPEGGIO_SPANS_STAVES_V1",
      "CREATE_GLISSANDO_V1",
      "REMOVE_GLISSANDO_V1",
      "SET_GLISSANDO_KIND_V1",
      "SET_GLISSANDO_LINE_STYLE_V1",
      "SET_GLISSANDO_TEXT_V1",
      "ADD_INSTRUMENT_V1",
      "REMOVE_INSTRUMENT_V1",
      "REORDER_INSTRUMENT_V1",
      "REORDER_FAMILY_V1",
      "ADD_AUXILIARY_STAFF_V1",
      "REMOVE_AUXILIARY_STAFF_V1",
      "CREATE_DIVISI_STRUCTURE_V1",
      "UPDATE_DIVISI_STRUCTURE_V1",
      "RETURN_TO_UNISON_V1",
      "REMOVE_DIVISI_STRUCTURE_V1",
      "SET_INSTRUMENT_DOUBLING_V1",
      "ADD_INSTRUMENT_CHANGE_V1",
      "UPDATE_INSTRUMENT_CHANGE_V1",
      "REMOVE_INSTRUMENT_CHANGE_V1",
      "SET_STAFF_CLEF_POLICY_V1",
      "SET_STAFF_TYPE_V1",
      "SET_INSTRUMENT_TRANSPOSITION_POLICY_V1",
    "SET_INSTRUMENT_VISIBILITY_V1",
    ]);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toHaveLength(101);
    for (const cmd of FULL_SCORE_SURFACE_MUTATION_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("19. Cut/paste keyboard path is surface-activated (3E.9)", () => {
    expect(isFullScoreBlockedMutationKey({ key: "x", ctrlKey: true })).toBe(
      false
    );
    expect(isFullScoreBlockedMutationKey({ key: "v", ctrlKey: true })).toBe(
      false
    );
    expect(isFullScoreBlockedScoreShortcutAction("paste")).toBe(false);
    expect(evaluateFullScoreMutationAttempt("cut").allowed).toBe(false);
  });

  it("20. Tie/slur/tuplet/beam editing enabled", () => {
    expect(isFullScoreBlockedScoreShortcutAction("createTie")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createSlur")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createTriplet")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("beamJoin")).toBe(false);
    expect(evaluateFullScoreMutationAttempt("relation").allowed).toBe(false);
  });

  it("21. Expressive/performance editing remains blocked", () => {
    expect(evaluateFullScoreMutationAttempt("expressiveMark").allowed).toBe(
      false
    );
    expect(evaluateFullScoreMutationAttempt("performanceMark").allowed).toBe(
      false
    );
  });

  it("22. Current Part editing remains unchanged", () => {
    expect(canCommitCompositionInspectorEdit("part")).toBe(true);
    const partKeyboard = readFileSync(
      join(process.cwd(), "src/hooks/useScoreEditorKeyboard.ts"),
      "utf8"
    );
    expect(partKeyboard).toMatch(/store\.deleteSelectedMaterial/);
    expect(partKeyboard).toMatch(/moveSelectedNotesToPartStaff/);
  });

  it("23. No global shortcut interception", () => {
    expect(
      shouldHandleFullScoreEditShortcut({
        layoutMode: "full",
        scoreEditorFocused: false,
        textOrInspectorFocused: false,
        hasNoteSelection: true,
        inputMode: "navigate",
      })
    ).toBe(false);
    expect(
      shouldHandleFullScoreEditShortcut({
        layoutMode: "part",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasNoteSelection: true,
        inputMode: "navigate",
      })
    ).toBe(false);
  });

  it("24. Overlay/cache separation remains intact", () => {
    const key = buildSystemRenderCacheKey({
      systemId: "sys-a",
      contentHash: "c1",
      layoutHash: "l1",
      scoreEventState: "s1",
      width: 800,
      pitchMode: "concert",
    });
    selectFullScoreEntityAction(noteEntity("overlay"));
    expect(getFullScoreInteractionSnapshot().selection.selectedEntities).toHaveLength(
      1
    );
    expect(key).not.toMatch(/overlay|selectedEntities/);
  });

  it("staff + voice reassignment via store", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const tracks: Tracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "sv1",
          pitch: "C5",
          duration: 1,
          time: 0,
          instrument: "piano",
          velocity: 80,
        }),
      ],
    };
    selectFullScoreEntityAction(noteEntity("sv1", { staffIndex: 0 }));
    const hooks = makeHooks({
      tracks,
      document: makeDocument([
        {
          noteId: "sv1",
          staffId: upper,
          voiceId: voiceForStaff(upper, 1),
        },
      ]),
    });
    expect(
      reassignFullScoreSelectionStaffViaStore(hooks, { piano: lower })?.status
    ).toBe("applied");
    expect(
      reassignFullScoreSelectionVoiceViaStore(hooks, {
        piano: voiceForStaff(lower, 2),
      })?.status
    ).toBe("applied");
  });
});
