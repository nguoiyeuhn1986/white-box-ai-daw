/**
 * Phase 4.8 — Percussion map / sound / notehead command handlers.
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
  CREATE_PERCUSSION_MAP_V1,
  UPDATE_PERCUSSION_MAP_V1,
  REMOVE_PERCUSSION_MAP_V1,
  SET_PERCUSSION_SOUND_V1,
  SET_PERCUSSION_NOTEHEAD_V1,
  TOPOLOGY_COMMAND_VERSION,
  type CreatePercussionMapPayloadV1,
  type UpdatePercussionMapPayloadV1,
  type RemovePercussionMapPayloadV1,
  type SetPercussionSoundPayloadV1,
  type SetPercussionNoteheadPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  applyCreatePercussionMapPlan,
  applyUpdatePercussionMapPlan,
  applyRemovePercussionMapPlan,
  applySetPercussionSoundPlan,
  applySetPercussionNoteheadPlan,
} from "./applyPercussionMapPlans";
import {
  planCreatePercussionMap,
  planUpdatePercussionMap,
  planRemovePercussionMap,
  planSetPercussionSound,
  planSetPercussionNotehead,
} from "./planPercussionMap";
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
    percussionMaps?: ScoreTopologySnapshot["percussionMaps"];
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

export type CreatePercussionMapCommandV1 = EditCommandEnvelope<
  typeof CREATE_PERCUSSION_MAP_V1,
  CreatePercussionMapPayloadV1
>;

export const createPercussionMapV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  CreatePercussionMapCommandV1
> = {
  type: CREATE_PERCUSSION_MAP_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planCreatePercussionMap({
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
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planCreatePercussionMap({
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
        "Create percussion map plan failed"
      );
    }
    return appliedEditResult(
      applyCreatePercussionMapPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type UpdatePercussionMapCommandV1 = EditCommandEnvelope<
  typeof UPDATE_PERCUSSION_MAP_V1,
  UpdatePercussionMapPayloadV1
>;

export const updatePercussionMapV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdatePercussionMapCommandV1
> = {
  type: UPDATE_PERCUSSION_MAP_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planUpdatePercussionMap({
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
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planUpdatePercussionMap({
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
        "Update percussion map plan failed"
      );
    }
    return appliedEditResult(
      applyUpdatePercussionMapPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type RemovePercussionMapCommandV1 = EditCommandEnvelope<
  typeof REMOVE_PERCUSSION_MAP_V1,
  RemovePercussionMapPayloadV1
>;

export const removePercussionMapV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemovePercussionMapCommandV1
> = {
  type: REMOVE_PERCUSSION_MAP_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemovePercussionMap({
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
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemovePercussionMap({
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
        "Remove percussion map plan failed"
      );
    }
    return appliedEditResult(
      applyRemovePercussionMapPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type SetPercussionSoundCommandV1 = EditCommandEnvelope<
  typeof SET_PERCUSSION_SOUND_V1,
  SetPercussionSoundPayloadV1
>;

export const setPercussionSoundV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetPercussionSoundCommandV1
> = {
  type: SET_PERCUSSION_SOUND_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetPercussionSound({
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
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetPercussionSound({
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
        "Set percussion sound plan failed"
      );
    }
    return appliedEditResult(
      applySetPercussionSoundPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type SetPercussionNoteheadCommandV1 = EditCommandEnvelope<
  typeof SET_PERCUSSION_NOTEHEAD_V1,
  SetPercussionNoteheadPayloadV1
>;

export const setPercussionNoteheadV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetPercussionNoteheadCommandV1
> = {
  type: SET_PERCUSSION_NOTEHEAD_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetPercussionNotehead({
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
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetPercussionNotehead({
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
        "Set percussion notehead plan failed"
      );
    }
    return appliedEditResult(
      applySetPercussionNoteheadPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerPercussionMapHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, createPercussionMapV1Handler);
  registerEditCommandHandler(registry, updatePercussionMapV1Handler);
  registerEditCommandHandler(registry, removePercussionMapV1Handler);
  registerEditCommandHandler(registry, setPercussionSoundV1Handler);
  registerEditCommandHandler(registry, setPercussionNoteheadV1Handler);
}
