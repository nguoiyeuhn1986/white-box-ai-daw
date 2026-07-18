/**
 * Phase 3I.9 — Compact score-event command catalog for menus / palette.
 * Labels only — execution goes through store → commit*ToStore.
 */

import { SCORE_EVENT_COMMAND_TYPES } from "@/lib/scoreEventEditing/commands";

export type ScoreEventUiActionId =
  | "setTimeSignature"
  | "setKeySignature"
  | "setTempoMark"
  | "addClefChange"
  | "addRehearsalMark"
  | "setBarNumberPolicy"
  | "addNavigationMark"
  | "addScoreAnnotation"
  | "setStaffMeterContext";

export type ScoreEventUiCommandDescriptor = {
  id: ScoreEventUiActionId;
  label: string;
  commandType: (typeof SCORE_EVENT_COMMAND_TYPES)[number];
};

export function listFullScoreScoreEventCommands(): readonly ScoreEventUiCommandDescriptor[] {
  return Object.freeze([
    {
      id: "setTimeSignature",
      label: "Time signature",
      commandType: "SET_TIME_SIGNATURE_V1",
    },
    {
      id: "setKeySignature",
      label: "Key / tonality",
      commandType: "SET_KEY_SIGNATURE_V1",
    },
    {
      id: "setTempoMark",
      label: "Tempo",
      commandType: "SET_TEMPO_MARK_V1",
    },
    {
      id: "addClefChange",
      label: "Clef change",
      commandType: "ADD_CLEF_CHANGE_V1",
    },
    {
      id: "addRehearsalMark",
      label: "Rehearsal mark",
      commandType: "ADD_REHEARSAL_MARK_V1",
    },
    {
      id: "setBarNumberPolicy",
      label: "Bar-number policy",
      commandType: "SET_BAR_NUMBER_POLICY_V1",
    },
    {
      id: "addNavigationMark",
      label: "Navigation mark",
      commandType: "ADD_NAVIGATION_MARK_V1",
    },
    {
      id: "addScoreAnnotation",
      label: "Score annotation",
      commandType: "ADD_SCORE_ANNOTATION_V1",
    },
    {
      id: "setStaffMeterContext",
      label: "Staff meter context",
      commandType: "SET_STAFF_METER_CONTEXTS_V1",
    },
  ]);
}
