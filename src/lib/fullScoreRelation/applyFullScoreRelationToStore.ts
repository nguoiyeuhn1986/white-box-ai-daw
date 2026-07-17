/**
 * Phase 3G.2 — Apply Full Score tie/slur commands to music store + interaction UI.
 */

import {
  getFullScoreInteractionSnapshot,
  reconcileFullScoreNotationSelectionAction,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { asEditRevision } from "@/lib/editing/commandBus";
import {
  CREATE_SLUR_V1,
  CREATE_TIE_V1,
  FULL_SCORE_RELATION_COMMAND_VERSION,
  REMOVE_SLUR_V1,
  REMOVE_TIE_V1,
  SET_SLUR_PLACEMENT_V1,
  SET_TIE_PLACEMENT_V1,
} from "@/lib/editing/commandBus/fullScoreRelationCommands";
import {
  createRelationCommandTransaction,
  createStorePushHistoryAdapter,
  runFullScoreRelationTransaction,
} from "@/lib/editing/commandBus/fullScoreRelationAdapter";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import {
  buildFullScoreInputSystemMapping,
  createSystemCacheEditSideEffectAdapter,
} from "@/lib/fullScoreInput/historySync";
import { defaultMeasureCatalogFromTimeline } from "@/lib/fullScoreInput/commitFullScoreInput";
import { recordFullScoreInputHistoryApplied } from "@/lib/fullScoreInput/historyBridge";
import { setFullScoreInputDiagnostic } from "@/lib/fullScoreInput/inputSessionStore";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { RelationPlacement } from "@/types/notationTie";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { asInstrumentId } from "@/types/orchestralScore";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import {
  resolveFullScoreRelationTarget,
  tracksUnchanged,
} from "./resolveFullScoreRelationTarget";
import {
  resolveFullScoreSlurCommands,
  resolveFullScoreTieCommands,
} from "./relationCommandPolicy";

export type CommitFullScoreRelationResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  singleTransaction: true;
  changedRelationIds: string[];
};

function rejected(
  message: string,
  code = "RELATION_UI_REJECTED"
): CommitFullScoreRelationResult {
  setFullScoreInputDiagnostic(message);
  return {
    status: "rejected",
    diagnostics: [{ code, message }],
    singleTransaction: true,
    changedRelationIds: [],
  };
}

function snapshotFrom(
  hooks: FullScoreEditStoreHooks,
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
  };
}

function documentFromState(
  document: OrchestralScoreDocument,
  state: CommandBusHistoryState
): OrchestralScoreDocument {
  return {
    ...document,
    ties: state.ties ?? document.ties,
    slurs: state.slurs ?? document.slurs,
  };
}

function executeRelationCommand(input: {
  hooks: FullScoreEditStoreHooks;
  type: string;
  version: number;
  payload: unknown;
}): CommitFullScoreRelationResult {
  const document = input.hooks.getDocument();
  if (!document) return rejected("No orchestral document");

  const beforeTracks = input.hooks.getTracks();
  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const transaction = createRelationCommandTransaction({
    type: input.type,
    version: input.version,
    payload: input.payload,
    revision,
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

  const execution = runFullScoreRelationTransaction({
    snapshot: snapshotFrom(input.hooks, document),
    scoreDocument: document,
    measures: document.timeline.measures.map((m) => ({
      id: m.id,
      order: m.order,
    })),
    measureBeats: 4,
    transaction,
    historyAdapter: createStorePushHistoryAdapter({
      captureBeforeMutation: () => input.hooks.pushHistory(),
    }),
    sideEffects,
    systemMapping,
  });

  if (execution.status !== "applied") {
    return rejected(
      execution.diagnostics[0]?.message ?? "Relation edit rejected"
    );
  }

  const afterTracks = execution.state.tracks;
  if (!tracksUnchanged(beforeTracks, afterTracks)) {
    return rejected("Relation edit must not mutate note data");
  }

  input.hooks.setScoreState({
    tracks: execution.state.tracks,
    orchestralDocument: documentFromState(document, execution.state),
    scoreEvents: execution.state.scoreEvents,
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
    noteIds: [],
  });

  const afterDocument = documentFromState(document, execution.state);
  const relationIds = [
    ...Object.keys(afterDocument.ties?.ties ?? {}),
    ...Object.keys(afterDocument.slurs?.slurs ?? {}),
  ];
  reconcileFullScoreNotationSelectionAction({
    relationIds,
  });

  input.hooks.runValidation();

  return {
    status: "applied",
    diagnostics: [],
    singleTransaction: true,
    changedRelationIds: [...(changeSet.relationIds ?? [])],
  };
}

function relationContext(hooks: FullScoreEditStoreHooks) {
  const interaction = getFullScoreInteractionSnapshot();
  return {
    interaction,
    target: resolveFullScoreRelationTarget(interaction),
    document: hooks.getDocument(),
  };
}

export function applyFullScoreTieCommandViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: "create" | "remove"
): CommitFullScoreRelationResult {
  const { interaction, target, document } = relationContext(hooks);
  const availability = resolveFullScoreTieCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  const command = kind === "create" ? availability.create : availability.remove;
  if (!command.enabled) {
    return rejected(command.disabledReason ?? "Tie command unavailable");
  }

  if (kind === "remove" && target.selectedRelation?.relationType === "tie") {
    return executeRelationCommand({
      hooks,
      type: REMOVE_TIE_V1,
      version: FULL_SCORE_RELATION_COMMAND_VERSION,
      payload: {
        relationId: target.selectedRelation.relationId,
        instrumentId: target.selectedRelation.instrumentId,
      },
    });
  }

  if (kind === "remove") {
    return executeRelationCommand({
      hooks,
      type: REMOVE_TIE_V1,
      version: FULL_SCORE_RELATION_COMMAND_VERSION,
      payload: {
        noteIds: target.noteIds,
        instrumentId: target.instrumentId ?? undefined,
      },
    });
  }

  if (!target.instrumentId || target.noteIds.length !== 2) {
    return rejected("Select exactly two notes on one instrument");
  }

  return executeRelationCommand({
    hooks,
    type: CREATE_TIE_V1,
    version: FULL_SCORE_RELATION_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds,
      instrumentId: asInstrumentId(String(target.instrumentId)),
    },
  });
}

export function setFullScoreTiePlacementViaStore(
  hooks: FullScoreEditStoreHooks,
  placement: RelationPlacement
): CommitFullScoreRelationResult {
  const { interaction, target, document } = relationContext(hooks);
  const availability = resolveFullScoreTieCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.placement[placement].enabled) {
    return rejected(
      availability.placement[placement].disabledReason ??
        "Tie placement unavailable"
    );
  }

  if (target.selectedRelation?.relationType === "tie") {
    return executeRelationCommand({
      hooks,
      type: SET_TIE_PLACEMENT_V1,
      version: FULL_SCORE_RELATION_COMMAND_VERSION,
      payload: {
        relationId: target.selectedRelation.relationId,
        placement,
        instrumentId: target.selectedRelation.instrumentId,
      },
    });
  }

  return executeRelationCommand({
    hooks,
    type: SET_TIE_PLACEMENT_V1,
    version: FULL_SCORE_RELATION_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds,
      placement,
      instrumentId: target.instrumentId ?? undefined,
    },
  });
}

export function applyFullScoreSlurCommandViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: "create" | "remove"
): CommitFullScoreRelationResult {
  const { interaction, target, document } = relationContext(hooks);
  const availability = resolveFullScoreSlurCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  const command = kind === "create" ? availability.create : availability.remove;
  if (!command.enabled) {
    return rejected(command.disabledReason ?? "Slur command unavailable");
  }

  if (kind === "remove" && target.selectedRelation?.relationType === "slur") {
    return executeRelationCommand({
      hooks,
      type: REMOVE_SLUR_V1,
      version: FULL_SCORE_RELATION_COMMAND_VERSION,
      payload: {
        relationId: target.selectedRelation.relationId,
        instrumentId: target.selectedRelation.instrumentId,
      },
    });
  }

  if (kind === "remove") {
    return executeRelationCommand({
      hooks,
      type: REMOVE_SLUR_V1,
      version: FULL_SCORE_RELATION_COMMAND_VERSION,
      payload: {
        noteIds: target.noteIds,
        instrumentId: target.instrumentId ?? undefined,
      },
    });
  }

  if (!target.instrumentId || target.noteIds.length < 2) {
    return rejected("Select at least two notes on one instrument");
  }

  return executeRelationCommand({
    hooks,
    type: CREATE_SLUR_V1,
    version: FULL_SCORE_RELATION_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds,
      instrumentId: asInstrumentId(String(target.instrumentId)),
    },
  });
}

export function setFullScoreSlurPlacementViaStore(
  hooks: FullScoreEditStoreHooks,
  placement: RelationPlacement
): CommitFullScoreRelationResult {
  const { interaction, target, document } = relationContext(hooks);
  const availability = resolveFullScoreSlurCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.placement[placement].enabled) {
    return rejected(
      availability.placement[placement].disabledReason ??
        "Slur placement unavailable"
    );
  }

  if (target.selectedRelation?.relationType === "slur") {
    return executeRelationCommand({
      hooks,
      type: SET_SLUR_PLACEMENT_V1,
      version: FULL_SCORE_RELATION_COMMAND_VERSION,
      payload: {
        relationId: target.selectedRelation.relationId,
        placement,
        instrumentId: target.selectedRelation.instrumentId,
      },
    });
  }

  return executeRelationCommand({
    hooks,
    type: SET_SLUR_PLACEMENT_V1,
    version: FULL_SCORE_RELATION_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds,
      placement,
      instrumentId: target.instrumentId ?? undefined,
    },
  });
}

export function deleteFullScoreSelectedRelationViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreRelationResult {
  const { target } = relationContext(hooks);
  if (target.selectedRelation?.relationType === "tie") {
    return applyFullScoreTieCommandViaStore(hooks, "remove");
  }
  if (target.selectedRelation?.relationType === "slur") {
    return applyFullScoreSlurCommandViaStore(hooks, "remove");
  }
  return rejected("No tie or slur selected");
}
