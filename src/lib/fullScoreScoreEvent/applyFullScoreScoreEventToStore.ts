/**
 * Phase 3I.9 — Apply score-event commands to music store.
 * UI → surface policy → canonical command → EditTransaction → history → ChangeSet.
 * No direct score mutation outside the command bus.
 */

import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import {
  asEditRevision,
  createStorePushHistoryAdapter,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  createScoreEventCommandTransaction,
  runFullScoreScoreEventTransaction,
} from "@/lib/editing/commandBus/fullScoreScoreEventAdapter";
import {
  SCORE_EVENT_COMMAND_VERSION,
  type AddClefChangePayloadV1,
  type AddNavigationMarkPayloadV1,
  type AddRehearsalMarkPayloadV1,
  type AddScoreAnnotationPayloadV1,
  type SetBarNumberPolicyPayloadV1,
  type SetKeySignaturePayloadV1,
  type SetStaffMeterContextsPayloadV1,
  type SetTempoMarkPayloadV1,
  type SetTimeSignaturePayloadV1,
} from "@/lib/scoreEventEditing";
import {
  buildFullScoreInputSystemMapping,
  createSystemCacheEditSideEffectAdapter,
} from "@/lib/fullScoreInput/historySync";
import { defaultMeasureCatalogFromTimeline } from "@/lib/fullScoreInput/commitFullScoreInput";
import { recordFullScoreInputHistoryApplied } from "@/lib/fullScoreInput/historyBridge";
import { setFullScoreInputDiagnostic } from "@/lib/fullScoreInput/inputSessionStore";
import { getFullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import { materializeScopedScoreEvents } from "@/lib/orchestralScore/adapters/scoreEventsMaterialize";
import { deriveScoreEventInvalidation } from "./scoreEventInvalidation";

export type CommitFullScoreScoreEventResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  singleTransaction: true;
  redoDoesNotReplan: true;
};

export type ScoreEventStoreHooks = FullScoreEditStoreHooks;

function mapDiagnostics(
  diagnostics: readonly { code: string; message?: string }[]
): { code: string; message: string }[] {
  return diagnostics.map((d) => ({
    code: String(d.code),
    message: d.message ?? "",
  }));
}

function rejected(
  message: string,
  code = "SCORE_EVENT_UI_REJECTED"
): CommitFullScoreScoreEventResult {
  setFullScoreInputDiagnostic(message);
  return {
    status: "rejected",
    diagnostics: [{ code, message }],
    singleTransaction: true,
    redoDoesNotReplan: true,
  };
}

function snapshotFrom(
  hooks: ScoreEventStoreHooks,
  document: OrchestralScoreDocument
): NotationHistorySnapshot {
  return {
    tracks: hooks.getTracks(),
    scoreEvents: hooks.getScoreEvents(),
    timeline: document.timeline,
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
    barNumberPolicy: undefined,
  };
}

function documentFromState(
  document: OrchestralScoreDocument,
  state: CommandBusHistoryState
): OrchestralScoreDocument {
  const timeline = state.timeline ?? document.timeline;
  const defaultStaff = document.staves[0]?.id;
  const scoped = defaultStaff
    ? materializeScopedScoreEvents(state.scoreEvents, timeline, defaultStaff)
    : document.scoreEvents;
  return {
    ...document,
    timeline,
    scoreEvents: scoped,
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

function commitScoreEventCommand(input: {
  hooks: ScoreEventStoreHooks;
  type: string;
  payload: unknown;
}): CommitFullScoreScoreEventResult {
  const document = input.hooks.getDocument();
  if (!document) {
    return rejected("No orchestral document");
  }

  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const snapshot = snapshotFrom(input.hooks, document);
  const historyAdapter = createStorePushHistoryAdapter({
    captureBeforeMutation: () => input.hooks.pushHistory(),
  });
  const interaction = getFullScoreInteractionSnapshot();
  const fallbackSystemId =
    interaction.caret?.systemId ??
    interaction.selection.selectedEntities[0]?.systemId ??
    "sys-a";
  const measureCatalog = defaultMeasureCatalogFromTimeline(
    document.timeline,
    fallbackSystemId
  );
  const systemMapping = buildFullScoreInputSystemMapping({
    measureCatalog,
    noteMeasurePairs: [],
    staffIds: document.staves.map((s) => s.id),
    instrumentIds: document.instruments.map((i) => i.id),
  });
  const sideEffects = createSystemCacheEditSideEffectAdapter(
    getSharedOrchestralSystemRenderCache()
  );

  const transaction = createScoreEventCommandTransaction({
    type: input.type,
    version: SCORE_EVENT_COMMAND_VERSION,
    payload: input.payload,
    revision,
    source: "fullScore",
  });

  const execution = runFullScoreScoreEventTransaction({
    snapshot,
    scoreDocument: {
      instruments: document.instruments,
      staves: document.staves,
      staffTrackMappings: document.staffTrackMappings,
      groups: document.groups,
      timeline: document.timeline,
    },
    transaction,
    historyAdapter,
    sideEffects,
    systemMapping,
    currentRevision: revision,
  });

  if (execution.status !== "applied") {
    const diagnostics = mapDiagnostics(
      execution.transactionResult.diagnostics ?? []
    );
    setFullScoreInputDiagnostic(diagnostics[0]?.message ?? "Rejected");
    return {
      status: "rejected",
      diagnostics,
      singleTransaction: true,
      redoDoesNotReplan: true,
    };
  }

  const ordered = [...(execution.state.timeline?.measures ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((m) => m.id);
  deriveScoreEventInvalidation({
    changeSet: execution.transactionResult.changeSet,
    orderedMeasureIds: ordered,
    systemMapping,
  });

  input.hooks.setScoreState({
    tracks: execution.state.tracks,
    scoreEvents: execution.state.scoreEvents,
    orchestralDocument: documentFromState(document, execution.state),
  });

  const changeSet = execution.transactionResult.changeSet;
  const afterRevision = getCurrentPartPilotEditRevision();
  recordFullScoreInputHistoryApplied({
    changeSet,
    systemMapping: {
      ...systemMapping,
      reliable: true,
      allSystemIds:
        execution.invalidationPlan.affectedSystemIds.length > 0
          ? execution.invalidationPlan.affectedSystemIds
          : systemMapping.allSystemIds,
    },
    beforeRevision: Math.max(0, afterRevision - 1),
    afterRevision,
    noteIds: changeSet.noteIds.map(String),
  });
  setFullScoreInputDiagnostic(null);
  input.hooks.runValidation();

  return {
    status: "applied",
    diagnostics: mapDiagnostics(execution.diagnostics),
    singleTransaction: true,
    redoDoesNotReplan: true,
  };
}

export function commitSetTimeSignatureToStore(input: {
  hooks: ScoreEventStoreHooks;
  payload: SetTimeSignaturePayloadV1;
}): CommitFullScoreScoreEventResult {
  return commitScoreEventCommand({
    hooks: input.hooks,
    type: "SET_TIME_SIGNATURE_V1",
    payload: input.payload,
  });
}

export function commitSetKeySignatureToStore(input: {
  hooks: ScoreEventStoreHooks;
  payload: SetKeySignaturePayloadV1;
}): CommitFullScoreScoreEventResult {
  return commitScoreEventCommand({
    hooks: input.hooks,
    type: "SET_KEY_SIGNATURE_V1",
    payload: input.payload,
  });
}

export function commitSetTempoMarkToStore(input: {
  hooks: ScoreEventStoreHooks;
  payload: SetTempoMarkPayloadV1;
}): CommitFullScoreScoreEventResult {
  return commitScoreEventCommand({
    hooks: input.hooks,
    type: "SET_TEMPO_MARK_V1",
    payload: input.payload,
  });
}

export function commitAddClefChangeToStore(input: {
  hooks: ScoreEventStoreHooks;
  payload: AddClefChangePayloadV1;
}): CommitFullScoreScoreEventResult {
  return commitScoreEventCommand({
    hooks: input.hooks,
    type: "ADD_CLEF_CHANGE_V1",
    payload: input.payload,
  });
}

export function commitAddRehearsalMarkToStore(input: {
  hooks: ScoreEventStoreHooks;
  payload: AddRehearsalMarkPayloadV1;
}): CommitFullScoreScoreEventResult {
  return commitScoreEventCommand({
    hooks: input.hooks,
    type: "ADD_REHEARSAL_MARK_V1",
    payload: input.payload,
  });
}

export function commitSetBarNumberPolicyToStore(input: {
  hooks: ScoreEventStoreHooks;
  payload: SetBarNumberPolicyPayloadV1;
}): CommitFullScoreScoreEventResult {
  return commitScoreEventCommand({
    hooks: input.hooks,
    type: "SET_BAR_NUMBER_POLICY_V1",
    payload: input.payload,
  });
}

export function commitAddNavigationMarkToStore(input: {
  hooks: ScoreEventStoreHooks;
  payload: AddNavigationMarkPayloadV1;
}): CommitFullScoreScoreEventResult {
  return commitScoreEventCommand({
    hooks: input.hooks,
    type: "ADD_NAVIGATION_MARK_V1",
    payload: input.payload,
  });
}

export function commitAddScoreAnnotationToStore(input: {
  hooks: ScoreEventStoreHooks;
  payload: AddScoreAnnotationPayloadV1;
}): CommitFullScoreScoreEventResult {
  return commitScoreEventCommand({
    hooks: input.hooks,
    type: "ADD_SCORE_ANNOTATION_V1",
    payload: input.payload,
  });
}

export function commitSetStaffMeterContextsToStore(input: {
  hooks: ScoreEventStoreHooks;
  payload: SetStaffMeterContextsPayloadV1;
}): CommitFullScoreScoreEventResult {
  return commitScoreEventCommand({
    hooks: input.hooks,
    type: "SET_STAFF_METER_CONTEXTS_V1",
    payload: input.payload,
  });
}
