/**
 * Phase 3J.9 — Apply engraving-layout commands to music store.
 * UI → profile resolution → surface policy → command → EditTransaction → history → ChangeSet.
 * No direct Zustand layout mutation outside the command bus.
 */

import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import {
  asEditRevision,
  createStorePushHistoryAdapter,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  createLayoutCommandTransaction,
  runFullScoreLayoutTransaction,
} from "@/lib/editing/commandBus/fullScoreLayoutAdapter";
import {
  ENGRAVING_COMMAND_VERSION,
  type EngravingCommandType,
} from "@/lib/engravingLayoutEditing";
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
import { deriveEngravingLayoutInvalidation } from "./layoutInvalidation";

export type CommitFullScoreLayoutResult = {
  status: "applied" | "rejected";
  diagnostics: { code: string; message: string }[];
  singleTransaction: true;
  redoDoesNotReplan: true;
  noDirectStoreMutation: true;
};

export type LayoutStoreHooks = FullScoreEditStoreHooks;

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
  code = "LAYOUT_UI_REJECTED"
): CommitFullScoreLayoutResult {
  setFullScoreInputDiagnostic(message);
  return {
    status: "rejected",
    diagnostics: [{ code, message }],
    singleTransaction: true,
    redoDoesNotReplan: true,
    noDirectStoreMutation: true,
  };
}

function snapshotFrom(
  hooks: LayoutStoreHooks,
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
    layoutProfiles: document.layoutProfiles,
    engravingDirectives: document.engravingDirectives,
    pageTemplates: document.pageTemplates,
  };
}

function documentFromState(
  document: OrchestralScoreDocument,
  state: CommandBusHistoryState
): OrchestralScoreDocument {
  return {
    ...document,
    timeline: state.timeline ?? document.timeline,
    layoutProfiles: state.layoutProfiles
      ? [...state.layoutProfiles]
      : document.layoutProfiles,
    engravingDirectives: state.engravingDirectives
      ? [...state.engravingDirectives]
      : document.engravingDirectives,
    pageTemplates: state.pageTemplates
      ? [...state.pageTemplates]
      : document.pageTemplates,
  };
}

export function commitEngravingLayoutCommandToStore(
  hooks: LayoutStoreHooks,
  input: {
    type: EngravingCommandType | string;
    payload: unknown;
    surface?: "fullScore" | "currentPart";
  }
): CommitFullScoreLayoutResult {
  const document = hooks.getDocument();
  if (!document) {
    return rejected("No orchestral document");
  }

  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const snapshot = snapshotFrom(hooks, document);
  const historyAdapter = createStorePushHistoryAdapter({
    captureBeforeMutation: () => hooks.pushHistory(),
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

  const transaction = createLayoutCommandTransaction({
    type: input.type,
    version: ENGRAVING_COMMAND_VERSION,
    payload: input.payload,
    revision,
    source: input.surface === "currentPart" ? "currentPart" : "fullScore",
  });

  const result = runFullScoreLayoutTransaction({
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
    surface: input.surface ?? "fullScore",
    currentRevision: revision,
  });

  if (result.status !== "applied") {
    const diagnostics = mapDiagnostics(
      result.transactionResult.diagnostics ?? []
    );
    setFullScoreInputDiagnostic(diagnostics[0]?.message ?? "Rejected");
    return {
      status: "rejected",
      diagnostics,
      singleTransaction: true,
      redoDoesNotReplan: true,
      noDirectStoreMutation: true,
    };
  }

  deriveEngravingLayoutInvalidation({
    changeSet: result.transactionResult.changeSet,
    orderedMeasureIds: document.timeline.measures.map((m) => m.id),
    systemMapping,
  });

  const nextDoc = documentFromState(document, result.state);
  hooks.setScoreState({
    tracks: result.state.tracks,
    scoreEvents: result.state.scoreEvents,
    orchestralDocument: nextDoc,
  });
  const changeSet = result.transactionResult.changeSet;
  const afterRevision = getCurrentPartPilotEditRevision();
  recordFullScoreInputHistoryApplied({
    changeSet,
    systemMapping: {
      ...systemMapping,
      reliable: true,
      allSystemIds:
        result.invalidationPlan.affectedSystemIds.length > 0
          ? result.invalidationPlan.affectedSystemIds
          : systemMapping.allSystemIds,
    },
    beforeRevision: Math.max(0, afterRevision - 1),
    afterRevision,
    noteIds: changeSet.noteIds.map(String),
  });
  setFullScoreInputDiagnostic(null);
  hooks.runValidation();

  return {
    status: "applied",
    diagnostics: mapDiagnostics(result.transactionResult.diagnostics ?? []),
    singleTransaction: true,
    redoDoesNotReplan: true,
    noDirectStoreMutation: true,
  };
}
