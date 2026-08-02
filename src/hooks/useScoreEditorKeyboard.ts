"use client";

import { useEffect } from "react";
import {
  isScoreEditorFocused,
  isTypingTarget,
  shouldHandleScoreEditorShortcut,
} from "@/lib/scoreEditorFocus";
import {
  DURATION_KEY_MAP,
  matchScoreShortcut,
  toggleInsertMode,
} from "@/lib/scoreEditorShortcuts";
import { resolvePartStaffMoveCommands } from "@/lib/notation/partStaffMoveCommandPolicy";
import { resolveCrossStaffPlacementCommands } from "@/lib/notation/crossStaffPlacementCommandPolicy";
import { resolveCrossStaffBeamCommands } from "@/lib/notation/crossStaffBeamCommandPolicy";
import { resolveTieCommands } from "@/lib/notation/tieCommandPolicy";
import { resolveSlurCommands } from "@/lib/notation/slurCommandPolicy";
import { resolveTupletCommands } from "@/lib/notation/tupletCommandPolicy";
import { resolveBeamOverrideCommands } from "@/lib/notation/beamOverrideCommandPolicy";
import { resolveVoiceAssignmentCommands } from "@/lib/notation/voices";
import {
  classifyFullScoreShortcutMutation,
  isFullScoreBlockedScoreShortcutAction,
  signalFullScoreReadOnlyMutation,
  getFullScoreInteractionSnapshot,
  deriveFullScoreCommandTarget,
  resolveFullScoreInputSelectionAuthority,
} from "@/lib/fullScoreInteraction";
import {
  accumulateFullScoreChordPitch,
  enterFullScoreInputModeFromAuthority,
  exitFullScoreInputMode,
  getFullScoreInputUiSnapshot,
  isFullScoreInputAllowedShortcut,
  notationDurationToFullScoreBase,
  parseFullScorePitchEntryKey,
  setFullScoreInputDuration,
  setFullScoreInputDurationFromNotation,
  setFullScoreInputEntryMode,
  shouldBlockFullScoreInputShortcut,
} from "@/lib/fullScoreInput";
import {
  buildRepitchChangesFromAbsolutePitch,
  buildRepitchChangesFromSemitoneDelta,
  getFullScoreClipboardFragmentStore,
  resolveFullScoreStaffTargetsByDirection,
  resolveFullScoreVoiceTargetsByOrdinal,
  selectionIsNoteOrChordEdit,
  shouldRouteFullScoreClipboardShortcut,
  shouldRouteFullScoreEditShortcut,
} from "@/lib/fullScoreEdit";
import {
  measureHasCanonicalContent,
  resolveActiveStructuralMeasureId,
  shouldRouteFullScoreStructuralShortcut,
} from "@/lib/fullScoreStructural";
import {
  resolveFullScoreSlurCommands,
  resolveFullScoreTieCommands,
  shouldRouteFullScoreRelationShortcut,
} from "@/lib/fullScoreRelation";
import {
  resolveFullScoreBeamOverrideCommands,
  resolveFullScoreCrossStaffBeamCommands,
  resolveFullScoreTupletCommands,
  shouldRouteFullScoreTupletBeamShortcut,
} from "@/lib/fullScoreTupletBeam";
import { getScoreEditorViewSnapshot } from "@/lib/scoreEditorViewStore";
import { useMusicStore } from "@/store/useMusicStore";

function pitchesBySelectedNoteIds(): Map<string, string> {
  const tracks = useMusicStore.getState().tracks;
  const map = new Map<string, string>();
  for (const family of [
    tracks.strings,
    tracks.woodwinds,
    tracks.brass,
    tracks.percussion,
  ] as const) {
    for (const note of family) {
      map.set(note.id, note.pitch);
    }
  }
  return map;
}

function tryExecuteFullScoreClipboardShortcut(
  action: ReturnType<typeof matchScoreShortcut>
): boolean {
  if (!action) return false;

  const interaction = getFullScoreInteractionSnapshot();
  const inputUi = getFullScoreInputUiSnapshot();
  const hasNoteSelection = selectionIsNoteOrChordEdit(interaction.selection);
  const hasClipboardFragment = Boolean(
    getFullScoreClipboardFragmentStore().read()
  );

  if (
    !shouldRouteFullScoreClipboardShortcut({
      action: action.action,
      layoutMode: "full",
      scoreEditorFocused: isScoreEditorFocused(),
      textOrInspectorFocused: false,
      hasNoteSelection,
      hasClipboardFragment,
      inputMode: inputUi.interactionMode,
    })
  ) {
    return false;
  }

  const store = useMusicStore.getState();
  switch (action.action) {
    case "copy":
      store.copyFullScoreSelection();
      return true;
    case "cut":
      store.cutFullScoreSelection();
      return true;
    case "paste":
      store.pasteFullScoreClipboard();
      return true;
    case "deleteRange":
      store.deleteFullScoreRange();
      return true;
    case "duplicateRange":
      store.duplicateFullScoreRange();
      return true;
    case "transposeRangeUp":
      store.transposeFullScoreRange({
        type: "chromatic",
        semitones: 1,
      });
      return true;
    case "transposeRangeDown":
      store.transposeFullScoreRange({
        type: "chromatic",
        semitones: -1,
      });
      return true;
    default:
      return false;
  }
}

function tryExecuteFullScoreStructuralShortcut(
  action: ReturnType<typeof matchScoreShortcut>,
  options?: { textOrInspectorFocused?: boolean }
): boolean {
  if (!action) return false;

  const store = useMusicStore.getState();
  const document = store.orchestralDocument;
  const interaction = getFullScoreInteractionSnapshot();
  const measureId = resolveActiveStructuralMeasureId({
    caret: interaction.caret,
    selection: interaction.selection,
    timeline: document?.timeline,
  });
  const activeMeasureEmpty =
    measureId != null &&
    !measureHasCanonicalContent(
      {
        getTracks: () => store.tracks,
        getScoreEvents: () => store.scoreEvents,
        getDocument: () => store.orchestralDocument,
        pushHistory: () => undefined,
        setScoreState: () => undefined,
        runValidation: () => undefined,
      },
      String(measureId)
    );

  if (
    !shouldRouteFullScoreStructuralShortcut({
      action: action.action,
      layoutMode: "full",
      scoreEditorFocused: isScoreEditorFocused(),
      textOrInspectorFocused: Boolean(options?.textOrInspectorFocused),
      hasMeasureContext: measureId != null,
      activeMeasureEmpty,
    })
  ) {
    return false;
  }

  switch (action.action) {
    case "insertMeasureAfter":
      store.insertFullScoreMeasureAfter();
      return true;
    case "deleteSelectedMeasure":
      store.deleteFullScoreMeasure();
      return true;
    default:
      return false;
  }
}

function tryExecuteFullScoreEditShortcut(
  action: ReturnType<typeof matchScoreShortcut>
): boolean {
  if (!action) return false;

  const interaction = getFullScoreInteractionSnapshot();
  const inputUi = getFullScoreInputUiSnapshot();
  const hasNoteSelection = selectionIsNoteOrChordEdit(interaction.selection);

  if (
    !shouldRouteFullScoreEditShortcut({
      action: action.action,
      layoutMode: "full",
      scoreEditorFocused: isScoreEditorFocused(),
      textOrInspectorFocused: false,
      hasNoteSelection,
      inputMode: inputUi.interactionMode,
    })
  ) {
    return false;
  }

  const store = useMusicStore.getState();
  const document = store.orchestralDocument;

  switch (action.action) {
    case "delete": {
      store.deleteFullScoreSelection();
      return true;
    }
    case "duration": {
      if (!action.duration) return false;
      const base = notationDurationToFullScoreBase(action.duration);
      if (!base) return false;
      const chordPolicy =
        interaction.selection.mode === "chord" ? "wholeChord" : "selectedNotes";
      store.setFullScoreSelectionDuration({ base, dots: 0 }, chordPolicy);
      return true;
    }
    case "caretLeft":
    case "caretRight": {
      store.moveFullScoreSelectionInTime({
        deltaSubdivisions: action.action === "caretLeft" ? -1 : 1,
      });
      return true;
    }
    case "moveSelectionToUpperStaff":
    case "moveSelectionToLowerStaff": {
      if (!document) return true;
      const direction =
        action.action === "moveSelectionToUpperStaff" ? "upper" : "lower";
      const resolved = resolveFullScoreStaffTargetsByDirection({
        selection: interaction.selection,
        document,
        direction,
      });
      if (!resolved.ok) return true;
      store.reassignFullScoreSelectionStaff(resolved.targetStaffByInstrumentId);
      return true;
    }
    case "assignSelectionToVoice1":
    case "assignSelectionToVoice2":
    case "assignSelectionToVoice3":
    case "assignSelectionToVoice4": {
      if (!document) return true;
      const ordinal =
        action.action === "assignSelectionToVoice1"
          ? 1
          : action.action === "assignSelectionToVoice2"
            ? 2
            : action.action === "assignSelectionToVoice3"
              ? 3
              : 4;
      const resolved = resolveFullScoreVoiceTargetsByOrdinal({
        selection: interaction.selection,
        document,
        ordinal,
      });
      if (!resolved.ok) return true;
      store.reassignFullScoreSelectionVoice(resolved.targetVoiceByInstrumentId);
      return true;
    }
    default:
      return false;
  }
}

function tryExecuteFullScoreRelationShortcut(
  action: ReturnType<typeof matchScoreShortcut>,
  options?: { textOrInspectorFocused?: boolean }
): boolean {
  if (!action) return false;

  const store = useMusicStore.getState();
  const interaction = getFullScoreInteractionSnapshot();
  const inputUi = getFullScoreInputUiSnapshot();
  const hasNoteOrRelationSelection =
    selectionIsNoteOrChordEdit(interaction.selection) ||
    interaction.notationSelection?.type === "relation";
  const tieAvailability = resolveFullScoreTieCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: store.orchestralDocument,
    scoreEditorFocused: isScoreEditorFocused(),
    textOrInspectorFocused: Boolean(options?.textOrInspectorFocused),
  });
  const slurAvailability = resolveFullScoreSlurCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: store.orchestralDocument,
    scoreEditorFocused: isScoreEditorFocused(),
    textOrInspectorFocused: Boolean(options?.textOrInspectorFocused),
  });

  if (
    !shouldRouteFullScoreRelationShortcut({
      action: action.action,
      layoutMode: "full",
      scoreEditorFocused: isScoreEditorFocused(),
      textOrInspectorFocused: Boolean(options?.textOrInspectorFocused),
      hasNoteOrRelationSelection,
      inputMode: inputUi.interactionMode,
      tieShortcutsEnabled: tieAvailability.shortcutsEnabled,
      slurShortcutsEnabled: slurAvailability.shortcutsEnabled,
    })
  ) {
    return false;
  }

  switch (action.action) {
    case "createTie":
    case "removeTie":
      store.applyTieCommand(
        action.action === "createTie" ? "create" : "remove"
      );
      return true;
    case "createSlur":
    case "removeSlur":
      store.applySlurCommand(
        action.action === "createSlur" ? "create" : "remove"
      );
      return true;
    default:
      return false;
  }
}

function tryExecuteFullScoreTupletBeamShortcut(
  action: ReturnType<typeof matchScoreShortcut>,
  options?: { textOrInspectorFocused?: boolean }
): boolean {
  if (!action) return false;

  const store = useMusicStore.getState();
  const interaction = getFullScoreInteractionSnapshot();
  const inputUi = getFullScoreInputUiSnapshot();
  const hasNoteOrRelationSelection =
    selectionIsNoteOrChordEdit(interaction.selection) ||
    interaction.notationSelection?.type === "relation";
  const tupletAvailability = resolveFullScoreTupletCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: store.orchestralDocument,
    scoreEditorFocused: isScoreEditorFocused(),
    textOrInspectorFocused: Boolean(options?.textOrInspectorFocused),
  });
  const beamAvailability = resolveFullScoreBeamOverrideCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: store.orchestralDocument,
    scoreEditorFocused: isScoreEditorFocused(),
    textOrInspectorFocused: Boolean(options?.textOrInspectorFocused),
  });
  const crossStaffAvailability = resolveFullScoreCrossStaffBeamCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: store.orchestralDocument,
    scoreEditorFocused: isScoreEditorFocused(),
    textOrInspectorFocused: Boolean(options?.textOrInspectorFocused),
  });

  if (
    !shouldRouteFullScoreTupletBeamShortcut({
      action: action.action,
      layoutMode: "full",
      scoreEditorFocused: isScoreEditorFocused(),
      textOrInspectorFocused: Boolean(options?.textOrInspectorFocused),
      hasNoteOrRelationSelection,
      inputMode: inputUi.interactionMode,
      tupletShortcutsEnabled: tupletAvailability.shortcutsEnabled,
      beamShortcutsEnabled: beamAvailability.shortcutsEnabled,
      crossStaffBeamShortcutsEnabled: crossStaffAvailability.shortcutsEnabled,
    })
  ) {
    return false;
  }

  switch (action.action) {
    case "createTriplet":
    case "removeTuplet":
      store.applyTupletCommand(
        action.action === "createTriplet" ? "createTriplet" : "remove"
      );
      return true;
    case "beamJoin":
    case "beamBreak":
      store.applyBeamOverrideCommand(
        action.action === "beamJoin" ? "join" : "break"
      );
      return true;
    case "createCrossStaffBeam":
    case "removeCrossStaffBeam":
      store.applyCrossStaffBeamCommand(
        action.action === "createCrossStaffBeam" ? "create" : "remove"
      );
      return true;
    default:
      return false;
  }
}

function executeScoreShortcut(
  action: ReturnType<typeof matchScoreShortcut>,
  options?: { textOrInspectorFocused?: boolean }
): boolean {
  if (!action) return false;

  const layoutMode = getScoreEditorViewSnapshot().layoutMode;
  const textFocused = Boolean(options?.textOrInspectorFocused);

  // Full Score: clipboard path first, then edit, then limited input, else reject blocked.
  if (layoutMode !== "part") {
    const inputUi = getFullScoreInputUiSnapshot();

    if (!textFocused && tryExecuteFullScoreClipboardShortcut(action)) {
      return true;
    }

    if (!textFocused && tryExecuteFullScoreStructuralShortcut(action, { textOrInspectorFocused: textFocused })) {
      return true;
    }

    if (!textFocused && tryExecuteFullScoreEditShortcut(action)) {
      return true;
    }

    if (!textFocused && tryExecuteFullScoreRelationShortcut(action, { textOrInspectorFocused: textFocused })) {
      return true;
    }

    if (!textFocused && tryExecuteFullScoreTupletBeamShortcut(action, { textOrInspectorFocused: textFocused })) {
      return true;
    }

    if (
      action.action === "noteInputMode" ||
      action.action === "selectMode" ||
      (inputUi.interactionMode === "input" &&
        isFullScoreInputAllowedShortcut(action.action))
    ) {
      // Handled below — do not fall through to Part store.
    } else if (isFullScoreBlockedScoreShortcutAction(action.action)) {
      const kind = classifyFullScoreShortcutMutation(action.action) ?? "other";
      signalFullScoreReadOnlyMutation(kind);
      return true;
    } else if (
      action.action === "delete" ||
      action.action === "duration" ||
      action.action === "moveSelectionToUpperStaff" ||
      action.action === "moveSelectionToLowerStaff" ||
      action.action === "assignSelectionToVoice1" ||
      action.action === "assignSelectionToVoice2" ||
      action.action === "assignSelectionToVoice3" ||
      action.action === "assignSelectionToVoice4" ||
      action.action === "copy" ||
      action.action === "cut" ||
      action.action === "paste" ||
      action.action === "deleteRange" ||
      action.action === "duplicateRange" ||
      action.action === "transposeRangeUp" ||
      action.action === "transposeRangeDown" ||
      action.action === "insertMeasureAfter" ||
      action.action === "deleteSelectedMeasure"
    ) {
      // Allowlisted but not routed (no selection / empty clipboard / typing) — swallow
      // so Part handlers never run. Leave caret keys free for caret navigation.
      return textFocused ? false : true;
    } else {
      return false;
    }

    if (action.action === "selectMode" || action.action === "noteInputMode") {
      if (action.action === "selectMode") {
        exitFullScoreInputMode();
        return true;
      }
      const interaction = getFullScoreInteractionSnapshot();
      enterFullScoreInputModeFromAuthority({
        authority: resolveFullScoreInputSelectionAuthority(interaction),
        caret: interaction.caret,
        document: useMusicStore.getState().orchestralDocument,
      });
      return true;
    }
    if (action.action === "chordInputMode") {
      setFullScoreInputEntryMode("chord");
      return true;
    }
    if (action.action === "duration" && action.duration) {
      setFullScoreInputDurationFromNotation(action.duration);
      return true;
    }
    if (action.action === "dot") {
      const dots = inputUi.session.duration.dots === 0 ? 1 : 0;
      setFullScoreInputDuration({
        base: inputUi.session.duration.base,
        dots: dots as 0 | 1 | 2,
      });
      return true;
    }
    if (action.action === "rest") {
      useMusicStore.getState().insertFullScoreRestFromInput();
      return true;
    }
    if (action.action === "insertAtCaret") {
      if (inputUi.session.mode === "chord") {
        useMusicStore.getState().commitFullScoreChordFromInput();
      }
      return true;
    }
    return true;
  }

  const store = useMusicStore.getState();

  switch (action.action) {
    case "selectMode":
      if (store.selectedPerformanceMark && isScoreEditorFocused()) {
        store.clearSelectedPerformanceMark();
        return true;
      }
      if (store.selectedExpressiveMark && isScoreEditorFocused()) {
        store.clearSelectedExpressiveMark();
        return true;
      }
      if (store.selectedNotationRelation && isScoreEditorFocused()) {
        store.clearSelectedNotationRelation();
        return true;
      }
      store.setScoreEditMode("select");
      return true;
    case "noteInputMode":
      store.setScoreEditMode("noteInput");
      return true;
    case "insertMode":
      store.setScoreEditMode(toggleInsertMode(store.scoreEditMode));
      return true;
    case "repitchMode":
      store.setScoreEditMode("repitch");
      return true;
    case "chordInputMode":
      store.setScoreEditMode("chordInput");
      return true;
    case "rest":
      store.insertRestAtInputCaret();
      return true;
    case "tie":
      store.setTieEnabled(!store.tieEnabled);
      return true;
    case "dot":
      store.setNotationDotted(!store.notationDotted);
      return true;
    case "delete":
      if (store.selectedPerformanceMark && isScoreEditorFocused()) {
        store.deleteSelectedPerformanceMark();
        return true;
      }
      if (store.selectedExpressiveMark && isScoreEditorFocused()) {
        store.deleteSelectedExpressiveMark();
        return true;
      }
      if (store.selectedNotationRelation && isScoreEditorFocused()) {
        store.deleteSelectedNotationRelation();
        return true;
      }
      store.deleteSelectedMaterial();
      return true;
    case "undo":
      store.undoNotation();
      return true;
    case "redo":
      store.redoNotation();
      return true;
    case "duration":
      if (action.duration) store.setNotationDuration(action.duration);
      return true;
    case "insertAtCaret":
      store.insertAtInputCaret();
      return true;
    case "copy":
      store.copySelection();
      return true;
    case "cut":
      store.copySelection();
      store.deleteSelectedMaterial();
      return true;
    case "paste":
      store.pasteClipboard(store.activeMeasure ?? store.inputCaret.measure);
      return true;
    case "caretLeft":
      if (store.scoreEditMode === "noteInput") store.moveInputCaret("left");
      else store.navigateScoreSelection(-1, false);
      return true;
    case "caretRight":
      if (store.scoreEditMode === "noteInput") store.moveInputCaret("right");
      else store.navigateScoreSelection(1, false);
      return true;
    case "caretUp":
      if (store.scoreEditMode === "noteInput") store.moveInputCaret("up");
      return true;
    case "caretDown":
      if (store.scoreEditMode === "noteInput") store.moveInputCaret("down");
      return true;
    case "extendLeft":
      store.navigateScoreSelection(-1, true);
      return true;
    case "extendRight":
      store.navigateScoreSelection(1, true);
      return true;
    case "extendUp":
    case "extendDown":
      return true;
    case "moveSelectionToUpperStaff":
    case "moveSelectionToLowerStaff": {
      const availability = resolvePartStaffMoveCommands({
        layoutMode: getScoreEditorViewSnapshot().layoutMode,
        activeInstrument: store.activeInstrument,
        selectedNoteIds: store.selectedNoteIds,
        scoreEditorFocused: isScoreEditorFocused(),
        orchestralDocument: store.orchestralDocument,
      });
      if (!availability.shortcutsEnabled) return false;
      store.moveSelectedNotesToPartStaff(
        action.action === "moveSelectionToUpperStaff" ? "upper" : "lower"
      );
      return true;
    }
    case "placeSelectionOnUpperStaff":
    case "placeSelectionOnLowerStaff":
    case "returnSelectionToHomeStaff": {
      const availability = resolveCrossStaffPlacementCommands({
        layoutMode: getScoreEditorViewSnapshot().layoutMode,
        activeInstrument: store.activeInstrument,
        selectedNoteIds: store.selectedNoteIds,
        scoreEditorFocused: isScoreEditorFocused(),
        orchestralDocument: store.orchestralDocument,
      });
      if (!availability.shortcutsEnabled) return false;
      const target =
        action.action === "placeSelectionOnUpperStaff"
          ? "upper"
          : action.action === "placeSelectionOnLowerStaff"
            ? "lower"
            : "home";
      store.placeSelectedNotesOnDisplayStaff(target);
      return true;
    }
    case "assignSelectionToVoice1":
    case "assignSelectionToVoice2":
    case "assignSelectionToVoice3":
    case "assignSelectionToVoice4": {
      const availability = resolveVoiceAssignmentCommands({
        layoutMode: getScoreEditorViewSnapshot().layoutMode,
        activeInstrument: store.activeInstrument,
        selectedNoteIds: store.selectedNoteIds,
        scoreEditorFocused: isScoreEditorFocused(),
        orchestralDocument: store.orchestralDocument,
      });
      if (!availability.shortcutsEnabled) return false;
      const ordinal =
        action.action === "assignSelectionToVoice1"
          ? 1
          : action.action === "assignSelectionToVoice2"
            ? 2
            : action.action === "assignSelectionToVoice3"
              ? 3
              : 4;
      store.assignSelectedNotesToVoice(ordinal);
      return true;
    }
    case "createCrossStaffBeam":
    case "removeCrossStaffBeam": {
      const availability = resolveCrossStaffBeamCommands({
        layoutMode: getScoreEditorViewSnapshot().layoutMode,
        activeInstrument: store.activeInstrument,
        selectedNoteIds: store.selectedNoteIds,
        scoreEditorFocused: isScoreEditorFocused(),
        orchestralDocument: store.orchestralDocument,
      });
      if (!availability.shortcutsEnabled) return false;
      store.applyCrossStaffBeamCommand(
        action.action === "createCrossStaffBeam" ? "create" : "remove"
      );
      return true;
    }
    case "createTie":
    case "removeTie": {
      const availability = resolveTieCommands({
        layoutMode: getScoreEditorViewSnapshot().layoutMode,
        activeInstrument: store.activeInstrument,
        selectedNoteIds: store.selectedNoteIds,
        scoreEditorFocused: isScoreEditorFocused(),
        orchestralDocument: store.orchestralDocument,
      });
      if (!availability.shortcutsEnabled) return false;
      store.applyTieCommand(
        action.action === "createTie" ? "create" : "remove"
      );
      return true;
    }
    case "createSlur":
    case "removeSlur": {
      const availability = resolveSlurCommands({
        layoutMode: getScoreEditorViewSnapshot().layoutMode,
        activeInstrument: store.activeInstrument,
        selectedNoteIds: store.selectedNoteIds,
        scoreEditorFocused: isScoreEditorFocused(),
        orchestralDocument: store.orchestralDocument,
      });
      if (!availability.shortcutsEnabled) return false;
      store.applySlurCommand(
        action.action === "createSlur" ? "create" : "remove"
      );
      return true;
    }
    case "createTriplet":
    case "removeTuplet": {
      const availability = resolveTupletCommands({
        layoutMode: getScoreEditorViewSnapshot().layoutMode,
        activeInstrument: store.activeInstrument,
        selectedNoteIds: store.selectedNoteIds,
        scoreEditorFocused: isScoreEditorFocused(),
        orchestralDocument: store.orchestralDocument,
      });
      if (!availability.shortcutsEnabled) return false;
      if (action.action === "createTriplet") {
        store.applyTupletCommand("createTriplet");
      } else {
        store.applyTupletCommand("remove");
      }
      return true;
    }
    case "beamJoin":
    case "beamBreak": {
      const availability = resolveBeamOverrideCommands({
        layoutMode: getScoreEditorViewSnapshot().layoutMode,
        activeInstrument: store.activeInstrument,
        selectedNoteIds: store.selectedNoteIds,
        scoreEditorFocused: isScoreEditorFocused(),
        orchestralDocument: store.orchestralDocument,
      });
      if (!availability.shortcutsEnabled) return false;
      store.applyBeamOverrideCommand(
        action.action === "beamJoin" ? "join" : "break"
      );
      return true;
    }
    default:
      return false;
  }
}

/**
 * Centralized score-editor keyboard shortcuts.
 * Takes priority over workspace panel keys when the score editor is focused.
 */
export function useScoreEditorKeyboard() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!shouldHandleScoreEditorShortcut(event)) return;

      const layoutMode = getScoreEditorViewSnapshot().layoutMode;
      const inputUi = getFullScoreInputUiSnapshot();
      const typing = isTypingTarget(event.target);
      const interaction = getFullScoreInteractionSnapshot();
      const hasNoteSelection = selectionIsNoteOrChordEdit(interaction.selection);

      // Full Score pitch / chord keys — only when limited input mode is live,
      // OR repitch selected notes via letter keys when not in input mode.
      if (layoutMode !== "part") {
        const blocked = shouldBlockFullScoreInputShortcut({
          fullScoreActive: true,
          interactionMode: inputUi.interactionMode,
          scoreEditorFocused: isScoreEditorFocused(),
          sessionValid: inputUi.session.active,
          textOrInspectorFocused: typing,
        });
        if (!blocked && !event.ctrlKey && !event.metaKey && !event.altKey) {
          if (
            inputUi.interactionMode === "input" &&
            event.key.toLowerCase() === "c" &&
            event.key.length === 1
          ) {
            setFullScoreInputEntryMode(
              inputUi.session.mode === "chord" ? "note" : "chord"
            );
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          const pitch = parseFullScorePitchEntryKey(
            event.key,
            inputUi.pitchOctave
          );
          if (pitch) {
            if (inputUi.interactionMode === "input") {
              if (inputUi.session.mode === "chord") {
                accumulateFullScoreChordPitch(pitch);
              } else {
                useMusicStore.getState().insertFullScoreNoteFromInput(pitch);
              }
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            if (hasNoteSelection && isScoreEditorFocused() && !typing) {
              const noteIds = deriveFullScoreCommandTarget(
                interaction.selection
              ).noteIds.map(String);
              const changes = buildRepitchChangesFromAbsolutePitch({
                noteIds,
                pitchesByNoteId: pitchesBySelectedNoteIds(),
                targetPitch: pitch,
              });
              if (changes) {
                useMusicStore.getState().repitchFullScoreSelection(changes);
                event.preventDefault();
                event.stopPropagation();
                return;
              }
            }
          }
        }

        // Semitone nudge: Ctrl/Cmd + Up/Down with note selection (not input mode).
        if (
          hasNoteSelection &&
          isScoreEditorFocused() &&
          !typing &&
          inputUi.interactionMode !== "input" &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          (event.key === "ArrowUp" || event.key === "ArrowDown")
        ) {
          const noteIds = deriveFullScoreCommandTarget(
            interaction.selection
          ).noteIds.map(String);
          const changes = buildRepitchChangesFromSemitoneDelta({
            noteIds,
            pitchesByNoteId: pitchesBySelectedNoteIds(),
            semitones: event.key === "ArrowUp" ? 1 : -1,
          });
          if (changes) {
            useMusicStore.getState().repitchFullScoreSelection(changes);
            event.preventDefault();
            event.stopPropagation();
            return;
          }
        }

        // Duration digits with selection outside input mode (select-mode match gap).
        if (
          hasNoteSelection &&
          isScoreEditorFocused() &&
          !typing &&
          inputUi.interactionMode !== "input" &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          const notation = DURATION_KEY_MAP[event.key];
          if (notation) {
            const base = notationDurationToFullScoreBase(notation);
            if (base) {
              const chordPolicy =
                interaction.selection.mode === "chord"
                  ? "wholeChord"
                  : "selectedNotes";
              useMusicStore
                .getState()
                .setFullScoreSelectionDuration({ base, dots: 0 }, chordPolicy);
              event.preventDefault();
              event.stopPropagation();
              return;
            }
          }
        }
      }

      const mode =
        layoutMode !== "part" && inputUi.interactionMode === "input"
          ? "noteInput"
          : layoutMode !== "part" && hasNoteSelection
            ? "select"
            : useMusicStore.getState().scoreEditMode;
      const match = matchScoreShortcut(event, mode);
      if (!match) return;

      const scorePriority =
        isScoreEditorFocused() ||
        event.key === "Escape" ||
        match.action === "noteInputMode" ||
        match.action === "undo" ||
        match.action === "redo";

      if (!scorePriority) return;

      if (executeScoreShortcut(match, { textOrInspectorFocused: typing })) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}
