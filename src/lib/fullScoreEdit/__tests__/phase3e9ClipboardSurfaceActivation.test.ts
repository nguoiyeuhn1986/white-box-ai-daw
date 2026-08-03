import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3E.9 — Full Score clipboard / range surface activation smoke tests.
 *
 * Allowlist, shortcut routing, typing guards, enablement, and ViaStore dispatch.
 * Does not change clipboard domain logic.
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
  FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST,
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
} from "@/lib/editing/commandBus";
import {
  COPY_SELECTION_V1,
  CUT_SELECTION_V1,
  PASTE_CLIPBOARD_V1,
  DELETE_RANGE_V1,
  DUPLICATE_RANGE_V1,
  TRANSPOSE_RANGE_V1,
} from "@/lib/clipboard";
import {
  createEmptyFullScoreSelection,
  isFullScoreBlockedMutationKey,
  isFullScoreBlockedScoreShortcutAction,
  resetFullScoreInteractionForTests,
  selectFullScoreEntityAction,
  setFullScoreCaretAction,
} from "@/lib/fullScoreInteraction";
import { zeroOffset } from "@/lib/orchestralScore/position/rational";
import {
  copyFullScoreSelectionViaStore,
  cutFullScoreSelectionViaStore,
  deleteFullScoreRangeViaStore,
  duplicateFullScoreRangeViaStore,
  getFullScoreClipboardFragmentStore,
  pasteFullScoreClipboardViaStore,
  resetFullScoreClipboardFragmentStoreForTests,
  resolveFullScoreClipboardCommands,
  shouldRouteFullScoreClipboardShortcut,
  transposeFullScoreRangeViaStore,
  type FullScoreEditStoreHooks,
} from "@/lib/fullScoreEdit";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import type { FullScoreEntityRef } from "@/lib/fullScoreInteraction/types";

const projectId = asProjectId("phase3e9");
const template = buildSymphonyStandardTemplate(projectId);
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

function noteEntity(noteId: string): FullScoreEntityRef {
  const staff = pianoStaff(0);
  return {
    type: "note",
    noteId: asNoteId(noteId),
    instrumentId: asInstrumentId("piano"),
    staffId: staff,
    voiceId: voiceForStaff(staff),
    measureId: asMeasureId("m-0"),
    systemId: asSystemId("sys-a"),
  };
}

function makeDocument() {
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  const staff = pianoStaff(0);
  const voice = voiceForStaff(staff);
  noteRouting.assignments.n1 = {
    noteId: asNoteId("n1"),
    staffId: staff,
    origin: "explicit",
  };
  voiceRouting.assignments.n1 = {
    noteId: asNoteId("n1"),
    voiceId: voice,
    origin: "explicit",
  };
  return {
    ...documentSlice,
    timeline: {
      measures: [
        { id: asMeasureId("m-0"), order: 0 },
        { id: asMeasureId("m-1"), order: 1 },
      ],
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

function keyEvent(
  key: string,
  mods: { ctrl?: boolean; meta?: boolean; shift?: boolean } = {}
): KeyboardEvent {
  return {
    key,
    ctrlKey: Boolean(mods.ctrl),
    metaKey: Boolean(mods.meta),
    shiftKey: Boolean(mods.shift),
    altKey: false,
    code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
  } as KeyboardEvent;
}

describe("Phase 3E.9 — clipboard surface activation", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    resetFullScoreClipboardFragmentStoreForTests();
  });

  it("1. Allowlist includes clipboard/range commands (6) atop note-edit (8)", () => {
    expect(FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST).toHaveLength(8);
    expect(FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST).toHaveLength(6);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    expect(FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST).toEqual([
      COPY_SELECTION_V1,
      CUT_SELECTION_V1,
      PASTE_CLIPBOARD_V1,
      DELETE_RANGE_V1,
      DUPLICATE_RANGE_V1,
      TRANSPOSE_RANGE_V1,
    ]);
    for (const cmd of FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("2. Ctrl/Cmd+C/X/V match copy/cut/paste", () => {
    expect(matchScoreShortcut(keyEvent("c", { ctrl: true }), "select")?.action).toBe(
      "copy"
    );
    expect(matchScoreShortcut(keyEvent("x", { meta: true }), "select")?.action).toBe(
      "cut"
    );
    expect(matchScoreShortcut(keyEvent("v", { ctrl: true }), "select")?.action).toBe(
      "paste"
    );
  });

  it("3. Range shortcuts match delete/duplicate/transpose", () => {
    expect(
      matchScoreShortcut(keyEvent("Delete", { shift: true }), "select")?.action
    ).toBe("deleteRange");
    expect(matchScoreShortcut(keyEvent("d", { ctrl: true }), "select")?.action).toBe(
      "duplicateRange"
    );
    expect(
      matchScoreShortcut(keyEvent("ArrowUp", { ctrl: true, shift: true }), "select")
        ?.action
    ).toBe("transposeRangeUp");
    expect(
      matchScoreShortcut(
        keyEvent("ArrowDown", { ctrl: true, shift: true }),
        "select"
      )?.action
    ).toBe("transposeRangeDown");
  });

  it("4. Clipboard shortcuts blocked when typing / unfocused / wrong layout", () => {
    expect(
      shouldRouteFullScoreClipboardShortcut({
        action: "copy",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasNoteSelection: true,
        hasClipboardFragment: false,
        inputMode: "navigate",
      })
    ).toBe(false);
    expect(
      shouldRouteFullScoreClipboardShortcut({
        action: "paste",
        layoutMode: "full",
        scoreEditorFocused: false,
        textOrInspectorFocused: false,
        hasNoteSelection: false,
        hasClipboardFragment: true,
        inputMode: "navigate",
      })
    ).toBe(false);
    expect(
      shouldRouteFullScoreClipboardShortcut({
        action: "cut",
        layoutMode: "part",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasNoteSelection: true,
        hasClipboardFragment: false,
        inputMode: "navigate",
      })
    ).toBe(false);
  });

  it("5. Enablement follows selection and clipboard state", () => {
    const empty = resolveFullScoreClipboardCommands({
      layoutMode: "full",
      selection: createEmptyFullScoreSelection(),
      hasClipboardFragment: false,
      scoreEditorFocused: true,
    });
    expect(empty.copy.enabled).toBe(false);
    expect(empty.paste.enabled).toBe(false);

    selectFullScoreEntityAction(noteEntity("n1"));
    const withSel = resolveFullScoreClipboardCommands({
      layoutMode: "full",
      selection: {
        mode: "note",
        selectedEntities: [noteEntity("n1")],
        revision: 1,
      },
      hasClipboardFragment: true,
      scoreEditorFocused: true,
    });
    expect(withSel.copy.enabled).toBe(true);
    expect(withSel.cut.enabled).toBe(true);
    expect(withSel.paste.enabled).toBe(true);
    expect(withSel.deleteRange.enabled).toBe(true);
    expect(withSel.duplicateRange.enabled).toBe(true);
    expect(withSel.transposeRange.enabled).toBe(true);
  });

  it("6. Cut/paste keys are no longer hard-blocked", () => {
    expect(isFullScoreBlockedMutationKey({ key: "x", ctrlKey: true })).toBe(
      false
    );
    expect(isFullScoreBlockedMutationKey({ key: "v", ctrlKey: true })).toBe(
      false
    );
    expect(isFullScoreBlockedScoreShortcutAction("paste")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("copy" as never)).toBe(false);
  });

  it("7. Copy ViaStore writes fragment without mutating tracks", () => {
    const staff = pianoStaff(0);
    const voice = voiceForStaff(staff);
    const note = createNote({
      id: "n1",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      writtenDuration: "q",
    });
    const hooks = makeHooks({
      tracks: { ...emptyTracks(), strings: [note] },
      document: makeDocument(),
    });
    selectFullScoreEntityAction(noteEntity("n1"));
    const before = hooks.getState().tracks.strings.length;
    const result = copyFullScoreSelectionViaStore(hooks);
    expect(result?.status).toBe("applied");
    expect(hooks.getState().tracks.strings).toHaveLength(before);
    expect(getFullScoreClipboardFragmentStore().read()?.notes).toHaveLength(1);
    void voice;
  });

  it("8. Cut ViaStore removes notes and retains fragment", () => {
    const note = createNote({
      id: "n1",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      writtenDuration: "q",
    });
    const hooks = makeHooks({
      tracks: { ...emptyTracks(), strings: [note] },
      document: makeDocument(),
    });
    selectFullScoreEntityAction(noteEntity("n1"));
    expect(cutFullScoreSelectionViaStore(hooks)?.status).toBe("applied");
    expect(hooks.getState().tracks.strings.find((n) => n.id === "n1")).toBeUndefined();
    expect(getFullScoreClipboardFragmentStore().read()?.notes[0]?.note.pitch).toBe(
      "E4"
    );
  });

  it("9. Paste ViaStore inserts from fragment", () => {
    const note = createNote({
      id: "n1",
      pitch: "G4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      writtenDuration: "q",
    });
    const hooks = makeHooks({
      tracks: { ...emptyTracks(), strings: [note] },
      document: makeDocument(),
    });
    selectFullScoreEntityAction(noteEntity("n1"));
    copyFullScoreSelectionViaStore(hooks);
    setFullScoreCaretAction({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: asMeasureId("m-1"),
      systemId: asSystemId("sys-a"),
      position: zeroOffset(),
      affinity: "nearest",
      visible: true,
    });
    const before = hooks.getState().tracks.strings.length;
    const paste = pasteFullScoreClipboardViaStore(hooks);
    expect(paste?.status, JSON.stringify(paste?.diagnostics)).toBe("applied");
    expect(hooks.getState().tracks.strings.length).toBeGreaterThan(before);
  });

  it("10. Range delete / duplicate / transpose ViaStore dispatch", () => {
    const note = createNote({
      id: "n1",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      writtenDuration: "q",
    });

    const dupHooks = makeHooks({
      tracks: { ...emptyTracks(), strings: [note] },
      document: makeDocument(),
    });
    selectFullScoreEntityAction(noteEntity("n1"));
    setFullScoreCaretAction({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: asMeasureId("m-1"),
      systemId: asSystemId("sys-a"),
      position: zeroOffset(),
      affinity: "nearest",
      visible: true,
    });
    const duplicate = duplicateFullScoreRangeViaStore(dupHooks);
    expect(duplicate?.status, JSON.stringify(duplicate?.diagnostics)).toBe("applied");
    expect(dupHooks.getState().tracks.strings.length).toBeGreaterThan(1);

    const xpHooks = makeHooks({
      tracks: { ...emptyTracks(), strings: [{ ...note }] },
      document: makeDocument(),
    });
    selectFullScoreEntityAction(noteEntity("n1"));
    expect(
      transposeFullScoreRangeViaStore(xpHooks, {
        type: "chromatic",
        semitones: 2,
      })?.status
    ).toBe("applied");
    expect(xpHooks.getState().tracks.strings[0]?.pitch).toBe("D4");

    const delHooks = makeHooks({
      tracks: { ...emptyTracks(), strings: [{ ...note }] },
      document: makeDocument(),
    });
    selectFullScoreEntityAction(noteEntity("n1"));
    expect(deleteFullScoreRangeViaStore(delHooks)?.status).toBe("applied");
    expect(delHooks.getState().tracks.strings).toHaveLength(0);
  });

  it("11. Keyboard hook sources wire clipboard path", () => {
    const src = readFileSync(
      join(process.cwd(), "src/hooks/useScoreEditorKeyboard.ts"),
      "utf8"
    );
    expect(src).toMatch(/tryExecuteFullScoreClipboardShortcut/);
    expect(src).toMatch(/copyFullScoreSelection/);
    expect(src).toMatch(/pasteFullScoreClipboard/);
    expect(src).toMatch(/deleteFullScoreRange/);
    expect(src).toMatch(/duplicateFullScoreRange/);
    expect(src).toMatch(/transposeFullScoreRange/);
  });

  it("12. Tie/slur shortcuts surface-activated (3G.2)", () => {
    expect(isFullScoreBlockedScoreShortcutAction("createTie")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createSlur")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createTriplet")).toBe(false);
  });
});
