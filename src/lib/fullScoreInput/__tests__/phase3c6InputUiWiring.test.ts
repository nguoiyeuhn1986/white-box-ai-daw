import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3C.6 — Full Score note/chord input UI wiring tests.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asSystemId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import {
  asEditCommandId,
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  dispatchEditCommand,
  FULL_SCORE_CHORD_COMMAND_VERSION,
  FULL_SCORE_INSERT_COMMAND_VERSION,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  INSERT_FULL_SCORE_CHORD_V1,
  INSERT_FULL_SCORE_NOTE_V1,
  isFullScoreSurfaceMutationAllowed,
  MOVE_NOTES_TO_STAFF_V1,
  registerFullScoreInsertHandlers,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { createVisibleFullScoreCaret } from "@/lib/fullScoreInteraction/caretNavigation";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";
import { buildSystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";
import {
  accumulateFullScoreChordPreviewPitch,
  buildFullScoreChordInputPlan,
  buildFullScoreNoteInputPlan,
  cancelFullScoreChordPreview,
  canActivateFullScoreInputMode,
  commitFullScoreNoteInput,
  createEmptyFullScoreChordPreview,
  createFullScoreEditSession,
  enterFullScoreInputMode,
  exitFullScoreInputMode,
  FULL_SCORE_LIMITED_INPUT_STATUS,
  getFullScoreInputUiSnapshot,
  resetFullScoreInputUiForTests,
  resolveFullScoreEscapeAction,
  shouldBlockFullScoreInputShortcut,
} from "@/lib/fullScoreInput";
import { evaluateFullScoreMutationAttempt } from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";

const projectId = asProjectId("phase3c6");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

const MEASURE_0 = asMeasureId("m-0");
const SYS = asSystemId("sys-a");

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function voiceCatalog() {
  return resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceForStaff(staffId: ReturnType<typeof pianoStaff>) {
  return voiceCatalog().voices.find(
    (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function snapshotFrom(): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
    },
    asEditRevision(0)
  );
}

function timeline44() {
  return {
    measures: [
      {
        id: MEASURE_0,
        order: 0,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: asMeasureId("m-1"),
        order: 1,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
    ],
  };
}

function meterMap(): EffectiveMeterMap {
  const map: EffectiveMeterMap = new Map();
  for (const m of timeline44().measures) {
    map.set(m.id, m.timeSignature!);
  }
  return map;
}

function caretOn(staffId: ReturnType<typeof pianoStaff>) {
  return createVisibleFullScoreCaret({
    instrumentId: asInstrumentId("piano"),
    staffId,
    measureId: MEASURE_0,
    systemId: SYS,
    position: { numerator: 0, denominator: 1 },
  });
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreInsertHandlers(registry);
  return registry;
}

describe("Phase 3C.6 Full Score note/chord input UI wiring", () => {
  beforeEach(() => {
    resetFullScoreInputUiForTests();
  });

  it("1. Exact allowlist permits insert note", () => {
    expect(isFullScoreSurfaceMutationAllowed(INSERT_FULL_SCORE_NOTE_V1)).toBe(
      true
    );
    const result = dispatchEditCommand({
      registry: makeRegistry(),
      state: snapshotFrom(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("n1"),
        type: INSERT_FULL_SCORE_NOTE_V1,
        version: FULL_SCORE_INSERT_COMMAND_VERSION,
        source: "fullScore",
        payload: {
          instrumentId: asInstrumentId("piano"),
          staffId: pianoStaff(0),
          measureId: MEASURE_0,
          position: { numerator: 0, denominator: 1 },
          voiceId: voiceForStaff(pianoStaff(0)),
          pitch: { step: "C", octave: 5 },
          duration: { base: "quarter", dots: 0 },
          noteId: asNoteId("n-allow"),
        },
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "3c6" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
        voiceDefinitions: voiceCatalog().voices,
        measures: [{ id: MEASURE_0, order: 0 }],
        measureBeats: 4,
      }),
    });
    expect(result.status).toBe("applied");
  });

  it("2. Exact allowlist permits insert chord", () => {
    expect(isFullScoreSurfaceMutationAllowed(INSERT_FULL_SCORE_CHORD_V1)).toBe(
      true
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toContain(
      INSERT_FULL_SCORE_NOTE_V1
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toContain(
      INSERT_FULL_SCORE_CHORD_V1
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
  });

  it("3. Non-allowlisted delete remains rejected", () => {
    expect(isFullScoreSurfaceMutationAllowed("DELETE_NOTES_V1")).toBe(false);
  });

  it("4. Repitch remains rejected", () => {
    expect(evaluateFullScoreMutationAttempt("pitchEdit").allowed).toBe(false);
  });

  it("5. Paste remains rejected", () => {
    expect(evaluateFullScoreMutationAttempt("paste").allowed).toBe(false);
  });

  it("6. Relation command remains rejected", () => {
    expect(evaluateFullScoreMutationAttempt("relation").allowed).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed(MOVE_NOTES_TO_STAFF_V1)).toBe(
      false
    );
    expect(isFullScoreSurfaceMutationAllowed("CREATE_SLUR_V1")).toBe(true);
  });

  it("7. Note input from valid caret", () => {
    const upper = pianoStaff(0);
    const caret = caretOn(upper);
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceForStaff(upper),
    });
    const plan = buildFullScoreNoteInputPlan({
      session,
      caret,
      pitch: { step: "E", octave: 5 },
      noteId: asNoteId("n-caret"),
      document: documentSlice,
      voiceDefinitions: voiceCatalog().voices,
      timeline: timeline44(),
      meterMap: meterMap(),
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.payload.staffId).toBe(upper);
  });

  it("8. Piano upper-staff input", () => {
    const upper = pianoStaff(0);
    const caret = caretOn(upper);
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceForStaff(upper),
    });
    const plan = buildFullScoreNoteInputPlan({
      session,
      caret,
      pitch: { step: "G", octave: 5 },
      noteId: asNoteId("n-up"),
      document: documentSlice,
      voiceDefinitions: voiceCatalog().voices,
      timeline: timeline44(),
      meterMap: meterMap(),
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.payload.staffId).toBe(upper);
  });

  it("9. Piano lower-staff input", () => {
    const lower = pianoStaff(1);
    const caret = caretOn(lower);
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceForStaff(lower),
    });
    const plan = buildFullScoreNoteInputPlan({
      session,
      caret,
      pitch: { step: "C", octave: 3 },
      noteId: asNoteId("n-lo"),
      document: documentSlice,
      voiceDefinitions: voiceCatalog().voices,
      timeline: timeline44(),
      meterMap: meterMap(),
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.payload.staffId).toBe(lower);
  });

  it("10. Chord command construction", () => {
    const upper = pianoStaff(0);
    const caret = caretOn(upper);
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceForStaff(upper),
      mode: "chord",
    });
    const plan = buildFullScoreChordInputPlan({
      session,
      caret,
      pitches: [
        { step: "C", octave: 5 },
        { step: "E", octave: 5 },
      ],
      noteIds: [asNoteId("c1"), asNoteId("c2")],
      document: documentSlice,
      voiceDefinitions: voiceCatalog().voices,
      timeline: timeline44(),
      meterMap: meterMap(),
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.payload.notes).toHaveLength(2);
  });

  it("11. Chord cancellation leaves state unchanged", () => {
    let preview = createEmptyFullScoreChordPreview();
    preview = accumulateFullScoreChordPreviewPitch(preview, {
      step: "C",
      octave: 5,
    });
    preview = accumulateFullScoreChordPreviewPitch(preview, {
      step: "E",
      octave: 5,
    });
    expect(preview.pitches).toHaveLength(2);
    const cancelled = cancelFullScoreChordPreview(preview);
    expect(cancelled.pitches).toHaveLength(0);
    expect(snapshotFrom().tracks.strings).toHaveLength(0);
  });

  it("12. Applied note advances caret", () => {
    const upper = pianoStaff(0);
    const caret = caretOn(upper);
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceForStaff(upper),
    });
    const history = createInMemoryEditHistoryAdapter();
    const result = commitFullScoreNoteInput({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      document: documentSlice,
      voiceDefinitions: voiceCatalog().voices,
      measures: timeline44().measures.map((m) => ({ id: m.id, order: m.order })),
      measureCatalog: timeline44().measures.map((m) => ({
        id: m.id,
        order: m.order,
        systemId: SYS,
      })),
      timeline: timeline44(),
      meterMap: meterMap(),
      session,
      caret,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 5 },
      noteId: asNoteId("adv-1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
    });
    expect(result.status).toBe("applied");
    expect(result.post.advance.status).toBe("advanced");
    expect(result.post.caret.position).toEqual({
      numerator: 1,
      denominator: 4,
    });
  });

  it("13. Rejected note preserves caret", () => {
    const upper = pianoStaff(0);
    const caret = caretOn(upper);
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceForStaff(upper),
    });
    const history = createInMemoryEditHistoryAdapter();
    const preserved = commitFullScoreNoteInput({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      document: documentSlice,
      voiceDefinitions: voiceCatalog().voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: [{ id: MEASURE_0, order: 0, systemId: SYS }],
      timeline: timeline44(),
      meterMap: meterMap(),
      session,
      caret,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 5 },
      noteId: asNoteId("dup-id"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
    });
    expect(preserved.status).toBe("applied");
    const second = commitFullScoreNoteInput({
      snapshot: {
        tracks: preserved.execution!.state.tracks,
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: preserved.execution!.state.noteRouting,
        voiceRouting: preserved.execution!.state.voiceRouting,
      },
      document: documentSlice,
      voiceDefinitions: voiceCatalog().voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: [{ id: MEASURE_0, order: 0, systemId: SYS }],
      timeline: timeline44(),
      meterMap: meterMap(),
      session: preserved.post.session,
      caret: preserved.post.caret,
      selection: preserved.post.selection,
      pitch: { step: "D", octave: 5 },
      noteId: asNoteId("dup-id"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(second.status).toBe("rejected");
    expect(second.post.caret.position).toEqual(preserved.post.caret.position);
  });

  it("14. Inserted note becomes selected", () => {
    const upper = pianoStaff(0);
    const caret = caretOn(upper);
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceForStaff(upper),
    });
    const result = commitFullScoreNoteInput({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      document: documentSlice,
      voiceDefinitions: voiceCatalog().voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: [{ id: MEASURE_0, order: 0, systemId: SYS }],
      timeline: timeline44(),
      meterMap: meterMap(),
      session,
      caret,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "A", octave: 4 },
      noteId: asNoteId("sel-1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.post.selection.mode).toBe("note");
    expect(result.post.selection.selectedEntities[0]).toMatchObject({
      type: "note",
      noteId: asNoteId("sel-1"),
    });
  });

  it("15. One command transaction", () => {
    const upper = pianoStaff(0);
    const caret = caretOn(upper);
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceForStaff(upper),
    });
    const result = commitFullScoreNoteInput({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      document: documentSlice,
      voiceDefinitions: voiceCatalog().voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: [{ id: MEASURE_0, order: 0, systemId: SYS }],
      timeline: timeline44(),
      meterMap: meterMap(),
      session,
      caret,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "B", octave: 4 },
      noteId: asNoteId("one-tx"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.commandCount).toBe(1);
  });

  it("16. Text-field focus blocks note shortcuts", () => {
    expect(
      shouldBlockFullScoreInputShortcut({
        fullScoreActive: true,
        interactionMode: "input",
        scoreEditorFocused: true,
        sessionValid: true,
        textOrInspectorFocused: true,
      })
    ).toBe(true);
    expect(
      shouldBlockFullScoreInputShortcut({
        fullScoreActive: true,
        interactionMode: "input",
        scoreEditorFocused: true,
        sessionValid: true,
        textOrInspectorFocused: false,
      })
    ).toBe(false);
  });

  it("17. Escape exits input mode", () => {
    const caret = caretOn(pianoStaff(0));
    enterFullScoreInputMode({
      caret,
      voiceId: voiceForStaff(pianoStaff(0)),
    });
    expect(getFullScoreInputUiSnapshot().interactionMode).toBe("input");
    expect(
      resolveFullScoreEscapeAction({
        interactionMode: "input",
        chordPreviewCount: 0,
      })
    ).toBe("exitInputMode");
    exitFullScoreInputMode();
    expect(getFullScoreInputUiSnapshot().interactionMode).toBe("navigate");
  });

  it("18. Overlay cache remains stable", () => {
    const key = buildSystemRenderCacheKey({
      systemId: SYS,
      contentHash: "c1",
      layoutHash: "l1",
      scoreEventState: "e1",
      width: 1100,
      pitchMode: "concert",
    });
    enterFullScoreInputMode({
      caret: caretOn(pianoStaff(0)),
      voiceId: voiceForStaff(pianoStaff(0)),
    });
    exitFullScoreInputMode();
    expect(
      buildSystemRenderCacheKey({
        systemId: SYS,
        contentHash: "c1",
        layoutHash: "l1",
        scoreEventState: "e1",
        width: 1100,
        pitchMode: "concert",
      })
    ).toBe(key);
  });

  it("19. Current Part input remains unchanged", () => {
    const keyboard = readFileSync(
      join(process.cwd(), "src/hooks/useScoreEditorKeyboard.ts"),
      "utf8"
    );
    expect(keyboard).toMatch(/layoutMode !== "part"/);
    expect(keyboard).toMatch(/setScoreEditMode\("noteInput"\)/);
    const attempt = evaluateFullScoreMutationAttempt("noteInput");
    expect(attempt.allowed).toBe(false);
  });

  it("20. Full Score status accurately describes limited input capability", () => {
    expect(FULL_SCORE_LIMITED_INPUT_STATUS).toBe(
      "Full Score input mode — note/chord insertion only"
    );
    expect(FULL_SCORE_LIMITED_INPUT_STATUS).not.toMatch(/fully editable/i);
    const caret = caretOn(pianoStaff(0));
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceForStaff(pianoStaff(0)),
    });
    expect(canActivateFullScoreInputMode({ caret, session })).toBe(true);
    void FULL_SCORE_CHORD_COMMAND_VERSION;
    void asStaffId;
  });
});
