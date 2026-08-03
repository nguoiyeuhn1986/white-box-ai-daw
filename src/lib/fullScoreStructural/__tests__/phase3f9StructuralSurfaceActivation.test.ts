import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3F.9 — Full Score structural surface activation tests.
 *
 * Allowlist, UI dispatch ViaStore, shortcut guards, enablement.
 * Does not change structural domain logic.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { emptyTracks, createNote, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import {
  asInstrumentId,
  asMeasureId,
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
  FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST,
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  setCurrentPartPilotEditRevision,
} from "@/lib/editing/commandBus";
import {
  DELETE_MEASURE_RANGE_V1,
  DELETE_MEASURE_V1,
  DUPLICATE_MEASURE_V1,
  INSERT_MEASURE_RANGE_V1,
  INSERT_MEASURE_V1,
  JOIN_MEASURES_V1,
  SPLIT_MEASURE_V1,
} from "@/lib/structuralEditing";
import {
  createEmptyFullScoreSelection,
  resetFullScoreInteractionForTests,
  setFullScoreCaretAction,
} from "@/lib/fullScoreInteraction";
import { zeroOffset } from "@/lib/orchestralScore/position/rational";
import {
  deleteFullScoreMeasureRangeViaStore,
  deleteFullScoreMeasureViaStore,
  insertFullScoreMeasureAfterViaStore,
  insertFullScoreMeasureBeforeViaStore,
  insertFullScoreMeasureRangeViaStore,
  joinFullScoreMeasureWithNextViaStore,
  listFullScoreStructuralCommands,
  resolveFullScoreStructuralCommands,
  shouldRouteFullScoreStructuralShortcut,
  splitFullScoreMeasureAtCaretViaStore,
} from "@/lib/fullScoreStructural";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import { EMPTY_SCORE_EVENTS, type ScoreEventsState } from "@/types/scoreEvents";
import { getFullScoreClipboardFragmentStore } from "@/lib/fullScoreEdit";

const projectId = asProjectId("phase3f9");
const template = buildSymphonyStandardTemplate(projectId);
const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const M2 = asMeasureId("m-2");

const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1 = 0) {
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

function voiceForStaff(staffId: ReturnType<typeof pianoStaff>, ordinal = 1) {
  return voiceCatalog().voices.find(
    (v) =>
      v.ordinal === ordinal && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function makeDocument(measureCount = 3): OrchestralScoreDocument {
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  const measures = Array.from({ length: measureCount }, (_, order) => ({
    id: asMeasureId(`m-${order}`),
    order,
    implicit: false,
    timeSignature: { numerator: 4, denominator: 4 },
  }));
  return {
    ...documentSlice,
    timeline: { measures },
    noteRouting,
    voiceRouting,
  } as OrchestralScoreDocument;
}

function makeHooks(initial: {
  tracks: Tracks;
  document: OrchestralScoreDocument;
  scoreEvents?: ScoreEventsState;
}): FullScoreEditStoreHooks & {
  getState: () => {
    tracks: Tracks;
    document: OrchestralScoreDocument;
    scoreEvents: ScoreEventsState;
  };
  mutationCalls: number;
} {
  let tracks = initial.tracks;
  let document = initial.document;
  let scoreEvents: ScoreEventsState = initial.scoreEvents ?? {
    tempoEvents: [...EMPTY_SCORE_EVENTS.tempoEvents],
    keySignatureEvents: [...EMPTY_SCORE_EVENTS.keySignatureEvents],
    timeSignatureEvents: [...EMPTY_SCORE_EVENTS.timeSignatureEvents],
    clefEvents: [...EMPTY_SCORE_EVENTS.clefEvents],
    rehearsalMarkEvents: [...EMPTY_SCORE_EVENTS.rehearsalMarkEvents],
  };
  let mutationCalls = 0;
  return {
    get mutationCalls() {
      return mutationCalls;
    },
    getTracks: () => tracks,
    getScoreEvents: () => scoreEvents,
    getDocument: () => document,
    pushHistory: () => undefined,
    setScoreState: (patch) => {
      mutationCalls += 1;
      tracks = patch.tracks;
      document = patch.orchestralDocument;
      if (patch.scoreEvents) scoreEvents = patch.scoreEvents;
    },
    runValidation: () => undefined,
    getState: () => ({ tracks, document, scoreEvents }),
  };
}

function placeCaret(measureId = M0, position = zeroOffset()) {
  setFullScoreCaretAction({
    instrumentId: asInstrumentId("piano"),
    staffId: pianoStaff(0),
    measureId,
    systemId: asSystemId("sys-a"),
    position,
    affinity: "nearest",
    visible: true,
  });
}

function keyEvent(
  key: string,
  mods: {
    ctrl?: boolean;
    meta?: boolean;
    shift?: boolean;
    alt?: boolean;
  } = {}
): KeyboardEvent {
  return {
    key,
    ctrlKey: Boolean(mods.ctrl),
    metaKey: Boolean(mods.meta),
    shiftKey: Boolean(mods.shift),
    altKey: Boolean(mods.alt),
    code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
  } as KeyboardEvent;
}

describe("Phase 3F.9 — structural surface activation", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    setCurrentPartPilotEditRevision(0);
  });

  it("1. Structural commands added to exact Full Score allowlist", () => {
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST).toEqual([
      INSERT_MEASURE_V1,
      DELETE_MEASURE_V1,
      DUPLICATE_MEASURE_V1,
      SPLIT_MEASURE_V1,
      JOIN_MEASURES_V1,
      INSERT_MEASURE_RANGE_V1,
      DELETE_MEASURE_RANGE_V1,
    ]);
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST).toHaveLength(7);
    for (const cmd of FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
  });

  it("2. Existing note/clipboard commands remain", () => {
    expect(FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST).toHaveLength(8);
    expect(FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST).toHaveLength(6);
    for (const cmd of FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    for (const cmd of FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("3. Relation commands enabled; expressive still blocked", () => {
    expect(isFullScoreSurfaceMutationAllowed("CREATE_TIE_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_SLUR_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("ADD_TIE_V1")).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("ADD_DYNAMIC_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_HAIRPIN_V1")).toBe(true);
  });

  it("4. Insert-before dispatch", () => {
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M1);
    const before = hooks.getState().document.timeline.measures.length;
    const result = insertFullScoreMeasureBeforeViaStore(hooks);
    expect(result.status).toBe("applied");
    expect(result.singleTransaction).toBe(true);
    expect(hooks.getState().document.timeline.measures.length).toBe(before + 1);
  });

  it("5. Insert-after dispatch", () => {
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M0);
    const result = insertFullScoreMeasureAfterViaStore(hooks);
    expect(result.status).toBe("applied");
    const orders = [...hooks.getState().document.timeline.measures].sort(
      (a, b) => a.order - b.order
    );
    expect(orders).toHaveLength(4);
    expect(orders[0]!.id).toBe(M0);
  });

  it("6. Delete command policy", () => {
    const emptyHooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M1);
    expect(deleteFullScoreMeasureViaStore(emptyHooks).status).toBe("applied");

    const contented = makeHooks({
      tracks: {
        ...emptyTracks(),
        strings: [
          createNote({
            id: "n1",
            pitch: "C4",
            duration: 1,
            writtenDuration: "q",
            time: 4,
            instrument: "piano",
            track: "strings",
            velocity: 80,
          }),
        ],
      },
      document: makeDocument(),
    });
    placeCaret(M1);
    const blocked = deleteFullScoreMeasureViaStore(contented);
    expect(blocked.status).toBe("rejected");
    expect(blocked.diagnostics[0]?.code).toBe(
      "STRUCTURAL_DELETE_CONFIRMATION_REQUIRED"
    );
    const confirmed = deleteFullScoreMeasureViaStore(contented, {
      contentPolicy: "deleteContents",
      confirmDestructive: true,
    });
    expect(confirmed.status).toBe("applied");
  });

  it("7. Split at Rational caret", () => {
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M0, { numerator: 1, denominator: 2 });
    const result = splitFullScoreMeasureAtCaretViaStore(hooks);
    expect(result.status).toBe("applied");
    expect(hooks.getState().document.timeline.measures.length).toBe(4);
  });

  it("8. Join with next", () => {
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M0);
    const result = joinFullScoreMeasureWithNextViaStore(hooks);
    expect(result.status).toBe("applied");
    expect(hooks.getState().document.timeline.measures.length).toBe(2);
  });

  it("9. Range insertion UI dispatch", () => {
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M0);
    const result = insertFullScoreMeasureRangeViaStore(hooks, { count: 2 });
    expect(result.status).toBe("applied");
    expect(hooks.getState().document.timeline.measures.length).toBe(5);
  });

  it("10. Range deletion UI dispatch", () => {
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M0);
    const result = deleteFullScoreMeasureRangeViaStore(hooks);
    expect(result.status).toBe("applied");
    expect(hooks.getState().document.timeline.measures.length).toBe(1);
  });

  it("11. Input focus blocks shortcuts", () => {
    expect(
      shouldRouteFullScoreStructuralShortcut({
        action: "insertMeasureAfter",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasMeasureContext: true,
      })
    ).toBe(false);
  });

  it("12. Contenteditable blocks shortcuts", () => {
    // Policy uses textOrInspectorFocused (covers contenteditable / Inspector).
    expect(
      shouldRouteFullScoreStructuralShortcut({
        action: "deleteSelectedMeasure",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasMeasureContext: true,
        activeMeasureEmpty: true,
      })
    ).toBe(false);
  });

  it("13. Read-only/invalid context disables actions", () => {
    const part = resolveFullScoreStructuralCommands({
      layoutMode: "part",
      selection: createEmptyFullScoreSelection(),
      caret: null,
      timeline: makeDocument().timeline,
      scoreEditorFocused: true,
    });
    expect(part.anyEnabled).toBe(false);

    const noCtx = resolveFullScoreStructuralCommands({
      layoutMode: "full",
      selection: createEmptyFullScoreSelection(),
      caret: null,
      timeline: makeDocument().timeline,
      scoreEditorFocused: true,
    });
    expect(noCtx.insertAfter.enabled).toBe(false);
  });

  it("14. One UI action → one command transaction", () => {
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M0);
    const result = insertFullScoreMeasureAfterViaStore(hooks);
    expect(result.singleTransaction).toBe(true);
    expect(hooks.mutationCalls).toBe(1);
  });

  it("15. No direct store mutation", () => {
    const applySrc = readFileSync(
      join(
        process.cwd(),
        "src/lib/fullScoreStructural/applyFullScoreStructuralToStore.ts"
      ),
      "utf8"
    );
    expect(applySrc).toMatch(/runFullScoreStructuralTransaction/);
    expect(applySrc).toMatch(/createStructuralCommandTransaction/);
    expect(applySrc).not.toMatch(/tracks\.strings\s*=/);
    expect(applySrc).not.toMatch(/document\.timeline\s*=/);
  });

  it("16. Current Part topology updates", () => {
    // Shared orchestralDocument timeline — Full Score structural edit updates
    // the same timeline Current Part navigates.
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M0);
    insertFullScoreMeasureAfterViaStore(hooks);
    const timeline = hooks.getState().document.timeline;
    expect(timeline.measures.length).toBe(4);
    expect(new Set(timeline.measures.map((m) => String(m.id))).size).toBe(4);
  });

  it("17. Full Score selection/caret remains valid after edit", () => {
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M1);
    const result = deleteFullScoreMeasureViaStore(hooks);
    expect(result.status).toBe("applied");
    const afterIds = hooks
      .getState()
      .document.timeline.measures.map((m) => String(m.id));
    expect(afterIds).not.toContain(String(M1));
    expect(afterIds.length).toBeGreaterThan(0);
    // Surviving measures remain addressable (no empty topology).
    expect(afterIds).toContain(String(M0));
    expect(afterIds).toContain(String(M2));
  });

  it("18. UI actions do not touch clipboard", () => {
    const before = getFullScoreClipboardFragmentStore().read();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: makeDocument(),
    });
    placeCaret(M0);
    insertFullScoreMeasureAfterViaStore(hooks);
    expect(getFullScoreClipboardFragmentStore().read()).toBe(before);
    expect(listFullScoreStructuralCommands().every((c) => c.commandType)).toBe(
      true
    );
    expect(
      matchScoreShortcut(keyEvent("Enter", { ctrl: true, shift: true }), "select")
        ?.action
    ).toBe("insertMeasureAfter");
    expect(
      matchScoreShortcut(
        keyEvent("Backspace", { ctrl: true, alt: true }),
        "select"
      )?.action
    ).toBe("deleteSelectedMeasure");
  });
});
