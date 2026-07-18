/**
 * Phase 3H.8 — SET_INSTRUMENT_VISIBILITY_V1 handler.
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
  SET_INSTRUMENT_VISIBILITY_V1,
  TOPOLOGY_COMMAND_VERSION,
  type SetInstrumentVisibilityPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import { applySetInstrumentVisibilityPlan } from "./applyInstrumentVisibilityPlan";
import { planSetInstrumentVisibility } from "./planSetInstrumentVisibility";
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

export type SetInstrumentVisibilityCommandV1 = EditCommandEnvelope<
  typeof SET_INSTRUMENT_VISIBILITY_V1,
  SetInstrumentVisibilityPayloadV1
>;

export const setInstrumentVisibilityV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetInstrumentVisibilityCommandV1
> = {
  type: SET_INSTRUMENT_VISIBILITY_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planSetInstrumentVisibility({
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
    const planned = planSetInstrumentVisibility({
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
      return rejectedEditResult(
        state,
        toCommandDiagnostics(
          String(command.id),
          planned.diagnostics.length > 0
            ? planned.diagnostics
            : [
                {
                  code: TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_EDIT_UNSUPPORTED,
                  severity: "error",
                  message: "Set instrument visibility plan failed",
                },
              ]
        )
      );
    }
    return appliedEditResult(
      applySetInstrumentVisibilityPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const SET_INSTRUMENT_VISIBILITY_HANDLER_CAPABILITIES = CAPABILITIES;

export function registerInstrumentVisibilityHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setInstrumentVisibilityV1Handler);
}
