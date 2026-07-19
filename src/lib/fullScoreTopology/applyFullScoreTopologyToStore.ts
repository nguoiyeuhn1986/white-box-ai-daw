/**
 * Phase 3H.2–3H.8 — Apply instrument topology commands to music store.
 *
 * Domain handlers stay pure. This layer bridges:
 * snapshot → EditTransaction → history → setScoreState + Current Part fallback.
 */

import { pickFallbackVisibleInstrument } from "@/lib/instrumentRegistry/projectPartInstruments";
import {
  asEditRevision,
  createStorePushHistoryAdapter,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  createTopologyCommandTransaction,
  runFullScoreTopologyTransaction,
} from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import {
  ADD_AUXILIARY_STAFF_V1,
  ADD_INSTRUMENT_CHANGE_V1,
  ADD_INSTRUMENT_V1,
  CREATE_CONDENSING_GROUP_V1,
  CREATE_CUE_DIRECTIVE_V1,
  CREATE_DIVISI_STRUCTURE_V1,
  CREATE_PART_DEFINITION_V1,
  CREATE_PERCUSSION_MAP_V1,
  CREATE_SECTION_MODE_SPAN_V1,
  REMOVE_AUXILIARY_STAFF_V1,
  REMOVE_CONDENSING_GROUP_V1,
  REMOVE_CUE_DIRECTIVE_V1,
  REMOVE_DIVISI_STRUCTURE_V1,
  REMOVE_INSTRUMENT_CHANGE_V1,
  REMOVE_INSTRUMENT_V1,
  REMOVE_PART_DEFINITION_V1,
  REMOVE_PERCUSSION_MAP_V1,
  REMOVE_SECTION_MODE_SPAN_V1,
  REORDER_FAMILY_V1,
  REORDER_INSTRUMENT_V1,
  RETURN_TO_UNISON_V1,
  SET_DIVISI_ASSIGNMENT_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
  SET_INSTRUMENT_VISIBILITY_V1,
  SET_PERCUSSION_NOTEHEAD_V1,
  SET_PERCUSSION_SOUND_V1,
  SET_STAFF_CLEF_POLICY_V1,
  SET_STAFF_TYPE_V1,
  TOPOLOGY_COMMAND_VERSION,
  UPDATE_CONDENSING_GROUP_V1,
  UPDATE_CUE_DIRECTIVE_V1,
  UPDATE_DIVISI_STRUCTURE_V1,
  UPDATE_INSTRUMENT_CHANGE_V1,
  UPDATE_PART_DEFINITION_V1,
  UPDATE_PERCUSSION_MAP_V1,
  UPDATE_SECTION_MODE_SPAN_V1,
  isActivePartRetained,
  pickFallbackVisiblePart,
  legacyKeyForDescriptor,
  type TopologyCommandPayloadV1,
  type TopologyCommandType,
  type AddAuxiliaryStaffPayloadV1,
  type AddInstrumentChangePayloadV1,
  type AddInstrumentPayloadV1,
  type CreateCondensingGroupPayloadV1,
  type CreateCueDirectivePayloadV1,
  type CreateDivisiStructurePayloadV1,
  type CreatePartDefinitionPayloadV1,
  type CreatePercussionMapPayloadV1,
  type CreateSectionModeSpanPayloadV1,
  type RemoveAuxiliaryStaffPayloadV1,
  type RemoveCondensingGroupPayloadV1,
  type RemoveCueDirectivePayloadV1,
  type RemoveDivisiStructurePayloadV1,
  type RemoveInstrumentChangePayloadV1,
  type RemoveInstrumentPayloadV1,
  type RemovePartDefinitionPayloadV1,
  type RemovePercussionMapPayloadV1,
  type RemoveSectionModeSpanPayloadV1,
  type ReorderFamilyPayloadV1,
  type ReorderInstrumentPayloadV1,
  type ReturnToUnisonPayloadV1,
  type SetDivisiAssignmentPayloadV1,
  type SetInstrumentDoublingPayloadV1,
  type SetInstrumentTranspositionPolicyPayloadV1,
  type SetInstrumentVisibilityPayloadV1,
  type SetPercussionNoteheadPayloadV1,
  type SetPercussionSoundPayloadV1,
  type SetStaffClefPolicyPayloadV1,
  type SetStaffTypePayloadV1,
  type UpdateCondensingGroupPayloadV1,
  type UpdateCueDirectivePayloadV1,
  type UpdateDivisiStructurePayloadV1,
  type UpdateInstrumentChangePayloadV1,
  type UpdatePartDefinitionPayloadV1,
  type UpdatePercussionMapPayloadV1,
  type UpdateSectionModeSpanPayloadV1,
} from "@/lib/instrumentTopology";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { TrackFamily } from "@/types/music";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";

export type CommitFullScoreTopologyResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  singleTransaction: true;
  fallbackActiveInstrumentKey?: string | null;
};

export type TopologyStoreHooks = FullScoreEditStoreHooks & {
  getActiveInstrument?: () => string | null;
  getActiveTrack?: () => string | null;
  setActivePart?: (input: {
    activeInstrument: string;
    activeTrack: TrackFamily;
  }) => void;
  /** Phase 3H.8 — clear caret/selection scoped to a removed or hidden part. */
  clearPartScopedUiState?: () => void;
};

type TopologyCommandPayload = TopologyCommandPayloadV1;

function snapshotFrom(
  hooks: TopologyStoreHooks,
  document: OrchestralScoreDocument
): NotationHistorySnapshot {
  return {
    tracks: hooks.getTracks(),
    scoreEvents: hooks.getScoreEvents(),
    timeline: document.timeline,
    scoreTopology: {
      instruments: document.instruments,
      staves: document.staves,
      groups: document.groups,
      staffTrackMappings: document.staffTrackMappings,
      divisiStructures: document.divisiStructures ?? [],
      instrumentDoublings: document.instrumentDoublings ?? [],
      instrumentChanges: document.instrumentChanges ?? [],
      cueDirectives: document.cueDirectives ?? [],
      partDefinitions: document.partDefinitions ?? [],
      condensingGroups: document.condensingGroups ?? [],
      percussionMaps: document.percussionMaps ?? [],
      instrumentTranspositionPolicies:
        document.instrumentTranspositionPolicies ?? [],
      staffClefPolicies: document.staffClefPolicies ?? [],
      staffTypePolicies: document.staffTypePolicies ?? [],
    },
    noteRouting: document.noteRouting,
    voiceRouting: document.voiceRouting,
    crossStaffPlacements: document.crossStaffPlacements,
    crossStaffBeams: document.crossStaffBeams,
    ties: document.ties,
    slurs: document.slurs,
    tuplets: document.tuplets,
    beamOverrides: document.beamOverrides,
    expressiveMarks: document.expressiveMarks,
    performanceMarks: document.performanceMarks,
  };
}

function documentFromState(
  document: OrchestralScoreDocument,
  state: CommandBusHistoryState
): OrchestralScoreDocument {
  const topology = state.scoreTopology;
  return {
    ...document,
    instruments: topology?.instruments ?? document.instruments,
    staves: topology?.staves ?? document.staves,
    groups: topology?.groups ?? document.groups,
    staffTrackMappings:
      topology?.staffTrackMappings ?? document.staffTrackMappings,
    divisiStructures:
      topology?.divisiStructures ?? document.divisiStructures ?? [],
    instrumentDoublings:
      topology?.instrumentDoublings ?? document.instrumentDoublings ?? [],
    instrumentChanges:
      topology?.instrumentChanges ?? document.instrumentChanges ?? [],
    cueDirectives: topology?.cueDirectives ?? document.cueDirectives ?? [],
    partDefinitions:
      topology?.partDefinitions ?? document.partDefinitions ?? [],
    condensingGroups:
      topology?.condensingGroups ?? document.condensingGroups ?? [],
    percussionMaps: topology?.percussionMaps ?? document.percussionMaps ?? [],
    instrumentTranspositionPolicies:
      topology?.instrumentTranspositionPolicies ??
      document.instrumentTranspositionPolicies ??
      [],
    staffClefPolicies:
      topology?.staffClefPolicies ?? document.staffClefPolicies ?? [],
    staffTypePolicies:
      topology?.staffTypePolicies ?? document.staffTypePolicies ?? [],
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting ?? document.voiceRouting,
    crossStaffPlacements:
      state.crossStaffPlacements ?? document.crossStaffPlacements,
    crossStaffBeams: state.crossStaffBeams ?? document.crossStaffBeams,
    ties: state.ties ?? document.ties,
    slurs: state.slurs ?? document.slurs,
    tuplets: state.tuplets ?? document.tuplets,
    beamOverrides: state.beamOverrides ?? document.beamOverrides,
    expressiveMarks: state.expressiveMarks ?? document.expressiveMarks,
    performanceMarks: state.performanceMarks ?? document.performanceMarks,
  };
}

function storageFamilyFromKey(key: string): TrackFamily {
  if (
    key.includes("woodwind") ||
    [
      "flute",
      "oboe",
      "clarinet",
      "bassoon",
      "piccolo",
      "english_horn",
      "bass_clarinet",
      "contrabassoon",
    ].includes(key)
  ) {
    return "woodwinds";
  }
  if (
    ["horn", "trumpet", "trombone", "tuba", "bass_trombone"].some((k) =>
      key.startsWith(k)
    )
  ) {
    return "brass";
  }
  if (
    [
      "timpani",
      "cymbal",
      "snare",
      "bass_drum",
      "triangle",
      "tubular_bells",
      "percussion",
    ].includes(key)
  ) {
    return "percussion";
  }
  return "strings";
}

function applyActivePartFallback(
  hooks: TopologyStoreHooks,
  document: OrchestralScoreDocument,
  previousActive: string | null | undefined
): string | null {
  if (!previousActive || !hooks.setActivePart) return null;

  if (
    isActivePartRetained({
      document,
      activeInstrumentKey: previousActive,
    })
  ) {
    return null;
  }

  const previousInstrument = document.instruments.find(
    (i) =>
      String(i.id) === previousActive ||
      i.templateKey === previousActive ||
      i.legacyTrackId === previousActive ||
      resolveCanonicalInstrumentId(i.templateKey) ===
        resolveCanonicalInstrumentId(previousActive)
  );

  const fallbackPart = pickFallbackVisiblePart({
    document,
    preferredStorageFamily: storageFamilyFromKey(
      resolveCanonicalInstrumentId(previousActive)
    ),
    previousScoreOrder: previousInstrument?.scoreOrder,
    excludeInstrumentKeys: [previousActive],
  });

  const fallbackKey = fallbackPart
    ? legacyKeyForDescriptor(document, fallbackPart)
    : pickFallbackVisibleInstrument(document, {
        preferredStorageFamily: storageFamilyFromKey(
          resolveCanonicalInstrumentId(previousActive)
        ),
        previousScoreOrder: previousInstrument?.scoreOrder,
      });

  // Never reinsert the hidden/removed active instrument.
  if (
    resolveCanonicalInstrumentId(fallbackKey) ===
    resolveCanonicalInstrumentId(previousActive)
  ) {
    return null;
  }

  hooks.clearPartScopedUiState?.();
  hooks.setActivePart({
    activeInstrument: fallbackKey,
    activeTrack: storageFamilyFromKey(fallbackKey),
  });
  return fallbackKey;
}


function collectTopologyScopeMeasureIds(
  document: OrchestralScoreDocument,
  payload: TopologyCommandPayload
): string[] {
  const ids = new Set<string>();
  for (const measure of document.timeline?.measures ?? []) {
    ids.add(String(measure.id));
  }
  for (const change of document.instrumentChanges ?? []) {
    ids.add(String(change.measureId));
  }
  for (const structure of document.divisiStructures ?? []) {
    const start = structure.start.measureId;
    const end = structure.end?.measureId;
    if (start) ids.add(String(start));
    if (end) ids.add(String(end));
  }
  const record = payload as Record<string, unknown>;
  if (record.measureId) ids.add(String(record.measureId));
  return [...ids];
}

function runTopologyCommand(input: {
  hooks: TopologyStoreHooks;
  type: TopologyCommandType;
  payload: TopologyCommandPayload;
}): CommitFullScoreTopologyResult {
  const document = input.hooks.getDocument();
  if (!document) {
    return {
      status: "rejected",
      diagnostics: [{ code: "TOPOLOGY_NO_DOCUMENT", message: "No document" }],
      singleTransaction: true,
    };
  }

  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const previousActive =
    input.hooks.getActiveInstrument?.() ??
    input.hooks.getActiveTrack?.() ??
    null;

  const execution = runFullScoreTopologyTransaction({
    snapshot: snapshotFrom(input.hooks, document),
    scoreDocument: {
      instruments: document.instruments,
      staves: document.staves,
      groups: document.groups,
      staffTrackMappings: document.staffTrackMappings,
      divisiStructures: document.divisiStructures ?? [],
      instrumentDoublings: document.instrumentDoublings ?? [],
      instrumentChanges: document.instrumentChanges ?? [],
      cueDirectives: document.cueDirectives ?? [],
      partDefinitions: document.partDefinitions ?? [],
      condensingGroups: document.condensingGroups ?? [],
      percussionMaps: document.percussionMaps ?? [],
      instrumentTranspositionPolicies:
        document.instrumentTranspositionPolicies ?? [],
      staffClefPolicies: document.staffClefPolicies ?? [],
      staffTypePolicies: document.staffTypePolicies ?? [],
    },
    transaction: createTopologyCommandTransaction({
      type: input.type,
      version: TOPOLOGY_COMMAND_VERSION,
      payload: input.payload,
      revision,
    }),
    historyAdapter: createStorePushHistoryAdapter({
      captureBeforeMutation: () => input.hooks.pushHistory(),
    }),
    activeInstrumentId: previousActive
      ? (previousActive as never)
      : undefined,
    availableInstrumentIds: document.instruments.map((i) => i.id),
    availableMeasureIds: collectTopologyScopeMeasureIds(
      document,
      input.payload
    ),
    currentRevision: revision,
  });

  if (execution.status !== "applied") {
    return {
      status: "rejected",
      diagnostics: execution.diagnostics.map((d) => ({
        code: String(d.code),
        message: d.message ?? "",
      })),
      singleTransaction: true,
    };
  }

  const nextDocument = documentFromState(document, execution.state);
  input.hooks.setScoreState({
    tracks: execution.state.tracks,
    orchestralDocument: nextDocument,
    scoreEvents: execution.state.scoreEvents,
  });
  input.hooks.runValidation();

  const fallback = applyActivePartFallback(
    input.hooks,
    nextDocument,
    previousActive
  );

  return {
    status: "applied",
    diagnostics: [],
    singleTransaction: true,
    fallbackActiveInstrumentKey: fallback,
  };
}

export function commitAddInstrumentToStore(input: {
  hooks: TopologyStoreHooks;
  payload: AddInstrumentPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: ADD_INSTRUMENT_V1,
    payload: input.payload,
  });
}

export function commitRemoveInstrumentToStore(input: {
  hooks: TopologyStoreHooks;
  payload: RemoveInstrumentPayloadV1;
  options?: { confirmDestructive?: boolean };
}): CommitFullScoreTopologyResult {
  if (
    input.payload.contentPolicy === "deleteContents" &&
    !input.options?.confirmDestructive
  ) {
    return {
      status: "rejected",
      diagnostics: [
        {
          code: "TOPOLOGY_DELETE_CONFIRMATION_REQUIRED",
          message:
            "Destructive instrument removal requires explicit confirmation",
        },
      ],
      singleTransaction: true,
    };
  }
  return runTopologyCommand({
    hooks: input.hooks,
    type: REMOVE_INSTRUMENT_V1,
    payload: input.payload,
  });
}

export function commitReorderInstrumentToStore(input: {
  hooks: TopologyStoreHooks;
  payload: ReorderInstrumentPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: REORDER_INSTRUMENT_V1,
    payload: input.payload,
  });
}

export function commitReorderFamilyToStore(input: {
  hooks: TopologyStoreHooks;
  payload: ReorderFamilyPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: REORDER_FAMILY_V1,
    payload: input.payload,
  });
}

export function commitAddAuxiliaryStaffToStore(input: {
  hooks: TopologyStoreHooks;
  payload: AddAuxiliaryStaffPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: ADD_AUXILIARY_STAFF_V1,
    payload: input.payload,
  });
}

export function commitRemoveAuxiliaryStaffToStore(input: {
  hooks: TopologyStoreHooks;
  payload: RemoveAuxiliaryStaffPayloadV1;
  options?: { confirmDestructive?: boolean };
}): CommitFullScoreTopologyResult {
  if (
    input.payload.contentPolicy === "deleteContents" &&
    !input.options?.confirmDestructive
  ) {
    return {
      status: "rejected",
      diagnostics: [
        {
          code: "TOPOLOGY_DELETE_CONFIRMATION_REQUIRED",
          message:
            "Destructive auxiliary-staff removal requires explicit confirmation",
        },
      ],
      singleTransaction: true,
    };
  }
  return runTopologyCommand({
    hooks: input.hooks,
    type: REMOVE_AUXILIARY_STAFF_V1,
    payload: input.payload,
  });
}

export function commitCreateDivisiStructureToStore(input: {
  hooks: TopologyStoreHooks;
  payload: CreateDivisiStructurePayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: CREATE_DIVISI_STRUCTURE_V1,
    payload: input.payload,
  });
}

export function commitUpdateDivisiStructureToStore(input: {
  hooks: TopologyStoreHooks;
  payload: UpdateDivisiStructurePayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: UPDATE_DIVISI_STRUCTURE_V1,
    payload: input.payload,
  });
}

export function commitReturnToUnisonToStore(input: {
  hooks: TopologyStoreHooks;
  payload: ReturnToUnisonPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: RETURN_TO_UNISON_V1,
    payload: input.payload,
  });
}

export function commitRemoveDivisiStructureToStore(input: {
  hooks: TopologyStoreHooks;
  payload: RemoveDivisiStructurePayloadV1;
  options?: { confirmDestructive?: boolean };
}): CommitFullScoreTopologyResult {
  if (
    input.payload.contentPolicy === "deleteContents" &&
    !input.options?.confirmDestructive
  ) {
    return {
      status: "rejected",
      diagnostics: [
        {
          code: "TOPOLOGY_DELETE_CONFIRMATION_REQUIRED",
          message:
            "Destructive divisi removal requires explicit confirmation",
        },
      ],
      singleTransaction: true,
    };
  }
  return runTopologyCommand({
    hooks: input.hooks,
    type: REMOVE_DIVISI_STRUCTURE_V1,
    payload: input.payload,
  });
}

export function commitSetInstrumentDoublingToStore(input: {
  hooks: TopologyStoreHooks;
  payload: SetInstrumentDoublingPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: SET_INSTRUMENT_DOUBLING_V1,
    payload: input.payload,
  });
}

export function commitAddInstrumentChangeToStore(input: {
  hooks: TopologyStoreHooks;
  payload: AddInstrumentChangePayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: ADD_INSTRUMENT_CHANGE_V1,
    payload: input.payload,
  });
}

export function commitUpdateInstrumentChangeToStore(input: {
  hooks: TopologyStoreHooks;
  payload: UpdateInstrumentChangePayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: UPDATE_INSTRUMENT_CHANGE_V1,
    payload: input.payload,
  });
}

export function commitRemoveInstrumentChangeToStore(input: {
  hooks: TopologyStoreHooks;
  payload: RemoveInstrumentChangePayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: REMOVE_INSTRUMENT_CHANGE_V1,
    payload: input.payload,
  });
}

export function commitSetStaffClefPolicyToStore(input: {
  hooks: TopologyStoreHooks;
  payload: SetStaffClefPolicyPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: SET_STAFF_CLEF_POLICY_V1,
    payload: input.payload,
  });
}

export function commitSetStaffTypeToStore(input: {
  hooks: TopologyStoreHooks;
  payload: SetStaffTypePayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: SET_STAFF_TYPE_V1,
    payload: input.payload,
  });
}

export function commitSetInstrumentTranspositionPolicyToStore(input: {
  hooks: TopologyStoreHooks;
  payload: SetInstrumentTranspositionPolicyPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
    payload: input.payload,
  });
}

export function commitSetInstrumentVisibilityToStore(input: {
  hooks: TopologyStoreHooks;
  payload: SetInstrumentVisibilityPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: SET_INSTRUMENT_VISIBILITY_V1,
    payload: input.payload,
  });
}

/** Phase 4.9 — orchestral semantics ViaStore commits (exact command types). */

export function commitCreateSectionModeSpanToStore(input: {
  hooks: TopologyStoreHooks;
  payload: CreateSectionModeSpanPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: CREATE_SECTION_MODE_SPAN_V1,
    payload: input.payload,
  });
}

export function commitUpdateSectionModeSpanToStore(input: {
  hooks: TopologyStoreHooks;
  payload: UpdateSectionModeSpanPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: UPDATE_SECTION_MODE_SPAN_V1,
    payload: input.payload,
  });
}

export function commitRemoveSectionModeSpanToStore(input: {
  hooks: TopologyStoreHooks;
  payload: RemoveSectionModeSpanPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: REMOVE_SECTION_MODE_SPAN_V1,
    payload: input.payload,
  });
}

export function commitSetDivisiAssignmentToStore(input: {
  hooks: TopologyStoreHooks;
  payload: SetDivisiAssignmentPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: SET_DIVISI_ASSIGNMENT_V1,
    payload: input.payload,
  });
}

export function commitCreateCueDirectiveToStore(input: {
  hooks: TopologyStoreHooks;
  payload: CreateCueDirectivePayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: CREATE_CUE_DIRECTIVE_V1,
    payload: input.payload,
  });
}

export function commitUpdateCueDirectiveToStore(input: {
  hooks: TopologyStoreHooks;
  payload: UpdateCueDirectivePayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: UPDATE_CUE_DIRECTIVE_V1,
    payload: input.payload,
  });
}

export function commitRemoveCueDirectiveToStore(input: {
  hooks: TopologyStoreHooks;
  payload: RemoveCueDirectivePayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: REMOVE_CUE_DIRECTIVE_V1,
    payload: input.payload,
  });
}

export function commitCreatePartDefinitionToStore(input: {
  hooks: TopologyStoreHooks;
  payload: CreatePartDefinitionPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: CREATE_PART_DEFINITION_V1,
    payload: input.payload,
  });
}

export function commitUpdatePartDefinitionToStore(input: {
  hooks: TopologyStoreHooks;
  payload: UpdatePartDefinitionPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: UPDATE_PART_DEFINITION_V1,
    payload: input.payload,
  });
}

export function commitRemovePartDefinitionToStore(input: {
  hooks: TopologyStoreHooks;
  payload: RemovePartDefinitionPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: REMOVE_PART_DEFINITION_V1,
    payload: input.payload,
  });
}

export function commitCreateCondensingGroupToStore(input: {
  hooks: TopologyStoreHooks;
  payload: CreateCondensingGroupPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: CREATE_CONDENSING_GROUP_V1,
    payload: input.payload,
  });
}

export function commitUpdateCondensingGroupToStore(input: {
  hooks: TopologyStoreHooks;
  payload: UpdateCondensingGroupPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: UPDATE_CONDENSING_GROUP_V1,
    payload: input.payload,
  });
}

export function commitRemoveCondensingGroupToStore(input: {
  hooks: TopologyStoreHooks;
  payload: RemoveCondensingGroupPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: REMOVE_CONDENSING_GROUP_V1,
    payload: input.payload,
  });
}

export function commitCreatePercussionMapToStore(input: {
  hooks: TopologyStoreHooks;
  payload: CreatePercussionMapPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: CREATE_PERCUSSION_MAP_V1,
    payload: input.payload,
  });
}

export function commitUpdatePercussionMapToStore(input: {
  hooks: TopologyStoreHooks;
  payload: UpdatePercussionMapPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: UPDATE_PERCUSSION_MAP_V1,
    payload: input.payload,
  });
}

export function commitRemovePercussionMapToStore(input: {
  hooks: TopologyStoreHooks;
  payload: RemovePercussionMapPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: REMOVE_PERCUSSION_MAP_V1,
    payload: input.payload,
  });
}

export function commitSetPercussionSoundToStore(input: {
  hooks: TopologyStoreHooks;
  payload: SetPercussionSoundPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: SET_PERCUSSION_SOUND_V1,
    payload: input.payload,
  });
}

export function commitSetPercussionNoteheadToStore(input: {
  hooks: TopologyStoreHooks;
  payload: SetPercussionNoteheadPayloadV1;
}): CommitFullScoreTopologyResult {
  return runTopologyCommand({
    hooks: input.hooks,
    type: SET_PERCUSSION_NOTEHEAD_V1,
    payload: input.payload,
  });
}
