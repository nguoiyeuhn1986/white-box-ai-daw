/**
 * Phase 4.6 — CREATE / UPDATE / REMOVE part definition handlers.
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
  CREATE_PART_DEFINITION_V1,
  UPDATE_PART_DEFINITION_V1,
  REMOVE_PART_DEFINITION_V1,
  TOPOLOGY_COMMAND_VERSION,
  type CreatePartDefinitionPayloadV1,
  type UpdatePartDefinitionPayloadV1,
  type RemovePartDefinitionPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  applyCreatePartDefinitionPlan,
  applyUpdatePartDefinitionPlan,
  applyRemovePartDefinitionPlan,
} from "./applyPartDefinitionPlans";
import {
  planCreatePartDefinition,
  planUpdatePartDefinition,
  planRemovePartDefinition,
} from "./planPartDefinition";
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
  scoreDocument?: ScoreTopologySnapshot | {
    instruments?: ScoreTopologySnapshot["instruments"];
    staves?: ScoreTopologySnapshot["staves"];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: ScoreTopologySnapshot["staffTrackMappings"];
    instrumentDoublings?: ScoreTopologySnapshot["instrumentDoublings"];
    partDefinitions?: ScoreTopologySnapshot["partDefinitions"];
  };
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

export type CreatePartDefinitionCommandV1 = EditCommandEnvelope<
  typeof CREATE_PART_DEFINITION_V1,
  CreatePartDefinitionPayloadV1
>;

export const createPartDefinitionV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  CreatePartDefinitionCommandV1
> = {
  type: CREATE_PART_DEFINITION_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planCreatePartDefinition({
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
    const planned = planCreatePartDefinition({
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
        "Create part definition plan failed"
      );
    }
    const nextState = applyCreatePartDefinitionPlan(state, planned.details);
    return appliedEditResult(
      nextState,
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type UpdatePartDefinitionCommandV1 = EditCommandEnvelope<
  typeof UPDATE_PART_DEFINITION_V1,
  UpdatePartDefinitionPayloadV1
>;

export const updatePartDefinitionV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdatePartDefinitionCommandV1
> = {
  type: UPDATE_PART_DEFINITION_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planUpdatePartDefinition({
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
    const planned = planUpdatePartDefinition({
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
        "Update part definition plan failed"
      );
    }
    const nextState = applyUpdatePartDefinitionPlan(state, planned.details);
    return appliedEditResult(
      nextState,
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type RemovePartDefinitionCommandV1 = EditCommandEnvelope<
  typeof REMOVE_PART_DEFINITION_V1,
  RemovePartDefinitionPayloadV1
>;

export const removePartDefinitionV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemovePartDefinitionCommandV1
> = {
  type: REMOVE_PART_DEFINITION_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planRemovePartDefinition({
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
    const planned = planRemovePartDefinition({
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
        "Remove part definition plan failed"
      );
    }
    const nextState = applyRemovePartDefinitionPlan(state, planned.details);
    return appliedEditResult(
      nextState,
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerPartDefinitionHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, createPartDefinitionV1Handler);
  registerEditCommandHandler(registry, updatePartDefinitionV1Handler);
  registerEditCommandHandler(registry, removePartDefinitionV1Handler);
}
