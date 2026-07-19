/**
 * Phase 3H.9 / 4.9 — Compact topology command catalog for menus / palette.
 * Labels only — execution goes through store → commit*ToStore.
 */

export type TopologyUiActionId =
  | "addInstrument"
  | "removeInstrument"
  | "reorderInstrument"
  | "reorderFamily"
  | "addAuxiliaryStaff"
  | "removeAuxiliaryStaff"
  | "createDivisi"
  | "returnToUnison"
  | "setDoubling"
  | "addInstrumentChange"
  | "setClefPolicy"
  | "setStaffType"
  | "setTranspositionPolicy"
  | "toggleVisibility"
  | "createSectionModeSpan"
  | "createCueDirective"
  | "createPartDefinition"
  | "createCondensingGroup"
  | "createPercussionMap"
  | "setPercussionSound";

export type TopologyUiCommandDescriptor = {
  id: TopologyUiActionId;
  label: string;
  shortcutHint?: string;
  commandType: string;
};

export function listFullScoreTopologyCommands(): readonly TopologyUiCommandDescriptor[] {
  return Object.freeze([
    {
      id: "addInstrument",
      label: "Add instrument",
      commandType: "ADD_INSTRUMENT_V1",
    },
    {
      id: "removeInstrument",
      label: "Remove instrument",
      commandType: "REMOVE_INSTRUMENT_V1",
    },
    {
      id: "reorderInstrument",
      label: "Reorder instrument",
      commandType: "REORDER_INSTRUMENT_V1",
    },
    {
      id: "reorderFamily",
      label: "Reorder family",
      commandType: "REORDER_FAMILY_V1",
    },
    {
      id: "addAuxiliaryStaff",
      label: "Add auxiliary staff",
      commandType: "ADD_AUXILIARY_STAFF_V1",
    },
    {
      id: "removeAuxiliaryStaff",
      label: "Remove auxiliary staff",
      commandType: "REMOVE_AUXILIARY_STAFF_V1",
    },
    {
      id: "createDivisi",
      label: "Create divisi",
      commandType: "CREATE_DIVISI_STRUCTURE_V1",
    },
    {
      id: "returnToUnison",
      label: "Return to unison",
      commandType: "RETURN_TO_UNISON_V1",
    },
    {
      id: "setDoubling",
      label: "Configure doubling",
      commandType: "SET_INSTRUMENT_DOUBLING_V1",
    },
    {
      id: "addInstrumentChange",
      label: "Add instrument change",
      commandType: "ADD_INSTRUMENT_CHANGE_V1",
    },
    {
      id: "setClefPolicy",
      label: "Set clef policy",
      commandType: "SET_STAFF_CLEF_POLICY_V1",
    },
    {
      id: "setStaffType",
      label: "Set staff type",
      commandType: "SET_STAFF_TYPE_V1",
    },
    {
      id: "setTranspositionPolicy",
      label: "Set transposition policy",
      commandType: "SET_INSTRUMENT_TRANSPOSITION_POLICY_V1",
    },
    {
      id: "toggleVisibility",
      label: "Toggle visibility",
      commandType: "SET_INSTRUMENT_VISIBILITY_V1",
    },
    {
      id: "createSectionModeSpan",
      label: "Create section/divisi span",
      commandType: "CREATE_SECTION_MODE_SPAN_V1",
    },
    {
      id: "createCueDirective",
      label: "Create cue directive",
      commandType: "CREATE_CUE_DIRECTIVE_V1",
    },
    {
      id: "createPartDefinition",
      label: "Create part definition",
      commandType: "CREATE_PART_DEFINITION_V1",
    },
    {
      id: "createCondensingGroup",
      label: "Create condensing group",
      commandType: "CREATE_CONDENSING_GROUP_V1",
    },
    {
      id: "createPercussionMap",
      label: "Create percussion map",
      commandType: "CREATE_PERCUSSION_MAP_V1",
    },
    {
      id: "setPercussionSound",
      label: "Set percussion sound",
      commandType: "SET_PERCUSSION_SOUND_V1",
    },
  ]);
}
