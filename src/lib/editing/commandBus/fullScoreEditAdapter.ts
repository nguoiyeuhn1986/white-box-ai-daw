/**
 * Phase 3D.7 — UI/store adapter for Full Score multi-scope edit commands.
 *
 * Registers mutation handlers and runs planned transactions through
 * executeFullScoreMultiScopeEdit. Handlers remain pure; this module is the
 * side-effect boundary for history + revision.
 */

import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type {
  InstrumentId,
  MeasureId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import type { FullScoreInputRoutingDocument } from "@/lib/fullScoreInput/resolveInputRouting";
import {
  executeFullScoreMultiScopeEdit,
  type ExecuteFullScoreMultiScopeEditResult,
  type FullScoreEditTransactionPlan,
} from "@/lib/fullScoreEditing";
import {
  getCurrentPartPilotEditRevision,
  setCurrentPartPilotEditRevision,
} from "./currentPartPilotDiagnostics";
import {
  createStorePushHistoryAdapter,
  commandBusStateFromNotationSnapshot,
} from "./currentPartPilotAdapter";
import {
  createEditCommandContext,
  createSequentialEditingIdFactory,
} from "./envelope";
import { registerFullScoreDeleteHandlers } from "./fullScoreDeleteCommands";
import { registerFullScoreInsertHandlers } from "./fullScoreInsertCommands";
import { registerFullScoreRepitchHandlers } from "./fullScoreRepitchCommands";
import { registerFullScoreRhythmicHandlers } from "./fullScoreRhythmicCommands";
import { registerFullScoreReassignHandlers } from "./fullScoreReassignCommands";
import type { EditHistoryAdapter } from "./historyAdapter";
import type { CommandBusHistoryState } from "./historyState";
import { asEditRevision } from "./ids";
import type { EditSystemMapping } from "./invalidationPlan";
import {
  createEditCommandRegistry,
  type EditCommandRegistry,
} from "./registry";
import type { EditSideEffectAdapter } from "./sideEffects";
import type { EditCommandDiagnostic, EditCommandSource } from "./types";

export type FullScoreEditDocumentSlice = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings"
>;

/**
 * Register insert + delete/repitch/rhythmic/reassign handlers on one registry.
 */
export function registerAllFullScoreMutationHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const insert = registerFullScoreInsertHandlers(registry);
  if (!insert.ok) return insert;
  const del = registerFullScoreDeleteHandlers(registry);
  if (!del.ok) return del;
  const repitch = registerFullScoreRepitchHandlers(registry);
  if (!repitch.ok) return repitch;
  const rhythmic = registerFullScoreRhythmicHandlers(registry);
  if (!rhythmic.ok) return rhythmic;
  return registerFullScoreReassignHandlers(registry);
}

/** Register only the Phase 3D.2–3D.5 mutation handlers (no insert). */
export function registerFullScoreEditMutationHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const del = registerFullScoreDeleteHandlers(registry);
  if (!del.ok) return del;
  const repitch = registerFullScoreRepitchHandlers(registry);
  if (!repitch.ok) return repitch;
  const rhythmic = registerFullScoreRhythmicHandlers(registry);
  if (!rhythmic.ok) return rhythmic;
  return registerFullScoreReassignHandlers(registry);
}

let sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
registerAllFullScoreMutationHandlers(sharedRegistry);

export function getFullScoreEditRegistry() {
  return sharedRegistry;
}

/** Test helper: reset registry to a fresh instance with all FS mutation handlers. */
export function resetFullScoreEditRegistryForTests(): void {
  sharedRegistry = createEditCommandRegistry<CommandBusHistoryState>();
  registerAllFullScoreMutationHandlers(sharedRegistry);
}

export type RunFullScoreMultiScopeEditTransactionInput = {
  snapshot: NotationHistorySnapshot;
  scoreDocument: FullScoreEditDocumentSlice | FullScoreInputRoutingDocument;
  voiceDefinitions?: readonly NotationVoiceDefinition[];
  measures?: readonly { id: MeasureId; order: number }[];
  measureBeats?: number;
  plan: FullScoreEditTransactionPlan;
  historyAdapter: EditHistoryAdapter;
  sideEffects?: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
  activeInstrumentId?: InstrumentId;
  source?: EditCommandSource;
  currentRevision?: ReturnType<typeof asEditRevision>;
  registry?: EditCommandRegistry<CommandBusHistoryState>;
};

/**
 * Execute a planned multi-instrument Full Score edit on surface `"fullScore"`.
 * Rejected plans / handler failures leave history and revision untouched.
 */
export function runFullScoreMultiScopeEditTransaction(
  input: RunFullScoreMultiScopeEditTransactionInput
): ExecuteFullScoreMultiScopeEditResult {
  const revision =
    input.currentRevision ??
    asEditRevision(getCurrentPartPilotEditRevision());
  const currentState = commandBusStateFromNotationSnapshot(
    input.snapshot,
    revision
  );
  const idFactory = createSequentialEditingIdFactory({
    prefix: "fs-edit",
    start: Number(revision) * 1000 + 1,
  });

  const payloadInstrument =
    (
      input.plan.transaction?.commands[0]?.payload as
        | { instrumentId?: InstrumentId }
        | undefined
    )?.instrumentId ?? undefined;

  const context = createEditCommandContext({
    surface: "fullScore",
    currentRevision: revision,
    readOnly: false,
    idFactory,
    activeInstrumentId: input.activeInstrumentId ?? payloadInstrument,
    scoreDocument: input.scoreDocument as FullScoreEditDocumentSlice,
    voiceDefinitions: input.voiceDefinitions,
    measures: input.measures,
    measureBeats: input.measureBeats,
  });

  const result = executeFullScoreMultiScopeEdit({
    plan: input.plan,
    currentState,
    context,
    registry: input.registry ?? sharedRegistry,
    historyAdapter: input.historyAdapter,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });

  if (result.revisionIncremented) {
    setCurrentPartPilotEditRevision(Number(result.state.editRevision));
  }

  return result;
}

export { createStorePushHistoryAdapter };
