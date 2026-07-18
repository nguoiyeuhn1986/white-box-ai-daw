/**
 * Phase 3I.8 — Staff meter context command handlers.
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
  SET_STAFF_METER_CONTEXTS_V1,
  REMOVE_STAFF_METER_CONTEXT_V1,
  SCORE_EVENT_COMMAND_VERSION,
  type SetStaffMeterContextsPayloadV1,
  type RemoveStaffMeterContextPayloadV1,
} from "./commands";
import {
  planSetStaffMeterContexts,
  planRemoveStaffMeterContext,
} from "./planStaffMeterContext";
import {
  applyStaffMeterContextPlan,
  applyRemoveStaffMeterContextPlan,
} from "./applyStaffMeterContextPlans";
import { scoreEventChangeSetToEditChangeSet } from "./scoreEventChangeSetBridge";
import type { ScoreEventDiagnostic } from "./diagnostics";

export type SetStaffMeterContextsCommandV1 = EditCommandEnvelope<
  typeof SET_STAFF_METER_CONTEXTS_V1,
  SetStaffMeterContextsPayloadV1
>;
export type RemoveStaffMeterContextCommandV1 = EditCommandEnvelope<
  typeof REMOVE_STAFF_METER_CONTEXT_V1,
  RemoveStaffMeterContextPayloadV1
>;

const CAPABILITIES: EditCommandHandlerCapabilities = {
  allowedSources: ["currentPart", "fullScore", "system", "import"],
  allowedSurfaces: ["headless", "currentPart"],
  requiresActiveInstrument: false,
  headlessSafe: true,
};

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

export const setStaffMeterContextsV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetStaffMeterContextsCommandV1
> = {
  type: SET_STAFF_METER_CONTEXTS_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetStaffMeterContexts({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetStaffMeterContexts({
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
      applyStaffMeterContextPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeStaffMeterContextV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveStaffMeterContextCommandV1
> = {
  type: REMOVE_STAFF_METER_CONTEXT_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveStaffMeterContext({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveStaffMeterContext({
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
      applyRemoveStaffMeterContextPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerStaffMeterContextHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setStaffMeterContextsV1Handler);
  registerEditCommandHandler(registry, removeStaffMeterContextV1Handler);
}

export function createStaffMeterContextRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerStaffMeterContextHandlers(registry);
  return registry;
}
