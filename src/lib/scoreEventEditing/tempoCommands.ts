/**
 * Phase 3I.4 — Tempo mark / tempo transition command handlers.
 * Headless-safe. No React / Zustand / VexFlow / MIDI / playback imports.
 */

import {
  appliedEditResult,
  createEditCommandRegistry,
  registerEditCommandHandler,
  rejectedEditResult,
  type CommandBusHistoryState,
  type EditCommandEnvelope,
  type EditCommandHandler,
  type EditCommandHandlerCapabilities,
  type EditCommandRegistry,
  type EditCommandDiagnostic,
} from "@/lib/editing/commandBus";
import {
  SET_TEMPO_MARK_V1,
  UPDATE_TEMPO_MARK_V1,
  REMOVE_TEMPO_MARK_V1,
  CREATE_TEMPO_TRANSITION_V1,
  UPDATE_TEMPO_TRANSITION_V1,
  REMOVE_TEMPO_TRANSITION_V1,
  SCORE_EVENT_COMMAND_VERSION,
  type SetTempoMarkPayloadV1,
  type UpdateTempoMarkPayloadV1,
  type RemoveTempoMarkPayloadV1,
  type CreateTempoTransitionPayloadV1,
  type UpdateTempoTransitionPayloadV1,
  type RemoveTempoTransitionPayloadV1,
} from "./commands";
import { planTempoMarkChange } from "./planTempoMarkChange";
import { planUpdateTempoMark } from "./planUpdateTempoMark";
import { planRemoveTempoMark } from "./planRemoveTempoMark";
import {
  planCreateTempoTransition,
  planUpdateTempoTransition,
  planRemoveTempoTransition,
} from "./planTempoTransition";
import {
  applyTempoMarkChangePlan,
  applyUpdateTempoMarkPlan,
  applyRemoveTempoMarkPlan,
  applyTempoTransitionChangePlan,
  applyRemoveTempoTransitionPlan,
} from "./applyTempoPlans";
import { scoreEventChangeSetToEditChangeSet } from "./scoreEventChangeSetBridge";
import type { ScoreEventDiagnostic } from "./diagnostics";

export type SetTempoMarkCommandV1 = EditCommandEnvelope<
  typeof SET_TEMPO_MARK_V1,
  SetTempoMarkPayloadV1
>;
export type UpdateTempoMarkCommandV1 = EditCommandEnvelope<
  typeof UPDATE_TEMPO_MARK_V1,
  UpdateTempoMarkPayloadV1
>;
export type RemoveTempoMarkCommandV1 = EditCommandEnvelope<
  typeof REMOVE_TEMPO_MARK_V1,
  RemoveTempoMarkPayloadV1
>;
export type CreateTempoTransitionCommandV1 = EditCommandEnvelope<
  typeof CREATE_TEMPO_TRANSITION_V1,
  CreateTempoTransitionPayloadV1
>;
export type UpdateTempoTransitionCommandV1 = EditCommandEnvelope<
  typeof UPDATE_TEMPO_TRANSITION_V1,
  UpdateTempoTransitionPayloadV1
>;
export type RemoveTempoTransitionCommandV1 = EditCommandEnvelope<
  typeof REMOVE_TEMPO_TRANSITION_V1,
  RemoveTempoTransitionPayloadV1
>;

const CAPABILITIES: EditCommandHandlerCapabilities = {
  allowedSources: ["currentPart", "fullScore", "system", "import"],
  allowedSurfaces: ["headless", "currentPart"],
  requiresActiveInstrument: false,
  headlessSafe: true,
};

export const SET_TEMPO_MARK_HANDLER_CAPABILITIES = CAPABILITIES;
export const UPDATE_TEMPO_MARK_HANDLER_CAPABILITIES = CAPABILITIES;
export const REMOVE_TEMPO_MARK_HANDLER_CAPABILITIES = CAPABILITIES;
export const CREATE_TEMPO_TRANSITION_HANDLER_CAPABILITIES = CAPABILITIES;
export const UPDATE_TEMPO_TRANSITION_HANDLER_CAPABILITIES = CAPABILITIES;
export const REMOVE_TEMPO_TRANSITION_HANDLER_CAPABILITIES = CAPABILITIES;

function toCommandDiagnostics(
  commandId: string,
  diagnostics: readonly ScoreEventDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId: commandId as EditCommandDiagnostic["commandId"],
    message: d.message,
    entityIds: d.entityIds ? [...d.entityIds] : undefined,
  }));
}

export const setTempoMarkV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetTempoMarkCommandV1
> = {
  type: SET_TEMPO_MARK_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planTempoMarkChange({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planTempoMarkChange({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
      idFactory: context.idFactory,
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyTempoMarkChangePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const updateTempoMarkV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateTempoMarkCommandV1
> = {
  type: UPDATE_TEMPO_MARK_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planUpdateTempoMark({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planUpdateTempoMark({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyUpdateTempoMarkPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeTempoMarkV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveTempoMarkCommandV1
> = {
  type: REMOVE_TEMPO_MARK_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveTempoMark({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveTempoMark({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyRemoveTempoMarkPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const createTempoTransitionV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  CreateTempoTransitionCommandV1
> = {
  type: CREATE_TEMPO_TRANSITION_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planCreateTempoTransition({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planCreateTempoTransition({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
      idFactory: context.idFactory,
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyTempoTransitionChangePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const updateTempoTransitionV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateTempoTransitionCommandV1
> = {
  type: UPDATE_TEMPO_TRANSITION_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planUpdateTempoTransition({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planUpdateTempoTransition({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyTempoTransitionChangePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeTempoTransitionV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveTempoTransitionCommandV1
> = {
  type: REMOVE_TEMPO_TRANSITION_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveTempoTransition({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveTempoTransition({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyRemoveTempoTransitionPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerTempoHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setTempoMarkV1Handler);
  registerEditCommandHandler(registry, updateTempoMarkV1Handler);
  registerEditCommandHandler(registry, removeTempoMarkV1Handler);
  registerEditCommandHandler(registry, createTempoTransitionV1Handler);
  registerEditCommandHandler(registry, updateTempoTransitionV1Handler);
  registerEditCommandHandler(registry, removeTempoTransitionV1Handler);
}

export function createTempoRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerTempoHandlers(registry);
  return registry;
}
