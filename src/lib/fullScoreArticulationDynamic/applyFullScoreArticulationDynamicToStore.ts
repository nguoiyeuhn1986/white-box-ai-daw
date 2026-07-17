/**
 * Phase 3G.4 — Apply Full Score articulation/dynamic commands to music store + interaction UI.
 */

import {
  getFullScoreInteractionSnapshot,
  reconcileFullScoreNotationSelectionAction,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { asEditRevision } from "@/lib/editing/commandBus";
import {
  ADD_ARTICULATION_V1,
  ADD_DYNAMIC_V1,
  FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  REMOVE_ARTICULATION_V1,
  REMOVE_DYNAMIC_V1,
  REPLACE_DYNAMIC_V1,
  SET_ARTICULATION_KIND_V1,
  SET_ARTICULATION_PLACEMENT_V1,
  SET_DYNAMIC_PLACEMENT_V1,
} from "@/lib/editing/commandBus/fullScoreArticulationDynamicCommands";
import {
  createArticulationDynamicCommandTransaction,
  createStorePushHistoryAdapter,
  runFullScoreArticulationDynamicTransaction,
} from "@/lib/editing/commandBus/fullScoreArticulationDynamicAdapter";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import {
  buildFullScoreInputSystemMapping,
  createSystemCacheEditSideEffectAdapter,
} from "@/lib/fullScoreInput/historySync";
import { defaultMeasureCatalogFromTimeline } from "@/lib/fullScoreInput/commitFullScoreInput";
import { recordFullScoreInputHistoryApplied } from "@/lib/fullScoreInput/historyBridge";
import { setFullScoreInputDiagnostic } from "@/lib/fullScoreInput/inputSessionStore";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { asInstrumentId, asNoteId } from "@/types/orchestralScore";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import type {
  ArticulationKind,
  DynamicKind,
  MarkPlacement,
} from "@/types/expressiveMarks";
import {
  resolveFullScoreArticulationDynamicTarget,
  tracksUnchanged,
} from "./resolveFullScoreArticulationDynamicTarget";
import {
  resolveFullScoreArticulationCommands,
  resolveFullScoreDynamicCommands,
} from "./articulationDynamicCommandPolicy";

export type CommitFullScoreArticulationDynamicResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  singleTransaction: true;
  changedMarkIds: string[];
};

function rejected(
  message: string,
  code = "EXPRESSIVE_UI_REJECTED"
): CommitFullScoreArticulationDynamicResult {
  setFullScoreInputDiagnostic(message);
  return {
    status: "rejected",
    diagnostics: [{ code, message }],
    singleTransaction: true,
    changedMarkIds: [],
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
    expressiveMarks: state.expressiveMarks ?? document.expressiveMarks,
  };
}

function expressiveMarkIds(document: OrchestralScoreDocument): string[] {
  const marks = document.expressiveMarks;
  if (!marks) return [];
  return [
    ...Object.keys(marks.articulations ?? {}),
    ...Object.keys(marks.dynamics ?? {}),
  ];
}

function executeExpressiveCommand(input: {
  hooks: FullScoreEditStoreHooks;
  type: string;
  version: number;
  payload: unknown;
}): CommitFullScoreArticulationDynamicResult {
  const document = input.hooks.getDocument();
  if (!document) return rejected("No orchestral document");

  const beforeTracks = input.hooks.getTracks();
  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const transaction = createArticulationDynamicCommandTransaction({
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

  const execution = runFullScoreArticulationDynamicTransaction({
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
      execution.diagnostics[0]?.message ?? "Expressive mark edit rejected"
    );
  }

  const afterTracks = execution.state.tracks;
  if (!tracksUnchanged(beforeTracks, afterTracks)) {
    return rejected("Expressive mark edit must not mutate note data");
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
    noteIds: [...(changeSet.noteIds ?? [])],
  });

  const afterDocument = documentFromState(document, execution.state);
  reconcileFullScoreNotationSelectionAction({
    expressiveMarkIds: expressiveMarkIds(afterDocument),
  });

  input.hooks.runValidation();

  return {
    status: "applied",
    diagnostics: [],
    singleTransaction: true,
    changedMarkIds: [...(changeSet.engravingMarkIds ?? [])],
  };
}

function expressiveContext(hooks: FullScoreEditStoreHooks) {
  const interaction = getFullScoreInteractionSnapshot();
  return {
    interaction,
    target: resolveFullScoreArticulationDynamicTarget(interaction),
    document: hooks.getDocument(),
  };
}

export function applyFullScoreAddArticulationViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: ArticulationKind
): CommitFullScoreArticulationDynamicResult {
  const { interaction, target, document } = expressiveContext(hooks);
  const availability = resolveFullScoreArticulationCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.add[kind]?.enabled) {
    return rejected(
      availability.add[kind]?.disabledReason ?? "Articulation unavailable"
    );
  }
  if (!target.instrumentId || target.noteIds.length === 0) {
    return rejected("Select notes on one instrument");
  }

  return executeExpressiveCommand({
    hooks,
    type: ADD_ARTICULATION_V1,
    version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds.map((id) => asNoteId(String(id))),
      instrumentId: asInstrumentId(String(target.instrumentId)),
      kind,
    },
  });
}

export function applyFullScoreRemoveArticulationViaStore(
  hooks: FullScoreEditStoreHooks,
  kind?: ArticulationKind
): CommitFullScoreArticulationDynamicResult {
  const { interaction, target, document } = expressiveContext(hooks);
  const availability = resolveFullScoreArticulationCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (kind != null) {
    if (!availability.removeKind[kind]?.enabled) {
      return rejected(
        availability.removeKind[kind]?.disabledReason ??
          "Articulation remove unavailable"
      );
    }
  } else if (!availability.remove.enabled) {
    return rejected(
      availability.remove.disabledReason ?? "Articulation remove unavailable"
    );
  }

  if (target.selectedExpressiveMark?.markType === "articulation") {
    return executeExpressiveCommand({
      hooks,
      type: REMOVE_ARTICULATION_V1,
      version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
      payload: {
        articulationId: target.selectedExpressiveMark.markId,
        instrumentId: target.selectedExpressiveMark.instrumentId,
        kind,
      },
    });
  }

  if (target.noteIds.length === 0) {
    return rejected("Select notes or an articulation to remove");
  }

  return executeExpressiveCommand({
    hooks,
    type: REMOVE_ARTICULATION_V1,
    version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds.map((id) => asNoteId(String(id))),
      instrumentId: target.instrumentId ?? undefined,
      kind,
    },
  });
}

export function setFullScoreArticulationKindViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: ArticulationKind
): CommitFullScoreArticulationDynamicResult {
  const { interaction, target, document } = expressiveContext(hooks);
  const availability = resolveFullScoreArticulationCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.add[kind]?.enabled && !availability.removeKind[kind]?.enabled) {
    return rejected("Articulation kind change unavailable");
  }

  if (target.selectedExpressiveMark?.markType === "articulation") {
    return executeExpressiveCommand({
      hooks,
      type: SET_ARTICULATION_KIND_V1,
      version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
      payload: {
        kind,
        articulationId: target.selectedExpressiveMark.markId,
        instrumentId: target.selectedExpressiveMark.instrumentId,
      },
    });
  }

  if (target.noteIds.length === 0) {
    return rejected("Select an articulation mark to change kind");
  }

  return executeExpressiveCommand({
    hooks,
    type: SET_ARTICULATION_KIND_V1,
    version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
    payload: {
      kind,
      noteIds: target.noteIds.map((id) => asNoteId(String(id))),
      instrumentId: target.instrumentId ?? undefined,
    },
  });
}

export function setFullScoreArticulationPlacementViaStore(
  hooks: FullScoreEditStoreHooks,
  placement: MarkPlacement
): CommitFullScoreArticulationDynamicResult {
  const { interaction, target, document } = expressiveContext(hooks);
  const availability = resolveFullScoreArticulationCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.placement[placement]?.enabled) {
    return rejected(
      availability.placement[placement]?.disabledReason ??
        "Articulation placement unavailable"
    );
  }

  if (target.selectedExpressiveMark?.markType === "articulation") {
    return executeExpressiveCommand({
      hooks,
      type: SET_ARTICULATION_PLACEMENT_V1,
      version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
      payload: {
        placement,
        articulationId: target.selectedExpressiveMark.markId,
        instrumentId: target.selectedExpressiveMark.instrumentId,
      },
    });
  }

  if (target.noteIds.length === 0) {
    return rejected("Select notes or an articulation to edit placement");
  }

  return executeExpressiveCommand({
    hooks,
    type: SET_ARTICULATION_PLACEMENT_V1,
    version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
    payload: {
      placement,
      noteIds: target.noteIds.map((id) => asNoteId(String(id))),
      instrumentId: target.instrumentId ?? undefined,
    },
  });
}

export function applyFullScoreAddDynamicViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: DynamicKind
): CommitFullScoreArticulationDynamicResult {
  const { interaction, target, document } = expressiveContext(hooks);
  const availability = resolveFullScoreDynamicCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.add[kind]?.enabled) {
    return rejected(
      availability.add[kind]?.disabledReason ?? "Dynamic insert unavailable"
    );
  }
  if (!target.dynamicCaret) {
    return rejected("Place the caret on a valid staff position");
  }

  return executeExpressiveCommand({
    hooks,
    type: ADD_DYNAMIC_V1,
    version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
    payload: {
      kind,
      caret: target.dynamicCaret,
    },
  });
}

export function applyFullScoreReplaceDynamicViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: DynamicKind
): CommitFullScoreArticulationDynamicResult {
  const { interaction, target, document } = expressiveContext(hooks);
  const availability = resolveFullScoreDynamicCommands({
    layoutMode: "full",
    interaction,
    selectedDynamicMarkId: target.selectedExpressiveMark?.markType === "dynamic"
      ? target.selectedExpressiveMark.markId
      : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.replace[kind]?.enabled) {
    return rejected(
      availability.replace[kind]?.disabledReason ?? "Dynamic replace unavailable"
    );
  }

  const dynamicMarkId =
    target.selectedExpressiveMark?.markType === "dynamic"
      ? target.selectedExpressiveMark.markId
      : undefined;

  return executeExpressiveCommand({
    hooks,
    type: REPLACE_DYNAMIC_V1,
    version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
    payload: {
      kind,
      dynamicMarkId,
      caret: target.dynamicCaret ?? undefined,
    },
  });
}

export function applyFullScoreRemoveDynamicViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreArticulationDynamicResult {
  const { interaction, target, document } = expressiveContext(hooks);
  const availability = resolveFullScoreDynamicCommands({
    layoutMode: "full",
    interaction,
    selectedDynamicMarkId: target.selectedExpressiveMark?.markType === "dynamic"
      ? target.selectedExpressiveMark.markId
      : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.remove.enabled) {
    return rejected(
      availability.remove.disabledReason ?? "Dynamic remove unavailable"
    );
  }

  const dynamicMarkId =
    target.selectedExpressiveMark?.markType === "dynamic"
      ? target.selectedExpressiveMark.markId
      : undefined;

  return executeExpressiveCommand({
    hooks,
    type: REMOVE_DYNAMIC_V1,
    version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
    payload: {
      dynamicMarkId,
      caret: target.dynamicCaret ?? undefined,
    },
  });
}

export function setFullScoreDynamicPlacementViaStore(
  hooks: FullScoreEditStoreHooks,
  placement: MarkPlacement
): CommitFullScoreArticulationDynamicResult {
  const { interaction, target, document } = expressiveContext(hooks);
  const availability = resolveFullScoreDynamicCommands({
    layoutMode: "full",
    interaction,
    selectedDynamicMarkId: target.selectedExpressiveMark?.markType === "dynamic"
      ? target.selectedExpressiveMark.markId
      : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.placement[placement]?.enabled) {
    return rejected(
      availability.placement[placement]?.disabledReason ??
        "Dynamic placement unavailable"
    );
  }

  const dynamicMarkId =
    target.selectedExpressiveMark?.markType === "dynamic"
      ? target.selectedExpressiveMark.markId
      : undefined;

  return executeExpressiveCommand({
    hooks,
    type: SET_DYNAMIC_PLACEMENT_V1,
    version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
    payload: {
      placement,
      dynamicMarkId,
      caret: target.dynamicCaret ?? undefined,
    },
  });
}

export function deleteFullScoreSelectedExpressiveMarkViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreArticulationDynamicResult {
  const { target } = expressiveContext(hooks);
  if (target.selectedExpressiveMark?.markType === "articulation") {
    return applyFullScoreRemoveArticulationViaStore(hooks);
  }
  if (target.selectedExpressiveMark?.markType === "dynamic") {
    return applyFullScoreRemoveDynamicViaStore(hooks);
  }
  return rejected("No articulation or dynamic selected");
}
