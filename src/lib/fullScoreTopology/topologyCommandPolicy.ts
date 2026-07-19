/**
 * Phase 3H.9 / 4.9 — Enable/disable Full Score topology commands.
 * Current Part does not mutate topology / orchestral catalogs; Full Score only.
 */

import type { CanonicalInstrumentId } from "@/lib/instrumentTopology";
import type { InstrumentId, StaffId } from "@/types/orchestralScore";

export type FullScoreTopologyCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
  requiresDestructiveConfirmation?: boolean;
};

export type FullScoreTopologyCommandAvailability = {
  addInstrument: FullScoreTopologyCommandState;
  removeInstrument: FullScoreTopologyCommandState;
  reorderInstrument: FullScoreTopologyCommandState;
  reorderFamily: FullScoreTopologyCommandState;
  addAuxiliaryStaff: FullScoreTopologyCommandState;
  removeAuxiliaryStaff: FullScoreTopologyCommandState;
  createDivisi: FullScoreTopologyCommandState;
  returnToUnison: FullScoreTopologyCommandState;
  setDoubling: FullScoreTopologyCommandState;
  addInstrumentChange: FullScoreTopologyCommandState;
  setClefPolicy: FullScoreTopologyCommandState;
  setStaffType: FullScoreTopologyCommandState;
  setTranspositionPolicy: FullScoreTopologyCommandState;
  toggleVisibility: FullScoreTopologyCommandState;
  createSectionModeSpan: FullScoreTopologyCommandState;
  createCueDirective: FullScoreTopologyCommandState;
  createPartDefinition: FullScoreTopologyCommandState;
  createCondensingGroup: FullScoreTopologyCommandState;
  createPercussionMap: FullScoreTopologyCommandState;
  setPercussionSound: FullScoreTopologyCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  activeInstrumentId: string | null;
  activeStaffId: string | null;
};

function disabled(
  tooltip: string,
  reason: string,
  extra?: Partial<FullScoreTopologyCommandState>
): FullScoreTopologyCommandState {
  return { enabled: false, tooltip, disabledReason: reason, ...extra };
}

function enabled(
  tooltip: string,
  extra?: Partial<FullScoreTopologyCommandState>
): FullScoreTopologyCommandState {
  return { enabled: true, tooltip, ...extra };
}

function allDisabled(
  reason: string,
  tips: Record<string, string>
): FullScoreTopologyCommandAvailability {
  return {
    addInstrument: disabled(tips.add, reason),
    removeInstrument: disabled(tips.remove, reason),
    reorderInstrument: disabled(tips.reorder, reason),
    reorderFamily: disabled(tips.reorderFamily, reason),
    addAuxiliaryStaff: disabled(tips.addAux, reason),
    removeAuxiliaryStaff: disabled(tips.removeAux, reason),
    createDivisi: disabled(tips.divisi, reason),
    returnToUnison: disabled(tips.unison, reason),
    setDoubling: disabled(tips.doubling, reason),
    addInstrumentChange: disabled(tips.change, reason),
    setClefPolicy: disabled(tips.clef, reason),
    setStaffType: disabled(tips.staffType, reason),
    setTranspositionPolicy: disabled(tips.transposition, reason),
    toggleVisibility: disabled(tips.visibility, reason),
    createSectionModeSpan: disabled(tips.section, reason),
    createCueDirective: disabled(tips.cue, reason),
    createPartDefinition: disabled(tips.part, reason),
    createCondensingGroup: disabled(tips.condensing, reason),
    createPercussionMap: disabled(tips.percMap, reason),
    setPercussionSound: disabled(tips.percSound, reason),
    anyEnabled: false,
    shortcutsEnabled: false,
    activeInstrumentId: null,
    activeStaffId: null,
  };
}

export function resolveFullScoreTopologyCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  activeInstrumentId?: InstrumentId | string | null;
  activeStaffId?: StaffId | string | null;
  hasProjectInstruments?: boolean;
  activeInstrumentHasContent?: boolean;
  activeAuxiliaryStaffHasContent?: boolean;
  canAddAuxiliaryStaff?: boolean;
  canCreateDivisi?: boolean;
  hasOpenDivisi?: boolean;
  canConfigureDoubling?: boolean;
}): FullScoreTopologyCommandAvailability {
  const tips = {
    add: "Add instrument",
    remove: "Remove instrument",
    reorder: "Reorder instrument",
    reorderFamily: "Reorder family",
    addAux: "Add auxiliary staff",
    removeAux: "Remove auxiliary staff",
    divisi: "Create divisi",
    unison: "Return to unison",
    doubling: "Configure doubling",
    change: "Add instrument change",
    clef: "Set staff clef policy",
    staffType: "Set staff type",
    transposition: "Set transposition policy",
    visibility: "Toggle instrument visibility",
    section: "Create section/divisi span",
    cue: "Create cue directive",
    part: "Create part definition",
    condensing: "Create condensing group",
    percMap: "Create percussion map",
    percSound: "Set percussion sound",
  } as const;

  if (input.layoutMode !== "full") {
    return allDisabled("Full Score topology editing only", tips);
  }

  if (input.textOrInspectorFocused) {
    return allDisabled("Editor text field focused", tips);
  }

  const instrumentId = input.activeInstrumentId
    ? String(input.activeInstrumentId)
    : null;
  const staffId = input.activeStaffId ? String(input.activeStaffId) : null;
  const hasInstruments = input.hasProjectInstruments !== false;

  const addInstrument = enabled(tips.add);
  const removeInstrument = !instrumentId
    ? disabled(tips.remove, "No active instrument")
    : enabled(tips.remove, {
        requiresDestructiveConfirmation: Boolean(
          input.activeInstrumentHasContent
        ),
      });
  const reorderInstrument = instrumentId
    ? enabled(tips.reorder)
    : disabled(tips.reorder, "No active instrument");
  const reorderFamily = hasInstruments
    ? enabled(tips.reorderFamily)
    : disabled(tips.reorderFamily, "No instruments");
  const addAuxiliaryStaff =
    instrumentId && input.canAddAuxiliaryStaff
      ? enabled(tips.addAux)
      : disabled(
          tips.addAux,
          instrumentId ? "Auxiliary staff unsupported" : "No active instrument"
        );
  const removeAuxiliaryStaff = staffId
    ? enabled(tips.removeAux, {
        requiresDestructiveConfirmation: Boolean(
          input.activeAuxiliaryStaffHasContent
        ),
      })
    : disabled(tips.removeAux, "No active staff");
  const createDivisi =
    instrumentId && staffId && input.canCreateDivisi
      ? enabled(tips.divisi)
      : disabled(tips.divisi, "Divisi unavailable");
  const returnToUnison = input.hasOpenDivisi
    ? enabled(tips.unison)
    : disabled(tips.unison, "No open divisi");
  const setDoubling =
    instrumentId && input.canConfigureDoubling !== false
      ? enabled(tips.doubling)
      : disabled(tips.doubling, "No active instrument");
  const addInstrumentChange = instrumentId
    ? enabled(tips.change)
    : disabled(tips.change, "No active instrument");
  const setClefPolicy = staffId
    ? enabled(tips.clef)
    : disabled(tips.clef, "No active staff");
  const setStaffType = staffId
    ? enabled(tips.staffType)
    : disabled(tips.staffType, "No active staff");
  const setTranspositionPolicy = instrumentId
    ? enabled(tips.transposition)
    : disabled(tips.transposition, "No active instrument");
  const toggleVisibility = instrumentId
    ? enabled(tips.visibility)
    : disabled(tips.visibility, "No active instrument");

  const createSectionModeSpan =
    instrumentId && staffId
      ? enabled(tips.section)
      : disabled(tips.section, "No active instrument/staff");
  const createCueDirective =
    instrumentId && staffId
      ? enabled(tips.cue)
      : disabled(tips.cue, "No active instrument/staff");
  const createPartDefinition = hasInstruments
    ? enabled(tips.part)
    : disabled(tips.part, "No instruments");
  const createCondensingGroup = hasInstruments
    ? enabled(tips.condensing)
    : disabled(tips.condensing, "No instruments");
  const createPercussionMap = instrumentId
    ? enabled(tips.percMap)
    : disabled(tips.percMap, "No active instrument");
  const setPercussionSound = instrumentId
    ? enabled(tips.percSound)
    : disabled(tips.percSound, "No active instrument");

  const states = [
    addInstrument,
    removeInstrument,
    reorderInstrument,
    reorderFamily,
    addAuxiliaryStaff,
    removeAuxiliaryStaff,
    createDivisi,
    returnToUnison,
    setDoubling,
    addInstrumentChange,
    setClefPolicy,
    setStaffType,
    setTranspositionPolicy,
    toggleVisibility,
    createSectionModeSpan,
    createCueDirective,
    createPartDefinition,
    createCondensingGroup,
    createPercussionMap,
    setPercussionSound,
  ];

  return {
    addInstrument,
    removeInstrument,
    reorderInstrument,
    reorderFamily,
    addAuxiliaryStaff,
    removeAuxiliaryStaff,
    createDivisi,
    returnToUnison,
    setDoubling,
    addInstrumentChange,
    setClefPolicy,
    setStaffType,
    setTranspositionPolicy,
    toggleVisibility,
    createSectionModeSpan,
    createCueDirective,
    createPartDefinition,
    createCondensingGroup,
    createPercussionMap,
    setPercussionSound,
    anyEnabled: states.some((s) => s.enabled),
    shortcutsEnabled:
      Boolean(input.scoreEditorFocused) && !input.textOrInspectorFocused,
    activeInstrumentId: instrumentId,
    activeStaffId: staffId,
  };
}

/** Registry id helper for UI add-instrument pickers. */
export type TopologyAddInstrumentRequest = {
  registryInstrumentId: CanonicalInstrumentId;
  visible: boolean;
};
