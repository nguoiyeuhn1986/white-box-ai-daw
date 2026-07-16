/**
 * Phase 3E.2 — COPY_SELECTION_V1 and CUT_SELECTION_V1.
 *
 * Copy is a query-style command: produces a ClipboardFragment, never mutates
 * score state, history, revision, or render invalidation.
 *
 * Cut builds a fragment, then deletes via Phase 3D multi-scope DELETE reuse.
 * Clipboard store writes happen only in the orchestration helpers after success.
 *
 * Handlers/executors stay pure — no React, Zustand, DOM, VexFlow, or OS clipboard.
 */

import {
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createSequentialEditingIdFactory,
  EMPTY_EDIT_CHANGE_SET,
  EMPTY_EDIT_INVALIDATION_PLAN,
  registerFullScoreDeleteHandlers,
  type CommandBusHistoryState,
  type EditChangeSet,
  type EditCommandContext,
  type EditCommandDiagnostic,
  type EditCommandEnvelope,
  type EditCommandId,
  type EditCommandSource,
  type EditHistoryAdapter,
  type EditInvalidationPlan,
  type EditSystemMapping,
  type EditCommandRegistry,
} from "@/lib/editing/commandBus";
import {
  executeFullScoreMultiScopeEdit,
  planFullScoreMultiScopeEdit,
} from "@/lib/fullScoreEditing";
import {
  buildClipboardFragmentFromScope,
} from "./buildFragmentFromScope";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";
import type { ClipboardFragmentStore } from "./fragmentStore";
import { clipboardStaleSelectionDiagnostic } from "./clipboardHistorySync";
import {
  mutationTargetFromClipboardSelectionScope,
  normalizeClipboardSelectionScope,
  type ClipboardSelectionScope,
} from "./selectionScope";
import type { ClipboardFragment } from "./types";
import type { MeasureId } from "@/types/orchestralScore";

export const COPY_SELECTION_V1 = "COPY_SELECTION_V1" as const;
export const CUT_SELECTION_V1 = "CUT_SELECTION_V1" as const;
export const CLIPBOARD_SELECTION_COMMAND_VERSION = 1 as const;

export type CopySelectionPayloadV1 = {
  scope: ClipboardSelectionScope;
  includeSupportedMetadata: boolean;
  metadataPolicy?: import("./metadataPolicy").ClipboardMetadataPolicy;
  sourceDocumentId?: string;
};

export type CutSelectionPayloadV1 = {
  scope: ClipboardSelectionScope;
  includeSupportedMetadata: boolean;
  metadataPolicy?: import("./metadataPolicy").ClipboardMetadataPolicy;
  sourceDocumentId?: string;
  deletionMode?: "selectedNotes" | "wholeChord";
};

export type CopySelectionCommandV1 = EditCommandEnvelope<
  typeof COPY_SELECTION_V1,
  CopySelectionPayloadV1
>;

export type CutSelectionCommandV1 = EditCommandEnvelope<
  typeof CUT_SELECTION_V1,
  CutSelectionPayloadV1
>;

export type CopySelectionResult = {
  status: "applied" | "rejected";
  /** Always the input state reference — copy never mutates score. */
  state: CommandBusHistoryState;
  fragment: ClipboardFragment | null;
  changeSet: EditChangeSet;
  diagnostics: EditCommandDiagnostic[];
  historyEntryCreated: false;
  revisionIncremented: false;
  invalidationPlan: EditInvalidationPlan;
  command: CopySelectionCommandV1;
};

export type CutSelectionResult = {
  status: "applied" | "rejected";
  state: CommandBusHistoryState;
  /** Present only when deletion succeeded — publish to clipboard after. */
  fragment: ClipboardFragment | null;
  changeSet: EditChangeSet;
  diagnostics: EditCommandDiagnostic[];
  historyEntryCreated: boolean;
  revisionIncremented: boolean;
  invalidationPlan: EditInvalidationPlan;
  command: CutSelectionCommandV1;
};

export type ClipboardCommandMeasures = readonly {
  id: MeasureId;
  order: number;
}[];

function toEditDiagnostics(
  commandId: EditCommandId,
  diagnostics: readonly ClipboardDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId,
    message: d.message,
    entityIds: d.entityIds,
  }));
}

function createCopyEnvelope(
  payload: CopySelectionPayloadV1,
  source: EditCommandSource,
  idFactory = createSequentialEditingIdFactory({ prefix: "copy" })
): CopySelectionCommandV1 {
  return createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: COPY_SELECTION_V1,
    version: CLIPBOARD_SELECTION_COMMAND_VERSION,
    source,
    payload,
  });
}

function createCutEnvelope(
  payload: CutSelectionPayloadV1,
  source: EditCommandSource,
  idFactory = createSequentialEditingIdFactory({ prefix: "cut" })
): CutSelectionCommandV1 {
  return createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: CUT_SELECTION_V1,
    version: CLIPBOARD_SELECTION_COMMAND_VERSION,
    source,
    payload,
  });
}

export type ExecuteCopySelectionInput = {
  state: Readonly<CommandBusHistoryState>;
  payload: CopySelectionPayloadV1;
  source?: EditCommandSource;
  measures?: ClipboardCommandMeasures;
  measureBeats?: number;
  command?: CopySelectionCommandV1;
};

/**
 * Query-style COPY_SELECTION_V1 execution.
 * Does not mutate state, history, revision, or invalidation.
 */
export function executeCopySelectionV1(
  input: ExecuteCopySelectionInput
): CopySelectionResult {
  const command =
    input.command ??
    createCopyEnvelope(input.payload, input.source ?? "system");
  const state = input.state as CommandBusHistoryState;

  const { scope, diagnostics: scopeDiags } = normalizeClipboardSelectionScope(
    input.payload.scope
  );
  if (scopeDiags.some((d) => d.severity === "error")) {
    return {
      status: "rejected",
      state,
      fragment: null,
      changeSet: EMPTY_EDIT_CHANGE_SET,
      diagnostics: toEditDiagnostics(command.id, scopeDiags),
      historyEntryCreated: false,
      revisionIncremented: false,
      invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      command,
    };
  }

  const built = buildClipboardFragmentFromScope({
    state,
    scope,
    includeSupportedMetadata: input.payload.includeSupportedMetadata,
    metadataPolicy: input.payload.metadataPolicy,
    measures: input.measures,
    measureBeats: input.measureBeats,
    sourceDocumentId: input.payload.sourceDocumentId,
  });

  if (!built.ok || !built.fragment) {
    return {
      status: "rejected",
      state,
      fragment: null,
      changeSet: EMPTY_EDIT_CHANGE_SET,
      diagnostics: toEditDiagnostics(command.id, built.diagnostics),
      historyEntryCreated: false,
      revisionIncremented: false,
      invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      command,
    };
  }

  return {
    status: "applied",
    state,
    fragment: built.fragment,
    changeSet: EMPTY_EDIT_CHANGE_SET,
    diagnostics: toEditDiagnostics(command.id, built.diagnostics),
    historyEntryCreated: false,
    revisionIncremented: false,
    invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
    command,
  };
}

export type ExecuteCutSelectionInput = {
  state: Readonly<CommandBusHistoryState>;
  payload: CutSelectionPayloadV1;
  source?: EditCommandSource;
  measures?: ClipboardCommandMeasures;
  measureBeats?: number;
  context?: Readonly<EditCommandContext>;
  registry?: EditCommandRegistry<CommandBusHistoryState>;
  historyAdapter: EditHistoryAdapter;
  systemMapping?: EditSystemMapping;
  command?: CutSelectionCommandV1;
  /**
   * Live UI selection revision. When set and different from
   * payload.scope.sourceSelectionRevision, cut rejects as stale.
   */
  currentSelectionRevision?: number;
};

function defaultDeleteRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  const registered = registerFullScoreDeleteHandlers(registry);
  if (!registered.ok) {
    throw new Error("Failed to register Full Score delete handlers for cut");
  }
  return registry;
}

/**
 * CUT_SELECTION_V1: build fragment → atomic DELETE via Phase 3D multi-scope path.
 * Does not write the clipboard store — caller must commit after success.
 */
export function executeCutSelectionV1(
  input: ExecuteCutSelectionInput
): CutSelectionResult {
  const idFactory = createSequentialEditingIdFactory({ prefix: "cut" });
  const command =
    input.command ??
    createCutEnvelope(input.payload, input.source ?? "system", idFactory);
  const state = input.state as CommandBusHistoryState;

  const { scope, diagnostics: scopeDiags } = normalizeClipboardSelectionScope(
    input.payload.scope
  );
  if (scopeDiags.some((d) => d.severity === "error")) {
    return {
      status: "rejected",
      state,
      fragment: null,
      changeSet: EMPTY_EDIT_CHANGE_SET,
      diagnostics: toEditDiagnostics(command.id, scopeDiags),
      historyEntryCreated: false,
      revisionIncremented: false,
      invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      command,
    };
  }

  const built = buildClipboardFragmentFromScope({
    state,
    scope,
    includeSupportedMetadata: input.payload.includeSupportedMetadata,
    metadataPolicy: input.payload.metadataPolicy,
    measures: input.measures,
    measureBeats: input.measureBeats,
    sourceDocumentId: input.payload.sourceDocumentId,
  });

  if (!built.ok || !built.fragment) {
    return {
      status: "rejected",
      state,
      fragment: null,
      changeSet: EMPTY_EDIT_CHANGE_SET,
      diagnostics: toEditDiagnostics(command.id, built.diagnostics),
      historyEntryCreated: false,
      revisionIncremented: false,
      invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      command,
    };
  }

  // Hold fragment locally — publish only after successful deletion.
  const pendingFragment = built.fragment;
  const mutationTarget = mutationTargetFromClipboardSelectionScope(scope);
  const context =
    input.context ??
    createEditCommandContext({
      surface: "headless",
      currentRevision: state.editRevision,
      readOnly: false,
      idFactory,
      measures: input.measures ? [...input.measures] : undefined,
      measureBeats: input.measureBeats,
    });

  const plan = planFullScoreMultiScopeEdit({
    mutationTarget,
    operation: {
      type: "delete",
      deletionMode: input.payload.deletionMode ?? "selectedNotes",
    },
    currentRevision: asEditRevision(Number(state.editRevision)),
    idFactory,
    currentSelectionRevision:
      input.currentSelectionRevision ?? scope.sourceSelectionRevision,
  });

  const registry = input.registry ?? defaultDeleteRegistry();
  const deleteResult = executeFullScoreMultiScopeEdit({
    plan,
    currentState: state,
    context,
    registry,
    historyAdapter: input.historyAdapter,
    systemMapping: input.systemMapping,
  });

  if (deleteResult.status !== "applied") {
    const cutDiag: EditCommandDiagnostic = {
      code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_CUT_DELETE_FAILED,
      severity: "error",
      commandId: command.id,
      message: "Cut deletion failed; score and clipboard left unchanged",
    };
    const stale = deleteResult.diagnostics.some(
      (d) => d.code === "MULTI_EDIT_STALE_SELECTION"
    )
      ? [
          {
            ...clipboardStaleSelectionDiagnostic(
              Number(scope.sourceSelectionRevision ?? -1),
              Number(
                input.currentSelectionRevision ??
                  scope.sourceSelectionRevision ??
                  -1
              )
            ),
            commandId: command.id,
          } satisfies EditCommandDiagnostic,
        ]
      : [];
    return {
      status: "rejected",
      state,
      fragment: null,
      changeSet: EMPTY_EDIT_CHANGE_SET,
      diagnostics: [
        ...toEditDiagnostics(command.id, built.diagnostics),
        cutDiag,
        ...stale,
        ...deleteResult.diagnostics,
      ],
      historyEntryCreated: false,
      revisionIncremented: false,
      invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      command,
    };
  }

  return {
    status: "applied",
    state: deleteResult.state,
    fragment: pendingFragment,
    changeSet: deleteResult.transactionResult.changeSet,
    diagnostics: [
      ...toEditDiagnostics(command.id, built.diagnostics),
      ...deleteResult.diagnostics,
    ],
    historyEntryCreated: deleteResult.historyEntryCreated,
    revisionIncremented: deleteResult.revisionIncremented,
    invalidationPlan: deleteResult.invalidationPlan,
    command,
  };
}

/**
 * Orchestration: commit copy fragment to the clipboard store after success.
 * Score state is never written here.
 */
export function commitCopySelectionToClipboard(
  result: CopySelectionResult,
  store: ClipboardFragmentStore
): void {
  if (result.status === "applied" && result.fragment) {
    store.write(result.fragment);
  }
}

/**
 * Orchestration: commit cut fragment only after successful deletion.
 * On rejection the store is left untouched.
 */
export function commitCutSelectionToClipboard(
  result: CutSelectionResult,
  store: ClipboardFragmentStore
): void {
  if (result.status === "applied" && result.fragment) {
    store.write(result.fragment);
  }
}

/** Convenience: execute copy and commit to store when applied. */
export function runCopySelectionWithClipboard(
  input: ExecuteCopySelectionInput,
  store: ClipboardFragmentStore
): CopySelectionResult {
  const result = executeCopySelectionV1(input);
  commitCopySelectionToClipboard(result, store);
  return result;
}

/** Convenience: execute cut and commit to store only after successful delete. */
export function runCutSelectionWithClipboard(
  input: ExecuteCutSelectionInput,
  store: ClipboardFragmentStore
): CutSelectionResult {
  const result = executeCutSelectionV1(input);
  commitCutSelectionToClipboard(result, store);
  return result;
}

/** Serialize helper for tests / envelopes. */
export function createCopySelectionCommand(
  payload: CopySelectionPayloadV1,
  source: EditCommandSource = "system"
): CopySelectionCommandV1 {
  return createCopyEnvelope(payload, source);
}

export function createCutSelectionCommand(
  payload: CutSelectionPayloadV1,
  source: EditCommandSource = "system"
): CutSelectionCommandV1 {
  return createCutEnvelope(payload, source);
}
