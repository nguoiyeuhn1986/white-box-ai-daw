/**
 * Phase 4.4 — CREATE / UPDATE / REMOVE section-mode span + SET_DIVISI_ASSIGNMENT handlers.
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
  CREATE_SECTION_MODE_SPAN_V1,
  UPDATE_SECTION_MODE_SPAN_V1,
  REMOVE_SECTION_MODE_SPAN_V1,
  SET_DIVISI_ASSIGNMENT_V1,
  TOPOLOGY_COMMAND_VERSION,
  type CreateSectionModeSpanPayloadV1,
  type UpdateSectionModeSpanPayloadV1,
  type RemoveSectionModeSpanPayloadV1,
  type SetDivisiAssignmentPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  applyCreateSectionModeSpanPlan,
  applyUpdateSectionModeSpanPlan,
  applyRemoveSectionModeSpanPlan,
  applySetDivisiAssignmentPlan,
} from "./applySectionModeSpanPlans";
import { planCreateSectionModeSpan } from "./planCreateSectionModeSpan";
import {
  planUpdateSectionModeSpan,
  planRemoveSectionModeSpan,
  planSetDivisiAssignment,
} from "./planUpdateSectionModeSpan";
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
    divisiStructures?: ScoreTopologySnapshot["divisiStructures"];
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

export type CreateSectionModeSpanCommandV1 = EditCommandEnvelope<
  typeof CREATE_SECTION_MODE_SPAN_V1,
  CreateSectionModeSpanPayloadV1
>;

export const createSectionModeSpanV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  CreateSectionModeSpanCommandV1
> = {
  type: CREATE_SECTION_MODE_SPAN_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planCreateSectionModeSpan({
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
    const planned = planCreateSectionModeSpan({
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
        "Create section mode span plan failed"
      );
    }
    const nextState = applyCreateSectionModeSpanPlan(state, planned.details);
    return appliedEditResult(
      nextState,
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type UpdateSectionModeSpanCommandV1 = EditCommandEnvelope<
  typeof UPDATE_SECTION_MODE_SPAN_V1,
  UpdateSectionModeSpanPayloadV1
>;

export const updateSectionModeSpanV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateSectionModeSpanCommandV1
> = {
  type: UPDATE_SECTION_MODE_SPAN_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planUpdateSectionModeSpan({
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
    const planned = planUpdateSectionModeSpan({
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
        "Update section mode span plan failed"
      );
    }
    const nextState = applyUpdateSectionModeSpanPlan(state, planned.details);
    return appliedEditResult(
      nextState,
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type RemoveSectionModeSpanCommandV1 = EditCommandEnvelope<
  typeof REMOVE_SECTION_MODE_SPAN_V1,
  RemoveSectionModeSpanPayloadV1
>;

export const removeSectionModeSpanV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveSectionModeSpanCommandV1
> = {
  type: REMOVE_SECTION_MODE_SPAN_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planRemoveSectionModeSpan({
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
    const planned = planRemoveSectionModeSpan({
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
        "Remove section mode span plan failed"
      );
    }
    const nextState = applyRemoveSectionModeSpanPlan(state, planned.details);
    return appliedEditResult(
      nextState,
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type SetDivisiAssignmentCommandV1 = EditCommandEnvelope<
  typeof SET_DIVISI_ASSIGNMENT_V1,
  SetDivisiAssignmentPayloadV1
>;

export const setDivisiAssignmentV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetDivisiAssignmentCommandV1
> = {
  type: SET_DIVISI_ASSIGNMENT_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planSetDivisiAssignment({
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
    const planned = planSetDivisiAssignment({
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
        "Set divisi assignment plan failed"
      );
    }
    const nextState = applySetDivisiAssignmentPlan(state, planned.details);
    return appliedEditResult(
      nextState,
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerSectionModeSpanHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, createSectionModeSpanV1Handler);
  registerEditCommandHandler(registry, updateSectionModeSpanV1Handler);
  registerEditCommandHandler(registry, removeSectionModeSpanV1Handler);
  registerEditCommandHandler(registry, setDivisiAssignmentV1Handler);
}
