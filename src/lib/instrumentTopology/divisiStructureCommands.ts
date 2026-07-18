/**
 * Phase 3H.5 — CREATE / UPDATE / RETURN_TO_UNISON / REMOVE divisi handlers.
 */

import {
  appliedEditResult,
  normalizeEditChangeSet,
  registerEditCommandHandler,
  rejectedEditResult,
  type CommandBusHistoryState,
  type EditCommandEnvelope,
  type EditCommandHandler,
  type EditCommandRegistry,
  type EditCommandDiagnostic,
} from "@/lib/editing/commandBus";
import {
  CREATE_DIVISI_STRUCTURE_V1,
  UPDATE_DIVISI_STRUCTURE_V1,
  RETURN_TO_UNISON_V1,
  REMOVE_DIVISI_STRUCTURE_V1,
  TOPOLOGY_COMMAND_VERSION,
  type CreateDivisiStructurePayloadV1,
  type UpdateDivisiStructurePayloadV1,
  type ReturnToUnisonPayloadV1,
  type RemoveDivisiStructurePayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  applyCreateDivisiStructurePlan,
  applyUpdateDivisiStructurePlan,
  applyReturnToUnisonPlan,
  applyRemoveDivisiStructurePlan,
} from "./applyDivisiStructurePlans";
import { planCreateDivisiStructure } from "./planCreateDivisiStructure";
import { planUpdateDivisiStructure } from "./planUpdateDivisiStructure";
import { planReturnToUnison } from "./planReturnToUnison";
import { planRemoveDivisiStructure } from "./planRemoveDivisiStructure";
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

export type CreateDivisiStructureCommandV1 = EditCommandEnvelope<
  typeof CREATE_DIVISI_STRUCTURE_V1,
  CreateDivisiStructurePayloadV1
>;

export const createDivisiStructureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  CreateDivisiStructureCommandV1
> = {
  type: CREATE_DIVISI_STRUCTURE_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planCreateDivisiStructure({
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
    const planned = planCreateDivisiStructure({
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
        "Create divisi plan failed"
      );
    }
    const nextState = applyCreateDivisiStructurePlan(state, planned.details);
    const base = topologyChangeSetToEditChangeSet(planned.changeSet);
    return appliedEditResult(
      nextState,
      normalizeEditChangeSet({
        ...base,
        noteIds: planned.details.remappedNoteIds as never,
        structuralChange: true,
      }),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type UpdateDivisiStructureCommandV1 = EditCommandEnvelope<
  typeof UPDATE_DIVISI_STRUCTURE_V1,
  UpdateDivisiStructurePayloadV1
>;

export const updateDivisiStructureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateDivisiStructureCommandV1
> = {
  type: UPDATE_DIVISI_STRUCTURE_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planUpdateDivisiStructure({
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
    const planned = planUpdateDivisiStructure({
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
        "Update divisi plan failed"
      );
    }
    return appliedEditResult(
      applyUpdateDivisiStructurePlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type ReturnToUnisonCommandV1 = EditCommandEnvelope<
  typeof RETURN_TO_UNISON_V1,
  ReturnToUnisonPayloadV1
>;

export const returnToUnisonV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  ReturnToUnisonCommandV1
> = {
  type: RETURN_TO_UNISON_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planReturnToUnison({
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
    const planned = planReturnToUnison({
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
        "Return to unison plan failed"
      );
    }
    const nextState = applyReturnToUnisonPlan(state, planned.details);
    const base = topologyChangeSetToEditChangeSet(planned.changeSet);
    return appliedEditResult(
      nextState,
      normalizeEditChangeSet({
        ...base,
        noteIds: planned.details.remappedNoteIds as never,
        structuralChange: true,
      }),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type RemoveDivisiStructureCommandV1 = EditCommandEnvelope<
  typeof REMOVE_DIVISI_STRUCTURE_V1,
  RemoveDivisiStructurePayloadV1
>;

export const removeDivisiStructureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveDivisiStructureCommandV1
> = {
  type: REMOVE_DIVISI_STRUCTURE_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planRemoveDivisiStructure({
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
    const planned = planRemoveDivisiStructure({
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
        "Remove divisi plan failed"
      );
    }
    const nextState = applyRemoveDivisiStructurePlan(state, planned.details);
    const base = topologyChangeSetToEditChangeSet(planned.changeSet);
    return appliedEditResult(
      nextState,
      normalizeEditChangeSet({
        ...base,
        noteIds: [
          ...planned.details.ownedNoteIds,
          ...planned.details.remappedNoteIds,
        ] as never,
        structuralChange: true,
      }),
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

export function registerDivisiStructureHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerOne(
    registry,
    createDivisiStructureV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
  registerOne(
    registry,
    updateDivisiStructureV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
  registerOne(
    registry,
    returnToUnisonV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
  registerOne(
    registry,
    removeDivisiStructureV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}

export const CREATE_DIVISI_STRUCTURE_HANDLER_CAPABILITIES = CAPABILITIES;
export const UPDATE_DIVISI_STRUCTURE_HANDLER_CAPABILITIES = CAPABILITIES;
export const RETURN_TO_UNISON_HANDLER_CAPABILITIES = CAPABILITIES;
export const REMOVE_DIVISI_STRUCTURE_HANDLER_CAPABILITIES = CAPABILITIES;
