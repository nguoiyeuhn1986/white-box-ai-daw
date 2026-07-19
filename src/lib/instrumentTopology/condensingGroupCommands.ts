/**
 * Phase 4.7 — CREATE / UPDATE / REMOVE condensing group handlers.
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
  CREATE_CONDENSING_GROUP_V1,
  UPDATE_CONDENSING_GROUP_V1,
  REMOVE_CONDENSING_GROUP_V1,
  TOPOLOGY_COMMAND_VERSION,
  type CreateCondensingGroupPayloadV1,
  type UpdateCondensingGroupPayloadV1,
  type RemoveCondensingGroupPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  applyCreateCondensingGroupPlan,
  applyUpdateCondensingGroupPlan,
  applyRemoveCondensingGroupPlan,
} from "./applyCondensingGroupPlans";
import {
  planCreateCondensingGroup,
  planUpdateCondensingGroup,
  planRemoveCondensingGroup,
} from "./planCondensingGroup";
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
    condensingGroups?: ScoreTopologySnapshot["condensingGroups"];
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

export type CreateCondensingGroupCommandV1 = EditCommandEnvelope<
  typeof CREATE_CONDENSING_GROUP_V1,
  CreateCondensingGroupPayloadV1
>;

export const createCondensingGroupV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  CreateCondensingGroupCommandV1
> = {
  type: CREATE_CONDENSING_GROUP_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planCreateCondensingGroup({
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
    const planned = planCreateCondensingGroup({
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
        "Create condensing group plan failed"
      );
    }
    return appliedEditResult(
      applyCreateCondensingGroupPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type UpdateCondensingGroupCommandV1 = EditCommandEnvelope<
  typeof UPDATE_CONDENSING_GROUP_V1,
  UpdateCondensingGroupPayloadV1
>;

export const updateCondensingGroupV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateCondensingGroupCommandV1
> = {
  type: UPDATE_CONDENSING_GROUP_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planUpdateCondensingGroup({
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
    const planned = planUpdateCondensingGroup({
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
        "Update condensing group plan failed"
      );
    }
    return appliedEditResult(
      applyUpdateCondensingGroupPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type RemoveCondensingGroupCommandV1 = EditCommandEnvelope<
  typeof REMOVE_CONDENSING_GROUP_V1,
  RemoveCondensingGroupPayloadV1
>;

export const removeCondensingGroupV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveCondensingGroupCommandV1
> = {
  type: REMOVE_CONDENSING_GROUP_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planRemoveCondensingGroup({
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
    const planned = planRemoveCondensingGroup({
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
        "Remove condensing group plan failed"
      );
    }
    return appliedEditResult(
      applyRemoveCondensingGroupPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerCondensingGroupHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, createCondensingGroupV1Handler);
  registerEditCommandHandler(registry, updateCondensingGroupV1Handler);
  registerEditCommandHandler(registry, removeCondensingGroupV1Handler);
}
