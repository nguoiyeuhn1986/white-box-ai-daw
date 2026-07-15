"use client";

import { useEffect } from "react";
import { isScoreEditorFocused, isTypingTarget, shouldHandleScoreEditorShortcut } from "@/lib/scoreEditorFocus";
import { matchScoreShortcut, toggleInsertMode } from "@/lib/scoreEditorShortcuts";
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
} from "@/lib/fullScoreInteraction";
import {
  accumulateFullScoreChordPitch,
  enterFullScoreInputMode,
  exitFullScoreInputMode,
  getFullScoreInputUiSnapshot,
  isFullScoreInputAllowedShortcut,
  parseFullScorePitchEntryKey,
  setFullScoreInputDuration,
  setFullScoreInputDurationFromNotation,
  setFullScoreInputEntryMode,
  shouldBlockFullScoreInputShortcut,
} from "@/lib/fullScoreInput";
import { asVoiceId } from "@/types/orchestralScore";
import { getScoreEditorViewSnapshot } from "@/lib/scoreEditorViewStore";
import { useMusicStore } from "@/store/useMusicStore";

function executeScoreShortcut(action: ReturnType<typeof matchScoreShortcut>): boolean {
  if (!action) return false;

  const layoutMode = getScoreEditorViewSnapshot().layoutMode;

  // Full Score: limited input mode allows a small shortcut allowlist; else reject.
  if (layoutMode !== "part") {
    const inputUi = getFullScoreInputUiSnapshot();
    if (
      inputUi.interactionMode === "input" &&
      isFullScoreInputAllowedShortcut(action.action)
    ) {
      // Handled below in Full Score branch — do not fall through to Part store.
    } else if (isFullScoreBlockedScoreShortcutAction(action.action)) {
      const kind = classifyFullScoreShortcutMutation(action.action) ?? "other";
      signalFullScoreReadOnlyMutation(kind);
      return true;
    } else {
      return false;
    }

    if (action.action === "selectMode" || action.action === "noteInputMode") {
      if (action.action === "selectMode") {
        exitFullScoreInputMode();
        return true;
      }
      const caret = getFullScoreInteractionSnapshot().caret;
      const voiceId = inputUi.session.active
        ? inputUi.session.voiceId
        : asVoiceId("voice-1");
      enterFullScoreInputMode({ caret, voiceId, mode: "note" });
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

      // Full Score pitch / chord keys — only when limited input mode is live.
      if (layoutMode !== "part") {
        const blocked = shouldBlockFullScoreInputShortcut({
          fullScoreActive: true,
          interactionMode: inputUi.interactionMode,
          scoreEditorFocused: isScoreEditorFocused(),
          sessionValid: inputUi.session.active,
          textOrInspectorFocused: isTypingTarget(event.target),
        });
        if (!blocked && !event.ctrlKey && !event.metaKey && !event.altKey) {
          if (event.key.toLowerCase() === "c" && event.key.length === 1) {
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
            if (inputUi.session.mode === "chord") {
              accumulateFullScoreChordPitch(pitch);
            } else {
              useMusicStore.getState().insertFullScoreNoteFromInput(pitch);
            }
            event.preventDefault();
            event.stopPropagation();
            return;
          }
        }
      }

      const mode =
        layoutMode !== "part" && inputUi.interactionMode === "input"
          ? "noteInput"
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

      if (executeScoreShortcut(match)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}
