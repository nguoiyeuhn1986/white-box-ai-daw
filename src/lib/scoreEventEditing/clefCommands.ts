/**
 * Phase 3I.5 — Clef change command handlers.
 * Headless-safe. No React / Zustand / VexFlow / MIDI / playback imports.
 * Never moves notes or alters stored concert pitch.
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
  ADD_CLEF_CHANGE_V1,
  UPDATE_CLEF_CHANGE_V1,
  REMOVE_CLEF_CHANGE_V1,
  SCORE_EVENT_COMMAND_VERSION,
  type AddClefChangePayloadV1,
  type UpdateClefChangePayloadV1,
  type RemoveClefChangePayloadV1,
} from "./commands";
import { planAddClefChange } from "./planAddClefChange";
import { planUpdateClefChange } from "./planUpdateClefChange";
import { planRemoveClefChange } from "./planRemoveClefChange";
import {
  applyAddClefChangePlan,
  applyUpdateClefChangePlan,
  applyRemoveClefChangePlan,
} from "./applyClefPlans";
import { scoreEventChangeSetToEditChangeSet } from "./scoreEventChangeSetBridge";
import type { ScoreEventDiagnostic } from "./diagnostics";

export type AddClefChangeCommandV1 = EditCommandEnvelope<
  typeof ADD_CLEF_CHANGE_V1,
  AddClefChangePayloadV1
>;
export type UpdateClefChangeCommandV1 = EditCommandEnvelope<
  typeof UPDATE_CLEF_CHANGE_V1,
  UpdateClefChangePayloadV1
>;
export type RemoveClefChangeCommandV1 = EditCommandEnvelope<
  typeof REMOVE_CLEF_CHANGE_V1,
  RemoveClefChangePayloadV1
>;

const CAPABILITIES: EditCommandHandlerCapabilities = {
  allowedSources: ["currentPart", "fullScore", "system", "import"],
  allowedSurfaces: ["headless", "currentPart"],
  requiresActiveInstrument: false,
  headlessSafe: true,
};

export const ADD_CLEF_CHANGE_HANDLER_CAPABILITIES = CAPABILITIES;
export const UPDATE_CLEF_CHANGE_HANDLER_CAPABILITIES = CAPABILITIES;
export const REMOVE_CLEF_CHANGE_HANDLER_CAPABILITIES = CAPABILITIES;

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

export const addClefChangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AddClefChangeCommandV1
> = {
  type: ADD_CLEF_CHANGE_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planAddClefChange({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planAddClefChange({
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
      applyAddClefChangePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const updateClefChangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateClefChangeCommandV1
> = {
  type: UPDATE_CLEF_CHANGE_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planUpdateClefChange({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planUpdateClefChange({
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
      applyUpdateClefChangePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeClefChangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveClefChangeCommandV1
> = {
  type: REMOVE_CLEF_CHANGE_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveClefChange({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveClefChange({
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
      applyRemoveClefChangePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerClefHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, addClefChangeV1Handler);
  registerEditCommandHandler(registry, updateClefChangeV1Handler);
  registerEditCommandHandler(registry, removeClefChangeV1Handler);
}

export function createClefRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerClefHandlers(registry);
  return registry;
}
