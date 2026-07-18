/**
 * Phase 3H.6 — SET doubling / ADD / UPDATE / REMOVE instrument-change handlers.
 */

import {
  appliedEditResult,
  registerEditCommandHandler,
  rejectedEditResult,
  type CommandBusHistoryState,
  type EditCommandEnvelope,
  type EditCommandHandler,
  type EditCommandRegistry,
  type EditCommandDiagnostic,
} from "@/lib/editing/commandBus";
import {
  SET_INSTRUMENT_DOUBLING_V1,
  ADD_INSTRUMENT_CHANGE_V1,
  UPDATE_INSTRUMENT_CHANGE_V1,
  REMOVE_INSTRUMENT_CHANGE_V1,
  TOPOLOGY_COMMAND_VERSION,
  type SetInstrumentDoublingPayloadV1,
  type AddInstrumentChangePayloadV1,
  type UpdateInstrumentChangePayloadV1,
  type RemoveInstrumentChangePayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  applySetInstrumentDoublingPlan,
  applyAddInstrumentChangePlan,
  applyUpdateInstrumentChangePlan,
  applyRemoveInstrumentChangePlan,
} from "./applyDoublingChangePlans";
import { planSetInstrumentDoubling } from "./planSetInstrumentDoubling";
import { planAddInstrumentChange } from "./planAddInstrumentChange";
import { planUpdateInstrumentChange } from "./planUpdateInstrumentChange";
import { planRemoveInstrumentChange } from "./planRemoveInstrumentChange";
import { topologyChangeSetToEditChangeSet } from "./topologyChangeSetBridge";
import type { ScoreTopologySnapshot } from "./scoreTopologySnapshot";
import { ADD_INSTRUMENT_HANDLER_CAPABILITIES } from "./addInstrumentCommand";

const CAPABILITIES = ADD_INSTRUMENT_HANDLER_CAPABILITIES;

function toCommandDiagnostics(
  commandId: string,
  diagnostics: readonly TopologyDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId: commandId as EditCommandDiagnostic["commandId"],
    message: d.message,
    entityIds: d.entityIds ? [...d.entityIds] : undefined,
  }));
}

function scoreDoc(context: {
  scoreDocument?: Partial<ScoreTopologySnapshot>;
}) {
  return context.scoreDocument;
}

function fail(
  state: CommandBusHistoryState,
  commandId: string,
  diagnostics: readonly TopologyDiagnostic[],
  fallback: string
) {
  return rejectedEditResult(
    state,
    toCommandDiagnostics(
      commandId,
      diagnostics.length > 0
        ? diagnostics
        : [
            {
              code: TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_EDIT_UNSUPPORTED,
              severity: "error",
              message: fallback,
            },
          ]
    )
  );
}

export type SetInstrumentDoublingCommandV1 = EditCommandEnvelope<
  typeof SET_INSTRUMENT_DOUBLING_V1,
  SetInstrumentDoublingPayloadV1
>;

export const setInstrumentDoublingV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetInstrumentDoublingCommandV1
> = {
  type: SET_INSTRUMENT_DOUBLING_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planSetInstrumentDoubling({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },
  execute(state, command, context) {
    const planned = planSetInstrumentDoubling({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        idFactory: context.idFactory,
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return fail(
        state,
        String(command.id),
        planned.diagnostics,
        "Set instrument doubling plan failed"
      );
    }
    return appliedEditResult(
      applySetInstrumentDoublingPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type AddInstrumentChangeCommandV1 = EditCommandEnvelope<
  typeof ADD_INSTRUMENT_CHANGE_V1,
  AddInstrumentChangePayloadV1
>;

export const addInstrumentChangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AddInstrumentChangeCommandV1
> = {
  type: ADD_INSTRUMENT_CHANGE_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planAddInstrumentChange({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },
  execute(state, command, context) {
    const planned = planAddInstrumentChange({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        idFactory: context.idFactory,
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return fail(
        state,
        String(command.id),
        planned.diagnostics,
        "Add instrument change plan failed"
      );
    }
    return appliedEditResult(
      applyAddInstrumentChangePlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type UpdateInstrumentChangeCommandV1 = EditCommandEnvelope<
  typeof UPDATE_INSTRUMENT_CHANGE_V1,
  UpdateInstrumentChangePayloadV1
>;

export const updateInstrumentChangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateInstrumentChangeCommandV1
> = {
  type: UPDATE_INSTRUMENT_CHANGE_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planUpdateInstrumentChange({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },
  execute(state, command, context) {
    const planned = planUpdateInstrumentChange({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return fail(
        state,
        String(command.id),
        planned.diagnostics,
        "Update instrument change plan failed"
      );
    }
    return appliedEditResult(
      applyUpdateInstrumentChangePlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type RemoveInstrumentChangeCommandV1 = EditCommandEnvelope<
  typeof REMOVE_INSTRUMENT_CHANGE_V1,
  RemoveInstrumentChangePayloadV1
>;

export const removeInstrumentChangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveInstrumentChangeCommandV1
> = {
  type: REMOVE_INSTRUMENT_CHANGE_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planRemoveInstrumentChange({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },
  execute(state, command, context) {
    const planned = planRemoveInstrumentChange({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return fail(
        state,
        String(command.id),
        planned.diagnostics,
        "Remove instrument change plan failed"
      );
    }
    return appliedEditResult(
      applyRemoveInstrumentChangePlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

function registerOne(
  registry: EditCommandRegistry<CommandBusHistoryState>,
  handler: EditCommandHandler<
    CommandBusHistoryState,
    EditCommandEnvelope<string, unknown>
  >
) {
  return registerEditCommandHandler(registry, handler);
}

export function registerDoublingChangeHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerOne(
    registry,
    setInstrumentDoublingV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
  registerOne(
    registry,
    addInstrumentChangeV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
  registerOne(
    registry,
    updateInstrumentChangeV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
  registerOne(
    registry,
    removeInstrumentChangeV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}

export const SET_INSTRUMENT_DOUBLING_HANDLER_CAPABILITIES = CAPABILITIES;
export const ADD_INSTRUMENT_CHANGE_HANDLER_CAPABILITIES = CAPABILITIES;
export const UPDATE_INSTRUMENT_CHANGE_HANDLER_CAPABILITIES = CAPABILITIES;
export const REMOVE_INSTRUMENT_CHANGE_HANDLER_CAPABILITIES = CAPABILITIES;
