/**
 * Phase 3G.6 — Apply Full Score pedal / ottava / tremolo commands to music store.
 */

import {
  getFullScoreInteractionSnapshot,
  reconcileFullScoreNotationSelectionAction,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { asEditRevision } from "@/lib/editing/commandBus";
import {
  ADD_PEDAL_CHANGE_V1,
  ADD_SINGLE_EVENT_TREMOLO_V1,
  CREATE_BETWEEN_EVENT_TREMOLO_V1,
  CREATE_OTTAVA_SPAN_V1,
  CREATE_PEDAL_SPAN_V1,
  FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  REMOVE_BETWEEN_EVENT_TREMOLO_V1,
  REMOVE_OTTAVA_SPAN_V1,
  REMOVE_PEDAL_SPAN_V1,
  REMOVE_SINGLE_EVENT_TREMOLO_V1,
  SET_OTTAVA_KIND_V1,
  SET_OTTAVA_PLACEMENT_V1,
  SET_OTTAVA_TEXT_V1,
  SET_PEDAL_KIND_V1,
  SET_PEDAL_STYLE_V1,
  SET_TREMOLO_STROKES_V1,
} from "@/lib/editing/commandBus/fullScorePedalOttavaTremoloCommands";
import {
  createPedalOttavaTremoloCommandTransaction,
  createStorePushHistoryAdapter,
  runFullScorePedalOttavaTremoloTransaction,
} from "@/lib/editing/commandBus/fullScorePedalOttavaTremoloAdapter";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import {
  buildFullScoreInputSystemMapping,
  createSystemCacheEditSideEffectAdapter,
} from "@/lib/fullScoreInput/historySync";
import { defaultMeasureCatalogFromTimeline } from "@/lib/fullScoreInput/commitFullScoreInput";
import { recordFullScoreInputHistoryApplied } from "@/lib/fullScoreInput/historyBridge";
import { setFullScoreInputDiagnostic } from "@/lib/fullScoreInput/inputSessionStore";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices/partVoiceCatalog";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import type {
  OttavaKind,
  OttavaPlacement,
  PedalKind,
  PedalStyle,
  TremoloStrokes,
} from "@/types/performanceMarks";
import type { SpanAnchorInput } from "./resolveFullScorePedalOttavaTremoloTarget";
import {
  resolveFullScorePedalOttavaTremoloTarget,
  tracksUnchanged,
} from "./resolveFullScorePedalOttavaTremoloTarget";
import {
  resolveFullScoreOttavaCommands,
  resolveFullScorePedalCommands,
  resolveFullScoreTremoloCommands,
} from "./pedalOttavaTremoloCommandPolicy";

export type CommitFullScorePedalOttavaTremoloResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  singleTransaction: true;
  changedMarkIds: string[];
};

function rejected(
  message: string,
  code = "PERFORMANCE_UI_REJECTED"
): CommitFullScorePedalOttavaTremoloResult {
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
    performanceMarks: state.performanceMarks ?? document.performanceMarks,
  };
}

function performanceMarkIds(document: OrchestralScoreDocument): string[] {
  const marks = document.performanceMarks;
  if (!marks) return [];
  return [
    ...Object.keys(marks.pedals ?? {}),
    ...Object.keys(marks.ottavas ?? {}),
    ...Object.keys(marks.tremolos ?? {}),
  ];
}

function executePerformanceCommand(input: {
  hooks: FullScoreEditStoreHooks;
  type: string;
  version: number;
  payload: unknown;
}): CommitFullScorePedalOttavaTremoloResult {
  const document = input.hooks.getDocument();
  if (!document) return rejected("No orchestral document");

  const beforeTracks = input.hooks.getTracks();
  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const transaction = createPedalOttavaTremoloCommandTransaction({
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

  const execution = runFullScorePedalOttavaTremoloTransaction({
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
      execution.diagnostics[0]?.message ??
        "Pedal/ottava/tremolo edit rejected"
    );
  }

  const afterTracks = execution.state.tracks;
  if (!tracksUnchanged(beforeTracks, afterTracks)) {
    return rejected("Performance mark edit must not mutate note data");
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
    performanceMarkIds: performanceMarkIds(afterDocument),
  });

  input.hooks.runValidation();

  return {
    status: "applied",
    diagnostics: [],
    singleTransaction: true,
    changedMarkIds: [...(changeSet.engravingMarkIds ?? [])],
  };
}

function performanceContext(
  hooks: FullScoreEditStoreHooks,
  input?: {
    pedalRangeStart?: SpanAnchorInput | null;
    ottavaRangeStart?: SpanAnchorInput | null;
  }
) {
  const interaction = getFullScoreInteractionSnapshot();
  const document = hooks.getDocument();
  return {
    interaction,
    target: resolveFullScorePedalOttavaTremoloTarget({
      interaction,
      tracks: hooks.getTracks(),
      document,
      pedalRangeStart: input?.pedalRangeStart,
      ottavaRangeStart: input?.ottavaRangeStart,
    }),
    document,
  };
}

function tremoloPayload(
  hooks: FullScoreEditStoreHooks,
  target: ReturnType<typeof resolveFullScorePedalOttavaTremoloTarget>,
  strokes: TremoloStrokes
) {
  const document = hooks.getDocument();
  if (!document || !target.instrumentId) return null;
  const catalog = resolvePartVoiceCatalog({
    instrumentId: String(target.instrumentId),
    orchestralDocument: document,
  });
  if (!catalog) return null;
  return {
    noteIds: target.noteIds.map(String),
    strokes,
    instrumentId: String(target.instrumentId),
    voiceDefinitions: catalog.voices,
    measureBeats: 4,
  };
}

export function applyFullScoreCreatePedalViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: PedalKind,
  pedalRangeStart?: SpanAnchorInput | null
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks, {
    pedalRangeStart,
  });
  const availability = resolveFullScorePedalCommands({
    layoutMode: "full",
    interaction,
    tracks: hooks.getTracks(),
    orchestralDocument: document,
    pedalRangeStart,
    scoreEditorFocused: true,
  });
  if (!availability.add[kind]?.enabled) {
    return rejected(
      availability.add[kind]?.disabledReason ?? "Pedal unavailable"
    );
  }
  if (!target.spanStart || !target.spanEnd || !target.pedalRangeValid) {
    return rejected("Select a valid pedal range on one staff");
  }

  return executePerformanceCommand({
    hooks,
    type: CREATE_PEDAL_SPAN_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { kind, start: target.spanStart, end: target.spanEnd },
  });
}

export function applyFullScoreRemovePedalViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks);
  const availability = resolveFullScorePedalCommands({
    layoutMode: "full",
    interaction,
    selectedPedalId:
      target.selectedPerformanceMark?.markType === "pedal"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.remove.enabled) {
    return rejected(
      availability.remove.disabledReason ?? "Pedal remove unavailable"
    );
  }
  const pedalId = target.selectedPerformanceMark?.markId;
  if (!pedalId || target.selectedPerformanceMark?.markType !== "pedal") {
    return rejected("No pedal selected");
  }

  return executePerformanceCommand({
    hooks,
    type: REMOVE_PEDAL_SPAN_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { pedalId },
  });
}

export function setFullScorePedalKindViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: PedalKind
): CommitFullScorePedalOttavaTremoloResult {
  const { target } = performanceContext(hooks);
  const pedalId =
    target.selectedPerformanceMark?.markType === "pedal"
      ? target.selectedPerformanceMark.markId
      : null;
  if (!pedalId) return rejected("No pedal selected");

  return executePerformanceCommand({
    hooks,
    type: SET_PEDAL_KIND_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { pedalId, kind },
  });
}

export function setFullScorePedalStyleViaStore(
  hooks: FullScoreEditStoreHooks,
  style: PedalStyle
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks);
  const availability = resolveFullScorePedalCommands({
    layoutMode: "full",
    interaction,
    selectedPedalId:
      target.selectedPerformanceMark?.markType === "pedal"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.style[style]?.enabled) {
    return rejected(
      availability.style[style]?.disabledReason ?? "Pedal style unavailable"
    );
  }
  const pedalId =
    target.selectedPerformanceMark?.markType === "pedal"
      ? target.selectedPerformanceMark.markId
      : null;
  if (!pedalId) return rejected("No pedal selected");

  return executePerformanceCommand({
    hooks,
    type: SET_PEDAL_STYLE_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { pedalId, style },
  });
}

export function applyFullScoreAddPedalChangeViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks);
  const availability = resolveFullScorePedalCommands({
    layoutMode: "full",
    interaction,
    selectedPedalId:
      target.selectedPerformanceMark?.markType === "pedal"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.addChange.enabled) {
    return rejected(
      availability.addChange.disabledReason ?? "Pedal change unavailable"
    );
  }
  const pedalId =
    target.selectedPerformanceMark?.markType === "pedal"
      ? target.selectedPerformanceMark.markId
      : null;
  if (!pedalId || !target.spanCaretEnd) {
    return rejected("No pedal selected or caret invalid");
  }

  return executePerformanceCommand({
    hooks,
    type: ADD_PEDAL_CHANGE_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { pedalId, change: target.spanCaretEnd },
  });
}

export function applyFullScoreCreateOttavaViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: OttavaKind,
  ottavaRangeStart?: SpanAnchorInput | null
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks, {
    ottavaRangeStart,
  });
  const availability = resolveFullScoreOttavaCommands({
    layoutMode: "full",
    interaction,
    tracks: hooks.getTracks(),
    orchestralDocument: document,
    ottavaRangeStart,
    scoreEditorFocused: true,
  });
  if (!availability.add[kind]?.enabled) {
    return rejected(
      availability.add[kind]?.disabledReason ?? "Ottava unavailable"
    );
  }
  if (!target.spanStart || !target.spanEnd || !target.ottavaRangeValid) {
    return rejected("Select a valid ottava range on one staff");
  }

  return executePerformanceCommand({
    hooks,
    type: CREATE_OTTAVA_SPAN_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { kind, start: target.spanStart, end: target.spanEnd },
  });
}

export function applyFullScoreRemoveOttavaViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks);
  const availability = resolveFullScoreOttavaCommands({
    layoutMode: "full",
    interaction,
    selectedOttavaId:
      target.selectedPerformanceMark?.markType === "ottava"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.remove.enabled) {
    return rejected(
      availability.remove.disabledReason ?? "Ottava remove unavailable"
    );
  }
  const ottavaId = target.selectedPerformanceMark?.markId;
  if (!ottavaId || target.selectedPerformanceMark?.markType !== "ottava") {
    return rejected("No ottava selected");
  }

  return executePerformanceCommand({
    hooks,
    type: REMOVE_OTTAVA_SPAN_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { ottavaId },
  });
}

export function setFullScoreOttavaKindViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: OttavaKind
): CommitFullScorePedalOttavaTremoloResult {
  const { target } = performanceContext(hooks);
  const ottavaId =
    target.selectedPerformanceMark?.markType === "ottava"
      ? target.selectedPerformanceMark.markId
      : null;
  if (!ottavaId) return rejected("No ottava selected");

  return executePerformanceCommand({
    hooks,
    type: SET_OTTAVA_KIND_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { ottavaId, kind },
  });
}

export function setFullScoreOttavaPlacementViaStore(
  hooks: FullScoreEditStoreHooks,
  placement: OttavaPlacement
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks);
  const availability = resolveFullScoreOttavaCommands({
    layoutMode: "full",
    interaction,
    selectedOttavaId:
      target.selectedPerformanceMark?.markType === "ottava"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.placement[placement]?.enabled) {
    return rejected(
      availability.placement[placement]?.disabledReason ??
        "Ottava placement unavailable"
    );
  }
  const ottavaId =
    target.selectedPerformanceMark?.markType === "ottava"
      ? target.selectedPerformanceMark.markId
      : null;
  if (!ottavaId) return rejected("No ottava selected");

  return executePerformanceCommand({
    hooks,
    type: SET_OTTAVA_PLACEMENT_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { ottavaId, placement },
  });
}

export function setFullScoreOttavaTextViaStore(
  hooks: FullScoreEditStoreHooks,
  text: string
): CommitFullScorePedalOttavaTremoloResult {
  const { target } = performanceContext(hooks);
  const ottavaId =
    target.selectedPerformanceMark?.markType === "ottava"
      ? target.selectedPerformanceMark.markId
      : null;
  if (!ottavaId) return rejected("No ottava selected");

  return executePerformanceCommand({
    hooks,
    type: SET_OTTAVA_TEXT_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { ottavaId, text },
  });
}

export function applyFullScoreAddSingleTremoloViaStore(
  hooks: FullScoreEditStoreHooks,
  strokes: TremoloStrokes
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks);
  const availability = resolveFullScoreTremoloCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.addSingle[strokes]?.enabled) {
    return rejected(
      availability.addSingle[strokes]?.disabledReason ??
        "Single tremolo unavailable"
    );
  }
  const payload = tremoloPayload(hooks, target, strokes);
  if (!payload) return rejected("Tremolo target unavailable");

  return executePerformanceCommand({
    hooks,
    type: ADD_SINGLE_EVENT_TREMOLO_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload,
  });
}

export function applyFullScoreCreateBetweenTremoloViaStore(
  hooks: FullScoreEditStoreHooks,
  strokes: TremoloStrokes
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks);
  const availability = resolveFullScoreTremoloCommands({
    layoutMode: "full",
    interaction,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.createBetween[strokes]?.enabled) {
    return rejected(
      availability.createBetween[strokes]?.disabledReason ??
        "Between tremolo unavailable"
    );
  }
  const payload = tremoloPayload(hooks, target, strokes);
  if (!payload) return rejected("Tremolo target unavailable");

  return executePerformanceCommand({
    hooks,
    type: CREATE_BETWEEN_EVENT_TREMOLO_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload,
  });
}

export function applyFullScoreRemoveTremoloViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks);
  const availability = resolveFullScoreTremoloCommands({
    layoutMode: "full",
    interaction,
    selectedTremoloId:
      target.selectedPerformanceMark?.markType === "tremolo"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.remove.enabled) {
    return rejected(
      availability.remove.disabledReason ?? "Tremolo remove unavailable"
    );
  }

  if (target.selectedPerformanceMark?.markType === "tremolo") {
    const tremoloId = target.selectedPerformanceMark.markId;
    const mark = document?.performanceMarks?.tremolos[tremoloId];
    const type =
      mark?.mark === "betweenTremolo"
        ? REMOVE_BETWEEN_EVENT_TREMOLO_V1
        : REMOVE_SINGLE_EVENT_TREMOLO_V1;
    return executePerformanceCommand({
      hooks,
      type,
      version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
      payload: { tremoloId },
    });
  }

  if (target.noteIds.length === 0) {
    return rejected("No tremolo selected");
  }

  const single = executePerformanceCommand({
    hooks,
    type: REMOVE_SINGLE_EVENT_TREMOLO_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { noteIds: target.noteIds.map(String) },
  });
  if (single.status === "applied") return single;

  return executePerformanceCommand({
    hooks,
    type: REMOVE_BETWEEN_EVENT_TREMOLO_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: { noteIds: target.noteIds.map(String) },
  });
}

export function setFullScoreTremoloStrokesViaStore(
  hooks: FullScoreEditStoreHooks,
  strokes: TremoloStrokes
): CommitFullScorePedalOttavaTremoloResult {
  const { interaction, target, document } = performanceContext(hooks);
  const availability = resolveFullScoreTremoloCommands({
    layoutMode: "full",
    interaction,
    selectedTremoloId:
      target.selectedPerformanceMark?.markType === "tremolo"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.setStrokes[strokes]?.enabled) {
    return rejected(
      availability.setStrokes[strokes]?.disabledReason ??
        "Tremolo stroke update unavailable"
    );
  }
  const tremoloId =
    target.selectedPerformanceMark?.markType === "tremolo"
      ? target.selectedPerformanceMark.markId
      : null;
  if (!tremoloId) return rejected("No tremolo selected");

  return executePerformanceCommand({
    hooks,
    type: SET_TREMOLO_STROKES_V1,
    version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
    payload: {
      tremoloId,
      strokes,
      noteIds: target.noteIds.map(String),
    },
  });
}

export function deleteFullScoreSelectedPerformanceMarkViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScorePedalOttavaTremoloResult {
  const { target } = performanceContext(hooks);
  if (target.selectedPerformanceMark?.markType === "pedal") {
    return applyFullScoreRemovePedalViaStore(hooks);
  }
  if (target.selectedPerformanceMark?.markType === "ottava") {
    return applyFullScoreRemoveOttavaViaStore(hooks);
  }
  if (target.selectedPerformanceMark?.markType === "tremolo") {
    return applyFullScoreRemoveTremoloViaStore(hooks);
  }
  return rejected("No pedal, ottava, or tremolo selected");
}
