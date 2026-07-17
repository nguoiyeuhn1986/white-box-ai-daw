/**
 * Phase 3G.5 — Apply Full Score hairpin / expression-text commands to music store.
 */

import {
  getFullScoreInteractionSnapshot,
  reconcileFullScoreNotationSelectionAction,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { asEditRevision } from "@/lib/editing/commandBus";
import {
  ADD_EXPRESSION_TEXT_V1,
  CREATE_HAIRPIN_V1,
  FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  REMOVE_EXPRESSION_TEXT_V1,
  REMOVE_HAIRPIN_V1,
  SET_EXPRESSION_CATEGORY_V1,
  SET_EXPRESSION_PLACEMENT_V1,
  SET_EXPRESSION_STYLE_V1,
  SET_HAIRPIN_KIND_V1,
  SET_HAIRPIN_PLACEMENT_V1,
  UPDATE_EXPRESSION_TEXT_V1,
  UPDATE_HAIRPIN_RANGE_V1,
} from "@/lib/editing/commandBus/fullScoreHairpinExpressionCommands";
import {
  createHairpinExpressionCommandTransaction,
  createStorePushHistoryAdapter,
  runFullScoreHairpinExpressionTransaction,
} from "@/lib/editing/commandBus/fullScoreHairpinExpressionAdapter";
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
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import type {
  ExpressionTextCategory,
  ExpressionTextStyle,
  HairpinKind,
  MarkPlacement,
} from "@/types/expressiveMarks";
import type { HairpinAnchorInput } from "@/lib/notation/expressive/hairpinCommands";
import {
  resolveFullScoreHairpinExpressionTarget,
  tracksUnchanged,
} from "./resolveFullScoreHairpinExpressionTarget";
import {
  resolveFullScoreExpressionTextCommands,
  resolveFullScoreHairpinCommands,
} from "./hairpinExpressionCommandPolicy";

export type CommitFullScoreHairpinExpressionResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  singleTransaction: true;
  changedMarkIds: string[];
};

function rejected(
  message: string,
  code = "EXPRESSIVE_UI_REJECTED"
): CommitFullScoreHairpinExpressionResult {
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
    ...Object.keys(marks.hairpins ?? {}),
    ...Object.keys(marks.expressionTexts ?? {}),
  ];
}

function executeHairpinExpressionCommand(input: {
  hooks: FullScoreEditStoreHooks;
  type: string;
  version: number;
  payload: unknown;
}): CommitFullScoreHairpinExpressionResult {
  const document = input.hooks.getDocument();
  if (!document) return rejected("No orchestral document");

  const beforeTracks = input.hooks.getTracks();
  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const transaction = createHairpinExpressionCommandTransaction({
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

  const execution = runFullScoreHairpinExpressionTransaction({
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
      execution.diagnostics[0]?.message ?? "Hairpin/expression edit rejected"
    );
  }

  const afterTracks = execution.state.tracks;
  if (!tracksUnchanged(beforeTracks, afterTracks)) {
    return rejected("Hairpin/expression edit must not mutate note data");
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

function hairpinExpressionContext(
  hooks: FullScoreEditStoreHooks,
  hairpinRangeStart?: HairpinAnchorInput | null
) {
  const interaction = getFullScoreInteractionSnapshot();
  const document = hooks.getDocument();
  return {
    interaction,
    target: resolveFullScoreHairpinExpressionTarget({
      interaction,
      tracks: hooks.getTracks(),
      document,
      hairpinRangeStart,
    }),
    document,
  };
}

export function applyFullScoreCreateHairpinViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: HairpinKind,
  hairpinRangeStart?: HairpinAnchorInput | null
): CommitFullScoreHairpinExpressionResult {
  const { interaction, target, document } = hairpinExpressionContext(
    hooks,
    hairpinRangeStart
  );
  const availability = resolveFullScoreHairpinCommands({
    layoutMode: "full",
    interaction,
    tracks: hooks.getTracks(),
    orchestralDocument: document,
    hairpinRangeStart,
    scoreEditorFocused: true,
  });
  if (!availability.add[kind]?.enabled) {
    return rejected(
      availability.add[kind]?.disabledReason ?? "Hairpin unavailable"
    );
  }
  if (
    !target.hairpinStart ||
    !target.hairpinEnd ||
    !target.rangeValid
  ) {
    return rejected("Select a valid hairpin range on one staff");
  }

  return executeHairpinExpressionCommand({
    hooks,
    type: CREATE_HAIRPIN_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: {
      kind,
      start: target.hairpinStart,
      end: target.hairpinEnd,
    },
  });
}

export function applyFullScoreRemoveHairpinViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreHairpinExpressionResult {
  const { interaction, target, document } = hairpinExpressionContext(hooks);
  const availability = resolveFullScoreHairpinCommands({
    layoutMode: "full",
    interaction,
    selectedHairpinId:
      target.selectedExpressiveMark?.markType === "hairpin"
        ? target.selectedExpressiveMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.remove.enabled) {
    return rejected(
      availability.remove.disabledReason ?? "Hairpin remove unavailable"
    );
  }
  const hairpinId = target.selectedExpressiveMark?.markId;
  if (!hairpinId || target.selectedExpressiveMark?.markType !== "hairpin") {
    return rejected("No hairpin selected");
  }

  return executeHairpinExpressionCommand({
    hooks,
    type: REMOVE_HAIRPIN_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: { hairpinId },
  });
}

export function setFullScoreHairpinKindViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: HairpinKind
): CommitFullScoreHairpinExpressionResult {
  const { interaction, target, document } = hairpinExpressionContext(hooks);
  const hairpinId =
    target.selectedExpressiveMark?.markType === "hairpin"
      ? target.selectedExpressiveMark.markId
      : null;
  if (!hairpinId) return rejected("No hairpin selected");

  return executeHairpinExpressionCommand({
    hooks,
    type: SET_HAIRPIN_KIND_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: { hairpinId, kind },
  });
}

export function setFullScoreHairpinPlacementViaStore(
  hooks: FullScoreEditStoreHooks,
  placement: MarkPlacement
): CommitFullScoreHairpinExpressionResult {
  const { interaction, target, document } = hairpinExpressionContext(hooks);
  const availability = resolveFullScoreHairpinCommands({
    layoutMode: "full",
    interaction,
    selectedHairpinId:
      target.selectedExpressiveMark?.markType === "hairpin"
        ? target.selectedExpressiveMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.placement[placement]?.enabled) {
    return rejected(
      availability.placement[placement]?.disabledReason ??
        "Hairpin placement unavailable"
    );
  }
  const hairpinId =
    target.selectedExpressiveMark?.markType === "hairpin"
      ? target.selectedExpressiveMark.markId
      : null;
  if (!hairpinId) return rejected("No hairpin selected");

  return executeHairpinExpressionCommand({
    hooks,
    type: SET_HAIRPIN_PLACEMENT_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: { hairpinId, placement },
  });
}

export function applyFullScoreUpdateHairpinRangeViaStore(
  hooks: FullScoreEditStoreHooks,
  input: {
    hairpinId: string;
    start?: HairpinAnchorInput | null;
    end?: HairpinAnchorInput | null;
  }
): CommitFullScoreHairpinExpressionResult {
  return executeHairpinExpressionCommand({
    hooks,
    type: UPDATE_HAIRPIN_RANGE_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: input,
  });
}

export function applyFullScoreAddExpressionTextViaStore(
  hooks: FullScoreEditStoreHooks,
  category: ExpressionTextCategory,
  text: string
): CommitFullScoreHairpinExpressionResult {
  const { interaction, target, document } = hairpinExpressionContext(hooks);
  const availability = resolveFullScoreExpressionTextCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.add[category]?.enabled) {
    return rejected(
      availability.add[category]?.disabledReason ??
        "Expression text unavailable"
    );
  }
  if (!target.expressionTextCaret) {
    return rejected("Place the caret on a valid staff position");
  }

  return executeHairpinExpressionCommand({
    hooks,
    type: ADD_EXPRESSION_TEXT_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: {
      category,
      text,
      caret: target.expressionTextCaret,
    },
  });
}

export function applyFullScoreUpdateExpressionTextViaStore(
  hooks: FullScoreEditStoreHooks,
  text: string
): CommitFullScoreHairpinExpressionResult {
  const { target } = hairpinExpressionContext(hooks);
  const expressionTextId =
    target.selectedExpressiveMark?.markType === "expressionText"
      ? target.selectedExpressiveMark.markId
      : null;
  if (!expressionTextId) return rejected("No expression text selected");

  return executeHairpinExpressionCommand({
    hooks,
    type: UPDATE_EXPRESSION_TEXT_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: { expressionTextId, text },
  });
}

export function applyFullScoreRemoveExpressionTextViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreHairpinExpressionResult {
  const { interaction, target, document } = hairpinExpressionContext(hooks);
  const availability = resolveFullScoreExpressionTextCommands({
    layoutMode: "full",
    interaction,
    selectedExpressionTextId:
      target.selectedExpressiveMark?.markType === "expressionText"
        ? target.selectedExpressiveMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.remove.enabled) {
    return rejected(
      availability.remove.disabledReason ?? "Expression text remove unavailable"
    );
  }
  const expressionTextId =
    target.selectedExpressiveMark?.markType === "expressionText"
      ? target.selectedExpressiveMark.markId
      : null;
  if (!expressionTextId) return rejected("No expression text selected");

  return executeHairpinExpressionCommand({
    hooks,
    type: REMOVE_EXPRESSION_TEXT_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: {
      expressionTextId,
      caret: target.expressionTextCaret ?? undefined,
    },
  });
}

export function setFullScoreExpressionTextCategoryViaStore(
  hooks: FullScoreEditStoreHooks,
  category: ExpressionTextCategory
): CommitFullScoreHairpinExpressionResult {
  const { target } = hairpinExpressionContext(hooks);
  const expressionTextId =
    target.selectedExpressiveMark?.markType === "expressionText"
      ? target.selectedExpressiveMark.markId
      : null;
  if (!expressionTextId) return rejected("No expression text selected");

  return executeHairpinExpressionCommand({
    hooks,
    type: SET_EXPRESSION_CATEGORY_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: { expressionTextId, category },
  });
}

export function setFullScoreExpressionTextPlacementViaStore(
  hooks: FullScoreEditStoreHooks,
  placement: MarkPlacement
): CommitFullScoreHairpinExpressionResult {
  const { interaction, target, document } = hairpinExpressionContext(hooks);
  const availability = resolveFullScoreExpressionTextCommands({
    layoutMode: "full",
    interaction,
    selectedExpressionTextId:
      target.selectedExpressiveMark?.markType === "expressionText"
        ? target.selectedExpressiveMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.placement[placement]?.enabled) {
    return rejected(
      availability.placement[placement]?.disabledReason ??
        "Expression text placement unavailable"
    );
  }
  const expressionTextId =
    target.selectedExpressiveMark?.markType === "expressionText"
      ? target.selectedExpressiveMark.markId
      : null;
  if (!expressionTextId) return rejected("No expression text selected");

  return executeHairpinExpressionCommand({
    hooks,
    type: SET_EXPRESSION_PLACEMENT_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: {
      expressionTextId,
      caret: target.expressionTextCaret ?? undefined,
      placement,
    },
  });
}

export function setFullScoreExpressionTextStyleViaStore(
  hooks: FullScoreEditStoreHooks,
  textStyle: ExpressionTextStyle
): CommitFullScoreHairpinExpressionResult {
  const { interaction, target, document } = hairpinExpressionContext(hooks);
  const availability = resolveFullScoreExpressionTextCommands({
    layoutMode: "full",
    interaction,
    selectedExpressionTextId:
      target.selectedExpressiveMark?.markType === "expressionText"
        ? target.selectedExpressiveMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.style[textStyle]?.enabled) {
    return rejected(
      availability.style[textStyle]?.disabledReason ??
        "Expression text style unavailable"
    );
  }
  const expressionTextId =
    target.selectedExpressiveMark?.markType === "expressionText"
      ? target.selectedExpressiveMark.markId
      : null;
  if (!expressionTextId) return rejected("No expression text selected");

  return executeHairpinExpressionCommand({
    hooks,
    type: SET_EXPRESSION_STYLE_V1,
    version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
    payload: {
      expressionTextId,
      caret: target.expressionTextCaret ?? undefined,
      textStyle,
    },
  });
}

export function deleteFullScoreSelectedHairpinExpressionViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreHairpinExpressionResult {
  const { target } = hairpinExpressionContext(hooks);
  if (target.selectedExpressiveMark?.markType === "hairpin") {
    return applyFullScoreRemoveHairpinViaStore(hooks);
  }
  if (target.selectedExpressiveMark?.markType === "expressionText") {
    return applyFullScoreRemoveExpressionTextViaStore(hooks);
  }
  return rejected("No hairpin or expression text selected");
}
