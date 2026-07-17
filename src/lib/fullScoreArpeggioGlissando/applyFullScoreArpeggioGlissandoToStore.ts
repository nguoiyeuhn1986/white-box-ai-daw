/**
 * Phase 3G.7 — Apply Full Score arpeggio / glissando commands to music store.
 */

import {
  getFullScoreInteractionSnapshot,
  reconcileFullScoreNotationSelectionAction,
  selectFullScoreNotationMarkAction,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { asEditRevision } from "@/lib/editing/commandBus";
import {
  ADD_ARPEGGIO_V1,
  CREATE_GLISSANDO_V1,
  FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  REMOVE_ARPEGGIO_V1,
  REMOVE_GLISSANDO_V1,
  SET_ARPEGGIO_DIRECTION_V1,
  SET_ARPEGGIO_SPANS_STAVES_V1,
  SET_ARPEGGIO_STYLE_V1,
  SET_GLISSANDO_KIND_V1,
  SET_GLISSANDO_LINE_STYLE_V1,
  SET_GLISSANDO_TEXT_V1,
} from "@/lib/editing/commandBus/fullScoreArpeggioGlissandoCommands";
import {
  createArpeggioGlissandoCommandTransaction,
  createStorePushHistoryAdapter,
  runFullScoreArpeggioGlissandoTransaction,
} from "@/lib/editing/commandBus/fullScoreArpeggioGlissandoAdapter";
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
  ArpeggioDirection,
  ArpeggioStyle,
  GlissandoKind,
  GlissandoLineStyle,
  GlissandoText,
} from "@/types/performanceMarks";
import {
  resolveFullScoreArpeggioGlissandoTarget,
  tracksUnchanged,
} from "./resolveFullScoreArpeggioGlissandoTarget";
import {
  resolveFullScoreArpeggioCommands,
  resolveFullScoreGlissandoCommands,
} from "./arpeggioGlissandoCommandPolicy";

export type CommitFullScoreArpeggioGlissandoResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  singleTransaction: true;
  changedMarkIds: string[];
};

function rejected(
  message: string,
  code = "PERFORMANCE_UI_REJECTED"
): CommitFullScoreArpeggioGlissandoResult {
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
    ...Object.keys(marks.arpeggios ?? {}),
    ...Object.keys(marks.glissandos ?? {}),
  ];
}

function executeCommand(input: {
  hooks: FullScoreEditStoreHooks;
  type: string;
  version: number;
  payload: unknown;
}): CommitFullScoreArpeggioGlissandoResult {
  const document = input.hooks.getDocument();
  if (!document) return rejected("No orchestral document");

  const beforeTracks = input.hooks.getTracks();
  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const transaction = createArpeggioGlissandoCommandTransaction({
    type: input.type,
    version: input.version,
    payload: input.payload,
    revision,
  });

  const interaction = getFullScoreInteractionSnapshot();
  const previousNotationSelection = interaction.notationSelection;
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

  const execution = runFullScoreArpeggioGlissandoTransaction({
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
        "Arpeggio/glissando edit rejected"
    );
  }

  const afterTracks = execution.state.tracks;
  if (!tracksUnchanged(beforeTracks, afterTracks)) {
    return rejected("Arpeggio/glissando edit must not mutate note data");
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

  // Direction/style/kind/lineStyle rebuild stable IDs; keep the mark selected.
  if (
    previousNotationSelection?.type === "performanceMark" &&
    (previousNotationSelection.markType === "arpeggio" ||
      previousNotationSelection.markType === "glissando")
  ) {
    const marks = afterDocument.performanceMarks;
    const candidates = [
      ...[...(changeSet.engravingMarkIds ?? [])].reverse(),
      previousNotationSelection.markId,
    ];
    for (const markId of candidates) {
      const exists =
        previousNotationSelection.markType === "arpeggio"
          ? Boolean(marks?.arpeggios?.[String(markId)])
          : Boolean(marks?.glissandos?.[String(markId)]);
      if (!exists) continue;
      selectFullScoreNotationMarkAction({
        type: "performanceMark",
        markType: previousNotationSelection.markType,
        markId: String(markId),
        instrumentId: previousNotationSelection.instrumentId,
        staffId: previousNotationSelection.staffId,
      });
      break;
    }
  }

  input.hooks.runValidation();

  return {
    status: "applied",
    diagnostics: [],
    singleTransaction: true,
    changedMarkIds: [...(changeSet.engravingMarkIds ?? [])],
  };
}

function contextOf(hooks: FullScoreEditStoreHooks) {
  const interaction = getFullScoreInteractionSnapshot();
  const document = hooks.getDocument();
  return {
    interaction,
    target: resolveFullScoreArpeggioGlissandoTarget({
      interaction,
      tracks: hooks.getTracks(),
      document,
    }),
    document,
  };
}

function notePayload(
  hooks: FullScoreEditStoreHooks,
  target: ReturnType<typeof resolveFullScoreArpeggioGlissandoTarget>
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
    instrumentId: String(target.instrumentId),
    voiceDefinitions: catalog.voices,
    measureBeats: 4,
  };
}

export function applyFullScoreAddArpeggioViaStore(
  hooks: FullScoreEditStoreHooks,
  style: ArpeggioStyle,
  direction?: ArpeggioDirection
): CommitFullScoreArpeggioGlissandoResult {
  const { interaction, target, document } = contextOf(hooks);
  const availability = resolveFullScoreArpeggioCommands({
    layoutMode: "full",
    interaction,
    tracks: hooks.getTracks(),
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.add[style]?.enabled) {
    return rejected(
      availability.add[style]?.disabledReason ?? "Arpeggio unavailable"
    );
  }
  const payload = notePayload(hooks, target);
  if (!payload) return rejected("Arpeggio target unavailable");

  return executeCommand({
    hooks,
    type: ADD_ARPEGGIO_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: { ...payload, style, direction },
  });
}

export function applyFullScoreRemoveArpeggioViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreArpeggioGlissandoResult {
  const { interaction, target, document } = contextOf(hooks);
  const availability = resolveFullScoreArpeggioCommands({
    layoutMode: "full",
    interaction,
    selectedArpeggioId:
      target.selectedPerformanceMark?.markType === "arpeggio"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.remove.enabled) {
    return rejected(
      availability.remove.disabledReason ?? "Arpeggio remove unavailable"
    );
  }

  if (target.selectedPerformanceMark?.markType === "arpeggio") {
    return executeCommand({
      hooks,
      type: REMOVE_ARPEGGIO_V1,
      version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
      payload: { arpeggioId: target.selectedPerformanceMark.markId },
    });
  }

  return executeCommand({
    hooks,
    type: REMOVE_ARPEGGIO_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: { noteIds: target.noteIds.map(String) },
  });
}

export function setFullScoreArpeggioDirectionViaStore(
  hooks: FullScoreEditStoreHooks,
  direction: ArpeggioDirection
): CommitFullScoreArpeggioGlissandoResult {
  const { interaction, target, document } = contextOf(hooks);
  const availability = resolveFullScoreArpeggioCommands({
    layoutMode: "full",
    interaction,
    selectedArpeggioId:
      target.selectedPerformanceMark?.markType === "arpeggio"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.direction[direction]?.enabled) {
    return rejected(
      availability.direction[direction]?.disabledReason ??
        "Arpeggio direction unavailable"
    );
  }

  return executeCommand({
    hooks,
    type: SET_ARPEGGIO_DIRECTION_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: {
      direction,
      arpeggioId:
        target.selectedPerformanceMark?.markType === "arpeggio"
          ? target.selectedPerformanceMark.markId
          : null,
      noteIds: target.noteIds.map(String),
    },
  });
}

export function setFullScoreArpeggioStyleViaStore(
  hooks: FullScoreEditStoreHooks,
  style: ArpeggioStyle
): CommitFullScoreArpeggioGlissandoResult {
  const { interaction, target, document } = contextOf(hooks);
  const availability = resolveFullScoreArpeggioCommands({
    layoutMode: "full",
    interaction,
    selectedArpeggioId:
      target.selectedPerformanceMark?.markType === "arpeggio"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.style[style]?.enabled) {
    return rejected(
      availability.style[style]?.disabledReason ?? "Arpeggio style unavailable"
    );
  }

  return executeCommand({
    hooks,
    type: SET_ARPEGGIO_STYLE_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: {
      style,
      arpeggioId:
        target.selectedPerformanceMark?.markType === "arpeggio"
          ? target.selectedPerformanceMark.markId
          : null,
      noteIds: target.noteIds.map(String),
    },
  });
}

export function setFullScoreArpeggioSpansStavesViaStore(
  hooks: FullScoreEditStoreHooks,
  spansStaves: boolean
): CommitFullScoreArpeggioGlissandoResult {
  const { interaction, target, document } = contextOf(hooks);
  const availability = resolveFullScoreArpeggioCommands({
    layoutMode: "full",
    interaction,
    selectedArpeggioId:
      target.selectedPerformanceMark?.markType === "arpeggio"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.spansStaves.enabled) {
    return rejected(
      availability.spansStaves.disabledReason ??
        "Arpeggio spans-staves unavailable"
    );
  }

  return executeCommand({
    hooks,
    type: SET_ARPEGGIO_SPANS_STAVES_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: {
      spansStaves,
      arpeggioId:
        target.selectedPerformanceMark?.markType === "arpeggio"
          ? target.selectedPerformanceMark.markId
          : null,
      noteIds: target.noteIds.map(String),
      instrumentId: target.instrumentId
        ? String(target.instrumentId)
        : undefined,
    },
  });
}

export function applyFullScoreCreateGlissandoViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: GlissandoKind,
  options?: { lineStyle?: GlissandoLineStyle; text?: GlissandoText }
): CommitFullScoreArpeggioGlissandoResult {
  const { interaction, target, document } = contextOf(hooks);
  const availability = resolveFullScoreGlissandoCommands({
    layoutMode: "full",
    interaction,
    tracks: hooks.getTracks(),
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.add[kind]?.enabled) {
    return rejected(
      availability.add[kind]?.disabledReason ?? "Glissando unavailable"
    );
  }
  const payload = notePayload(hooks, target);
  if (!payload) return rejected("Glissando target unavailable");

  return executeCommand({
    hooks,
    type: CREATE_GLISSANDO_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: {
      ...payload,
      kind,
      lineStyle: options?.lineStyle,
      text: options?.text,
    },
  });
}

export function applyFullScoreRemoveGlissandoViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreArpeggioGlissandoResult {
  const { interaction, target, document } = contextOf(hooks);
  const availability = resolveFullScoreGlissandoCommands({
    layoutMode: "full",
    interaction,
    selectedGlissandoId:
      target.selectedPerformanceMark?.markType === "glissando"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.remove.enabled) {
    return rejected(
      availability.remove.disabledReason ?? "Glissando remove unavailable"
    );
  }

  if (target.selectedPerformanceMark?.markType === "glissando") {
    return executeCommand({
      hooks,
      type: REMOVE_GLISSANDO_V1,
      version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
      payload: { glissandoId: target.selectedPerformanceMark.markId },
    });
  }

  return executeCommand({
    hooks,
    type: REMOVE_GLISSANDO_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: { noteIds: target.noteIds.map(String) },
  });
}

export function setFullScoreGlissandoKindViaStore(
  hooks: FullScoreEditStoreHooks,
  kind: GlissandoKind
): CommitFullScoreArpeggioGlissandoResult {
  const { target } = contextOf(hooks);
  return executeCommand({
    hooks,
    type: SET_GLISSANDO_KIND_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: {
      kind,
      glissandoId:
        target.selectedPerformanceMark?.markType === "glissando"
          ? target.selectedPerformanceMark.markId
          : null,
      noteIds: target.noteIds.map(String),
    },
  });
}

export function setFullScoreGlissandoLineStyleViaStore(
  hooks: FullScoreEditStoreHooks,
  lineStyle: GlissandoLineStyle
): CommitFullScoreArpeggioGlissandoResult {
  const { interaction, target, document } = contextOf(hooks);
  const availability = resolveFullScoreGlissandoCommands({
    layoutMode: "full",
    interaction,
    selectedGlissandoId:
      target.selectedPerformanceMark?.markType === "glissando"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.lineStyle[lineStyle]?.enabled) {
    return rejected(
      availability.lineStyle[lineStyle]?.disabledReason ??
        "Glissando line style unavailable"
    );
  }

  return executeCommand({
    hooks,
    type: SET_GLISSANDO_LINE_STYLE_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: {
      lineStyle,
      glissandoId:
        target.selectedPerformanceMark?.markType === "glissando"
          ? target.selectedPerformanceMark.markId
          : null,
      noteIds: target.noteIds.map(String),
    },
  });
}

export function setFullScoreGlissandoTextViaStore(
  hooks: FullScoreEditStoreHooks,
  text: GlissandoText
): CommitFullScoreArpeggioGlissandoResult {
  const { interaction, target, document } = contextOf(hooks);
  const availability = resolveFullScoreGlissandoCommands({
    layoutMode: "full",
    interaction,
    selectedGlissandoId:
      target.selectedPerformanceMark?.markType === "glissando"
        ? target.selectedPerformanceMark.markId
        : null,
    orchestralDocument: document,
    scoreEditorFocused: true,
  });
  if (!availability.text[text]?.enabled) {
    return rejected(
      availability.text[text]?.disabledReason ?? "Glissando text unavailable"
    );
  }

  return executeCommand({
    hooks,
    type: SET_GLISSANDO_TEXT_V1,
    version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
    payload: {
      text,
      glissandoId:
        target.selectedPerformanceMark?.markType === "glissando"
          ? target.selectedPerformanceMark.markId
          : null,
      noteIds: target.noteIds.map(String),
    },
  });
}

export function deleteFullScoreSelectedArpeggioGlissandoViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreArpeggioGlissandoResult {
  const { target } = contextOf(hooks);
  if (target.selectedPerformanceMark?.markType === "arpeggio") {
    return applyFullScoreRemoveArpeggioViaStore(hooks);
  }
  if (target.selectedPerformanceMark?.markType === "glissando") {
    return applyFullScoreRemoveGlissandoViaStore(hooks);
  }
  return rejected("No arpeggio or glissando selected");
}
