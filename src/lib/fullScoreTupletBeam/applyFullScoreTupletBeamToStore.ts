/**
 * Phase 3G.3 — Apply Full Score tuplet/beam commands to music store + interaction UI.
 */

import {
  getFullScoreInteractionSnapshot,
  reconcileFullScoreNotationSelectionAction,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { asEditRevision } from "@/lib/editing/commandBus";
import {
  BREAK_BEAM_V1,
  CREATE_BEAM_GROUP_V1,
  CREATE_CROSS_STAFF_BEAM_V1,
  CREATE_TUPLET_V1,
  FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  REMOVE_BEAM_OVERRIDE_V1,
  REMOVE_CROSS_STAFF_BEAM_V1,
  REMOVE_TUPLET_V1,
  RESTORE_AUTOMATIC_BEAMING_V1,
  UPDATE_TUPLET_V1,
} from "@/lib/editing/commandBus/fullScoreTupletBeamCommands";
import {
  createStorePushHistoryAdapter,
  createTupletBeamCommandTransaction,
  runFullScoreTupletBeamTransaction,
} from "@/lib/editing/commandBus/fullScoreTupletBeamAdapter";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import {
  buildFullScoreInputSystemMapping,
  createSystemCacheEditSideEffectAdapter,
} from "@/lib/fullScoreInput/historySync";
import { defaultMeasureCatalogFromTimeline } from "@/lib/fullScoreInput/commitFullScoreInput";
import { recordFullScoreInputHistoryApplied } from "@/lib/fullScoreInput/historyBridge";
import { setFullScoreInputDiagnostic } from "@/lib/fullScoreInput/inputSessionStore";
import { TRIPLET_RATIO } from "@/lib/notation/tupletRatios";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type {
  TupletBracketDisplay,
  TupletNumberDisplay,
} from "@/types/notationTuplet";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { asInstrumentId } from "@/types/orchestralScore";
import type { TupletRatio } from "@/lib/notation/tupletRatios";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import {
  resolveFullScoreTupletBeamTarget,
  tracksUnchanged,
} from "./resolveFullScoreTupletBeamTarget";
import {
  resolveFullScoreBeamOverrideCommands,
  resolveFullScoreCrossStaffBeamCommands,
  resolveFullScoreTupletCommands,
} from "./tupletBeamCommandPolicy";

export type CommitFullScoreTupletBeamResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  singleTransaction: true;
  changedRelationIds: string[];
};

function rejected(
  message: string,
  code = "TUPLET_BEAM_UI_REJECTED"
): CommitFullScoreTupletBeamResult {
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
    tuplets: state.tuplets ?? document.tuplets,
    beamOverrides: state.beamOverrides ?? document.beamOverrides,
    crossStaffBeams: state.crossStaffBeams ?? document.crossStaffBeams,
  };
}

function executeTupletBeamCommand(input: {
  hooks: FullScoreEditStoreHooks;
  type: string;
  version: number;
  payload: unknown;
}): CommitFullScoreTupletBeamResult {
  const document = input.hooks.getDocument();
  if (!document) return rejected("No orchestral document");

  const beforeTracks = input.hooks.getTracks();
  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const transaction = createTupletBeamCommandTransaction({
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

  const execution = runFullScoreTupletBeamTransaction({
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
      execution.diagnostics[0]?.message ?? "Tuplet/beam edit rejected"
    );
  }

  const afterTracks = execution.state.tracks;
  if (!tracksUnchanged(beforeTracks, afterTracks)) {
    return rejected("Tuplet/beam edit must not mutate note data");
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
  const relationIds = [
    ...Object.keys(afterDocument.tuplets?.tuplets ?? {}),
    ...Object.keys(afterDocument.beamOverrides?.overrides ?? {}),
    ...Object.keys(afterDocument.crossStaffBeams?.groups ?? {}),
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

function tupletBeamContext(hooks: FullScoreEditStoreHooks) {
  const interaction = getFullScoreInteractionSnapshot();
  return {
    interaction,
    target: resolveFullScoreTupletBeamTarget(interaction),
    document: hooks.getDocument(),
  };
}

export function applyFullScoreTupletCommandViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: "createTriplet" | "createRatio" | "remove",
  ratio?: TupletRatio
): CommitFullScoreTupletBeamResult {
  const { interaction, target, document } = tupletBeamContext(hooks);
  const availability = resolveFullScoreTupletCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  const command =
    kind === "createTriplet"
      ? availability.createTriplet
      : kind === "createRatio"
        ? availability.createRatio
        : availability.remove;
  if (!command.enabled) {
    return rejected(command.disabledReason ?? "Tuplet command unavailable");
  }

  if (kind === "remove" && target.selectedRelation?.relationType === "tuplet") {
    return executeTupletBeamCommand({
      hooks,
      type: REMOVE_TUPLET_V1,
      version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
      payload: {
        relationId: target.selectedRelation.relationId,
        instrumentId: target.selectedRelation.instrumentId,
      },
    });
  }

  if (kind === "remove") {
    return executeTupletBeamCommand({
      hooks,
      type: REMOVE_TUPLET_V1,
      version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
      payload: {
        noteIds: target.noteIds,
        instrumentId: target.instrumentId ?? undefined,
      },
    });
  }

  if (!target.instrumentId || target.noteIds.length < 2) {
    return rejected("Select at least two notes on one instrument");
  }

  return executeTupletBeamCommand({
    hooks,
    type: CREATE_TUPLET_V1,
    version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds,
      instrumentId: asInstrumentId(String(target.instrumentId)),
      ratio: kind === "createTriplet" ? TRIPLET_RATIO : ratio,
    },
  });
}

export function setFullScoreTupletBracketViaStore(
  hooks: FullScoreEditStoreHooks,
  bracket: TupletBracketDisplay
): CommitFullScoreTupletBeamResult {
  const { interaction, target, document } = tupletBeamContext(hooks);
  const availability = resolveFullScoreTupletCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.bracket[bracket].enabled) {
    return rejected(
      availability.bracket[bracket].disabledReason ??
        "Tuplet bracket unavailable"
    );
  }

  if (target.selectedRelation?.relationType === "tuplet") {
    return executeTupletBeamCommand({
      hooks,
      type: UPDATE_TUPLET_V1,
      version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
      payload: {
        relationId: target.selectedRelation.relationId,
        bracket,
        instrumentId: target.selectedRelation.instrumentId,
      },
    });
  }

  return executeTupletBeamCommand({
    hooks,
    type: UPDATE_TUPLET_V1,
    version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds,
      bracket,
      instrumentId: target.instrumentId ?? undefined,
    },
  });
}

export function setFullScoreTupletNumberDisplayViaStore(
  hooks: FullScoreEditStoreHooks,
  numberDisplay: TupletNumberDisplay
): CommitFullScoreTupletBeamResult {
  const { interaction, target, document } = tupletBeamContext(hooks);
  const availability = resolveFullScoreTupletCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.numberDisplay[numberDisplay].enabled) {
    return rejected(
      availability.numberDisplay[numberDisplay].disabledReason ??
        "Tuplet number display unavailable"
    );
  }

  if (target.selectedRelation?.relationType === "tuplet") {
    return executeTupletBeamCommand({
      hooks,
      type: UPDATE_TUPLET_V1,
      version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
      payload: {
        relationId: target.selectedRelation.relationId,
        numberDisplay,
        instrumentId: target.selectedRelation.instrumentId,
      },
    });
  }

  return executeTupletBeamCommand({
    hooks,
    type: UPDATE_TUPLET_V1,
    version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds,
      numberDisplay,
      instrumentId: target.instrumentId ?? undefined,
    },
  });
}

export function applyFullScoreBeamOverrideCommandViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: "join" | "break" | "remove" | "restoreAuto"
): CommitFullScoreTupletBeamResult {
  const { interaction, target, document } = tupletBeamContext(hooks);
  const availability = resolveFullScoreBeamOverrideCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  const command = availability[kind];
  if (!command.enabled) {
    return rejected(command.disabledReason ?? "Beam command unavailable");
  }

  if (kind === "remove" && target.selectedRelation?.relationType === "beam") {
    return executeTupletBeamCommand({
      hooks,
      type: REMOVE_BEAM_OVERRIDE_V1,
      version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
      payload: {
        relationId: target.selectedRelation.relationId,
        instrumentId: target.selectedRelation.instrumentId,
      },
    });
  }

  if (kind === "remove" || kind === "restoreAuto") {
    const type =
      kind === "restoreAuto"
        ? RESTORE_AUTOMATIC_BEAMING_V1
        : REMOVE_BEAM_OVERRIDE_V1;
    return executeTupletBeamCommand({
      hooks,
      type,
      version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
      payload: {
        noteIds: target.noteIds,
        instrumentId: target.instrumentId ?? undefined,
      },
    });
  }

  if (!target.instrumentId) {
    return rejected("Select notes on one instrument");
  }

  const type = kind === "join" ? CREATE_BEAM_GROUP_V1 : BREAK_BEAM_V1;
  return executeTupletBeamCommand({
    hooks,
    type,
    version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds,
      instrumentId: asInstrumentId(String(target.instrumentId)),
    },
  });
}

export function applyFullScoreCrossStaffBeamCommandViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: "create" | "remove"
): CommitFullScoreTupletBeamResult {
  const { interaction, target, document } = tupletBeamContext(hooks);
  const availability = resolveFullScoreCrossStaffBeamCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  const command = kind === "create" ? availability.create : availability.remove;
  if (!command.enabled) {
    return rejected(
      command.disabledReason ?? "Cross-staff beam command unavailable"
    );
  }

  if (
    kind === "remove" &&
    target.selectedRelation?.relationType === "crossStaffBeam"
  ) {
    return executeTupletBeamCommand({
      hooks,
      type: REMOVE_CROSS_STAFF_BEAM_V1,
      version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
      payload: {
        relationId: target.selectedRelation.relationId,
        instrumentId: target.selectedRelation.instrumentId,
      },
    });
  }

  if (kind === "remove") {
    return executeTupletBeamCommand({
      hooks,
      type: REMOVE_CROSS_STAFF_BEAM_V1,
      version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
      payload: {
        noteIds: target.noteIds,
        instrumentId: target.instrumentId ?? undefined,
      },
    });
  }

  if (!target.instrumentId || target.noteIds.length < 2) {
    return rejected("Select at least two notes on one paired-staff instrument");
  }

  return executeTupletBeamCommand({
    hooks,
    type: CREATE_CROSS_STAFF_BEAM_V1,
    version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
    payload: {
      noteIds: target.noteIds,
      instrumentId: asInstrumentId(String(target.instrumentId)),
    },
  });
}

export function deleteFullScoreSelectedTupletBeamViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreTupletBeamResult {
  const { target } = tupletBeamContext(hooks);
  if (target.selectedRelation?.relationType === "tuplet") {
    return applyFullScoreTupletCommandViaStore(hooks, "remove");
  }
  if (target.selectedRelation?.relationType === "beam") {
    return applyFullScoreBeamOverrideCommandViaStore(hooks, "remove");
  }
  if (target.selectedRelation?.relationType === "crossStaffBeam") {
    return applyFullScoreCrossStaffBeamCommandViaStore(hooks, "remove");
  }
  return rejected("No tuplet or beam selected");
}
