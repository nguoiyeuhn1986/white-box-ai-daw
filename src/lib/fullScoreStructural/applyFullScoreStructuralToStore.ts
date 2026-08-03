/**
 * Phase 3F.9 — Apply structural measure commands to music store + interaction UI.
 *
 * Domain handlers stay unchanged. This layer only bridges:
 * measure/caret context → command envelope → EditTransaction → history →
 * structural invalidation → setScoreState / caret remap.
 *
 * No direct score mutation outside the command bus.
 * Clipboard state is never read or written.
 */

import {
  applyFullScoreInputPostResultAction,
  getFullScoreInteractionSnapshot,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  bumpFullScoreSelectionRevision,
  createEmptyFullScoreSelection,
} from "@/lib/fullScoreInteraction/selection";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import {
  asEditRevision,
  createStorePushHistoryAdapter,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  createStructuralCommandTransaction,
  runFullScoreStructuralTransaction,
} from "@/lib/editing/commandBus/fullScoreStructuralAdapter";
import {
  analyzeMeasureDeletion,
  analyzeMeasureRangeDeletion,
  DELETE_MEASURE_COMMAND_VERSION,
  DELETE_MEASURE_RANGE_V1,
  DELETE_MEASURE_V1,
  DUPLICATE_MEASURE_COMMAND_VERSION,
  DUPLICATE_MEASURE_V1,
  INSERT_MEASURE_COMMAND_VERSION,
  INSERT_MEASURE_RANGE_V1,
  INSERT_MEASURE_V1,
  isMeasureRangeDeletionAnalysis,
  JOIN_MEASURES_V1,
  MEASURE_RANGE_COMMAND_VERSION,
  remapStructuralCaretAfterEdit,
  remapStructuralViewportAnchor,
  SPLIT_JOIN_COMMAND_VERSION,
  SPLIT_MEASURE_V1,
  type DeleteMeasureContentPolicy,
  type DeleteMeasureSpanPolicy,
} from "@/lib/structuralEditing";
import {
  buildFullScoreInputSystemMapping,
  createSystemCacheEditSideEffectAdapter,
} from "@/lib/fullScoreInput/historySync";
import { defaultMeasureCatalogFromTimeline } from "@/lib/fullScoreInput/commitFullScoreInput";
import { recordFullScoreInputHistoryApplied } from "@/lib/fullScoreInput/historyBridge";
import { setFullScoreInputDiagnostic } from "@/lib/fullScoreInput/inputSessionStore";
import { zeroOffset } from "@/lib/orchestralScore/position/rational";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { asMeasureId, asSystemId } from "@/types/orchestralScore";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import {
  resolveActiveStructuralMeasureId,
  resolveStructuralMeasureContext,
  resolveStructuralMeasureRangeContext,
} from "./resolveStructuralMeasureContext";

export type CommitFullScoreStructuralResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  /** True when exactly one EditTransaction was attempted. */
  singleTransaction: true;
};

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
  code = "STRUCTURAL_UI_REJECTED"
): CommitFullScoreStructuralResult {
  setFullScoreInputDiagnostic(message);
  return {
    status: "rejected",
    diagnostics: [{ code, message }],
    singleTransaction: true,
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
    timeline: state.timeline ?? document.timeline,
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

function orderedMeasureIds(document: OrchestralScoreDocument) {
  return [...document.timeline.measures]
    .sort((a, b) => a.order - b.order)
    .map((m) => m.id);
}

function applyPostStructuralUi(input: {
  beforeDocument: OrchestralScoreDocument;
  afterState: CommandBusHistoryState;
  kind:
    | "insert"
    | "delete"
    | "split"
    | "join"
    | "insertRange"
    | "deleteRange";
  removedMeasureIds?: readonly string[];
  preferredCaretMeasureId?: string | null;
}): void {
  const interaction = getFullScoreInteractionSnapshot();
  const beforeIds = orderedMeasureIds(input.beforeDocument);
  const afterIds = [
    ...(input.afterState.timeline?.measures ?? []),
  ]
    .sort((a, b) => a.order - b.order)
    .map((m) => m.id);

  const focus = remapStructuralCaretAfterEdit({
    kind: input.kind,
    caretMeasureId: interaction.caret?.measureId,
    selection: {
      noteIds: interaction.selection.selectedEntities
        .filter((e) => e.type === "note")
        .map((e) => e.noteId),
      measureIds: interaction.selection.selectedEntities.map((e) => e.measureId),
    },
    previousOrderedMeasureIds: beforeIds,
    survivingOrderedMeasureIds: afterIds,
    removedMeasureIds: (input.removedMeasureIds ?? []).map((id) =>
      asMeasureId(id)
    ),
    preferredCaretMeasureId: input.preferredCaretMeasureId
      ? asMeasureId(input.preferredCaretMeasureId)
      : null,
  });

  const viewport = remapStructuralViewportAnchor({
    anchor: focus.caretMeasureId
      ? {
          measureId: focus.caretMeasureId,
          measureIndex: Math.max(
            0,
            afterIds.findIndex((id) => String(id) === String(focus.caretMeasureId))
          ),
          relativeY: 0,
        }
      : interaction.caret
        ? {
            measureId: interaction.caret.measureId,
            measureIndex: Math.max(
              0,
              beforeIds.findIndex(
                (id) => String(id) === String(interaction.caret!.measureId)
              )
            ),
            relativeY: 0,
          }
        : null,
    previousOrderedMeasureIds: beforeIds,
    survivingOrderedMeasureIds: afterIds,
    removedMeasureIds: (input.removedMeasureIds ?? []).map((id) =>
      asMeasureId(id)
    ),
  });

  const caretMeasureId =
    focus.caretMeasureId ??
    viewport.anchor?.measureId ??
    afterIds[0] ??
    null;

  const nextCaret =
    interaction.caret && caretMeasureId
      ? {
          ...interaction.caret,
          measureId: caretMeasureId,
          systemId: asSystemId("sys-pending"),
          position: zeroOffset(),
          affinity: "nearest" as const,
        }
      : interaction.caret;

  applyFullScoreInputPostResultAction({
    selection: bumpFullScoreSelectionRevision(createEmptyFullScoreSelection()),
    caret: nextCaret,
  });
}

function executeStructural(input: {
  hooks: FullScoreEditStoreHooks;
  type: string;
  version: number;
  payload: unknown;
  kind:
    | "insert"
    | "delete"
    | "split"
    | "join"
    | "insertRange"
    | "deleteRange";
  removedMeasureIds?: readonly string[];
  preferredCaretMeasureId?:
    | string
    | null
    | ((state: CommandBusHistoryState) => string | null);
}): CommitFullScoreStructuralResult {
  const document = input.hooks.getDocument();
  if (!document) {
    return rejected("No orchestral document");
  }

  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const transaction = createStructuralCommandTransaction({
    type: input.type,
    version: input.version,
    payload: input.payload,
    revision,
  });

  const measures = document.timeline.measures.map((m) => ({
    id: m.id,
    order: m.order,
  }));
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

  const execution = runFullScoreStructuralTransaction({
    snapshot: snapshotFrom(input.hooks, document),
    scoreDocument: document,
    measures,
    measureBeats: 4,
    transaction,
    historyAdapter: createStorePushHistoryAdapter({
      captureBeforeMutation: () => input.hooks.pushHistory(),
    }),
    sideEffects,
    systemMapping,
  });

  if (execution.status !== "applied") {
    setFullScoreInputDiagnostic(
      execution.diagnostics[0]?.message ?? "Structural edit rejected"
    );
    return {
      status: "rejected",
      diagnostics: mapDiagnostics(execution.diagnostics),
      singleTransaction: true,
    };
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
    noteIds: changeSet.noteIds.map(String),
  });

  applyPostStructuralUi({
    beforeDocument: document,
    afterState: execution.state,
    kind: input.kind,
    removedMeasureIds: input.removedMeasureIds,
    preferredCaretMeasureId:
      typeof input.preferredCaretMeasureId === "function"
        ? input.preferredCaretMeasureId(execution.state)
        : input.preferredCaretMeasureId,
  });

  setFullScoreInputDiagnostic(null);
  input.hooks.runValidation();

  return {
    status: "applied",
    diagnostics: mapDiagnostics(execution.diagnostics),
    singleTransaction: true,
  };
}

function requireDocument(hooks: FullScoreEditStoreHooks) {
  return hooks.getDocument();
}

export function measureHasCanonicalContent(
  hooks: FullScoreEditStoreHooks,
  measureId: string
): boolean {
  const document = hooks.getDocument();
  if (!document) return false;
  const analysis = analyzeMeasureDeletion({
    state: {
      tracks: hooks.getTracks(),
      timeline: document.timeline,
      scoreEvents: hooks.getScoreEvents(),
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting,
      ties: document.ties,
      slurs: document.slurs,
      expressiveMarks: document.expressiveMarks,
      performanceMarks: document.performanceMarks,
    },
    measureId: asMeasureId(measureId),
  });
  return analysis.hasCanonicalContent;
}

export function insertFullScoreMeasureBeforeViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreStructuralResult {
  const document = requireDocument(hooks);
  if (!document) return rejected("No orchestral document");
  const interaction = getFullScoreInteractionSnapshot();
  const measureId = resolveActiveStructuralMeasureId({
    caret: interaction.caret,
    selection: interaction.selection,
    timeline: document.timeline,
  });
  if (!measureId) return rejected("No active measure context");

  return executeStructural({
    hooks,
    type: INSERT_MEASURE_V1,
    version: INSERT_MEASURE_COMMAND_VERSION,
    payload: {
      insertionPoint: { position: "before", measureId },
      durationSpec: { type: "inherit" },
      meterPolicy: "inheritPrevious",
    },
    kind: "insert",
    preferredCaretMeasureId: String(measureId),
  });
}

export function insertFullScoreMeasureAfterViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreStructuralResult {
  const document = requireDocument(hooks);
  if (!document) return rejected("No orchestral document");
  const interaction = getFullScoreInteractionSnapshot();
  const measureId = resolveActiveStructuralMeasureId({
    caret: interaction.caret,
    selection: interaction.selection,
    timeline: document.timeline,
  });
  if (!measureId) return rejected("No active measure context");

  return executeStructural({
    hooks,
    type: INSERT_MEASURE_V1,
    version: INSERT_MEASURE_COMMAND_VERSION,
    payload: {
      insertionPoint: { position: "after", measureId },
      durationSpec: { type: "inherit" },
      meterPolicy: "inheritPrevious",
    },
    kind: "insert",
    preferredCaretMeasureId: String(measureId),
  });
}

export function duplicateFullScoreMeasureViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreStructuralResult {
  const document = requireDocument(hooks);
  if (!document) return rejected("No orchestral document");
  const interaction = getFullScoreInteractionSnapshot();
  const measureId = resolveActiveStructuralMeasureId({
    caret: interaction.caret,
    selection: interaction.selection,
    timeline: document.timeline,
  });
  if (!measureId) return rejected("No active measure context");

  return executeStructural({
    hooks,
    type: DUPLICATE_MEASURE_V1,
    version: DUPLICATE_MEASURE_COMMAND_VERSION,
    payload: { measureId },
    kind: "insert",
    preferredCaretMeasureId: (state) => {
      const ordered = [...(state.timeline?.measures ?? [])].sort(
        (a, b) => a.order - b.order
      );
      const sourceIndex = ordered.findIndex(
        (measure) => String(measure.id) === String(measureId)
      );
      return sourceIndex >= 0 ? String(ordered[sourceIndex + 1]?.id ?? measureId) : null;
    },
  });
}

export function deleteFullScoreMeasureViaStore(
  hooks: FullScoreEditStoreHooks,
  options?: {
    contentPolicy?: DeleteMeasureContentPolicy;
    spanPolicy?: DeleteMeasureSpanPolicy;
    /** Required when measure has content and contentPolicy is deleteContents. */
    confirmDestructive?: boolean;
  }
): CommitFullScoreStructuralResult {
  const document = requireDocument(hooks);
  if (!document) return rejected("No orchestral document");
  const interaction = getFullScoreInteractionSnapshot();
  const measureId = resolveActiveStructuralMeasureId({
    caret: interaction.caret,
    selection: interaction.selection,
    timeline: document.timeline,
  });
  if (!measureId) return rejected("No active measure context");

  const hasContent = measureHasCanonicalContent(hooks, String(measureId));
  const contentPolicy: DeleteMeasureContentPolicy =
    options?.contentPolicy ?? (hasContent ? "deleteContents" : "requireEmpty");

  if (hasContent && contentPolicy === "deleteContents" && !options?.confirmDestructive) {
    return rejected(
      "Destructive measure delete requires confirmation",
      "STRUCTURAL_DELETE_CONFIRMATION_REQUIRED"
    );
  }
  if (hasContent && contentPolicy === "requireEmpty") {
    return rejected(
      "Measure is not empty",
      "DELETE_MEASURE_NOT_EMPTY"
    );
  }

  return executeStructural({
    hooks,
    type: DELETE_MEASURE_V1,
    version: DELETE_MEASURE_COMMAND_VERSION,
    payload: {
      measureId,
      contentPolicy,
      spanPolicy: options?.spanPolicy ?? "rejectCrossing",
    },
    kind: "delete",
    removedMeasureIds: [String(measureId)],
  });
}

export function splitFullScoreMeasureAtCaretViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreStructuralResult {
  const document = requireDocument(hooks);
  if (!document) return rejected("No orchestral document");
  const interaction = getFullScoreInteractionSnapshot();
  const caret = interaction.caret;
  if (!caret) return rejected("No caret for split");

  return executeStructural({
    hooks,
    type: SPLIT_MEASURE_V1,
    version: SPLIT_JOIN_COMMAND_VERSION,
    payload: {
      measureId: caret.measureId,
      splitPosition: caret.position,
      meterPolicy: "preserveExplicitDurations",
    },
    kind: "split",
    preferredCaretMeasureId: String(caret.measureId),
  });
}

export function joinFullScoreMeasureWithNextViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreStructuralResult {
  const document = requireDocument(hooks);
  if (!document) return rejected("No orchestral document");
  const interaction = getFullScoreInteractionSnapshot();
  const measureId = resolveActiveStructuralMeasureId({
    caret: interaction.caret,
    selection: interaction.selection,
    timeline: document.timeline,
  });
  const ctx = resolveStructuralMeasureContext({
    measureId,
    timeline: document.timeline,
  });
  if (!ctx?.nextMeasureId) {
    return rejected("No adjacent next measure to join");
  }

  return executeStructural({
    hooks,
    type: JOIN_MEASURES_V1,
    version: SPLIT_JOIN_COMMAND_VERSION,
    payload: {
      firstMeasureId: ctx.measureId,
      secondMeasureId: ctx.nextMeasureId,
      meterPolicy: "explicitCombinedDuration",
    },
    kind: "join",
    removedMeasureIds: [String(ctx.nextMeasureId)],
    preferredCaretMeasureId: String(ctx.measureId),
  });
}

export function insertFullScoreMeasureRangeViaStore(
  hooks: FullScoreEditStoreHooks,
  options?: { count?: number }
): CommitFullScoreStructuralResult {
  const document = requireDocument(hooks);
  if (!document) return rejected("No orchestral document");
  const interaction = getFullScoreInteractionSnapshot();
  const measureId = resolveActiveStructuralMeasureId({
    caret: interaction.caret,
    selection: interaction.selection,
    timeline: document.timeline,
  });
  if (!measureId) return rejected("No active measure context");
  const count = Math.max(1, Math.floor(options?.count ?? 2));

  return executeStructural({
    hooks,
    type: INSERT_MEASURE_RANGE_V1,
    version: MEASURE_RANGE_COMMAND_VERSION,
    payload: {
      insertionPoint: { position: "after", measureId },
      count,
      meterTemplate: { type: "inherit" },
    },
    kind: "insertRange",
    preferredCaretMeasureId: String(measureId),
  });
}

export function deleteFullScoreMeasureRangeViaStore(
  hooks: FullScoreEditStoreHooks,
  options?: {
    contentPolicy?: DeleteMeasureContentPolicy;
    spanPolicy?: DeleteMeasureSpanPolicy;
    confirmDestructive?: boolean;
  }
): CommitFullScoreStructuralResult {
  const document = requireDocument(hooks);
  if (!document) return rejected("No orchestral document");
  const interaction = getFullScoreInteractionSnapshot();
  const rangeCtx = resolveStructuralMeasureRangeContext({
    caret: interaction.caret,
    selection: interaction.selection,
    timeline: document.timeline,
  });
  if (!rangeCtx) return rejected("No measure range context");

  const analysis = analyzeMeasureRangeDeletion({
    state: {
      tracks: hooks.getTracks(),
      timeline: document.timeline,
      scoreEvents: hooks.getScoreEvents(),
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting,
      ties: document.ties,
      slurs: document.slurs,
      expressiveMarks: document.expressiveMarks,
      performanceMarks: document.performanceMarks,
    },
    range: {
      startMeasureId: rangeCtx.startMeasureId,
      endMeasureId: rangeCtx.endMeasureId,
    },
  });
  if (!isMeasureRangeDeletionAnalysis(analysis)) {
    return rejected(
      analysis.diagnostics[0]?.message ?? "Invalid measure range",
      String(analysis.diagnostics[0]?.code ?? "STRUCTURAL_UI_REJECTED")
    );
  }
  const hasContent = analysis.hasCanonicalContent;
  const contentPolicy: DeleteMeasureContentPolicy =
    options?.contentPolicy ?? (hasContent ? "deleteContents" : "requireEmpty");

  if (hasContent && contentPolicy === "deleteContents" && !options?.confirmDestructive) {
    return rejected(
      "Destructive measure-range delete requires confirmation",
      "STRUCTURAL_DELETE_CONFIRMATION_REQUIRED"
    );
  }
  if (hasContent && contentPolicy === "requireEmpty") {
    return rejected("Measure range is not empty", "DELETE_MEASURE_NOT_EMPTY");
  }

  return executeStructural({
    hooks,
    type: DELETE_MEASURE_RANGE_V1,
    version: MEASURE_RANGE_COMMAND_VERSION,
    payload: {
      range: {
        startMeasureId: rangeCtx.startMeasureId,
        endMeasureId: rangeCtx.endMeasureId,
      },
      contentPolicy,
      spanPolicy: options?.spanPolicy ?? "rejectCrossing",
    },
    kind: "deleteRange",
    removedMeasureIds: rangeCtx.measureIds.map(String),
  });
}
