/**
 * Phase 3H.2 — ADD_INSTRUMENT_V1 pure command handler.
 */

import {
  appliedEditResult,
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
  ADD_INSTRUMENT_V1,
  TOPOLOGY_COMMAND_VERSION,
  type AddInstrumentPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import { applyAddInstrumentPlan } from "./applyAddInstrument";
import {
  planAddInstrument,
  validateAddInstrumentPlan,
} from "./planAddInstrument";
import { topologyChangeSetToEditChangeSet } from "./topologyChangeSetBridge";
import type { ScoreTopologySnapshot } from "./scoreTopologySnapshot";

export type AddInstrumentCommandV1 = EditCommandEnvelope<
  typeof ADD_INSTRUMENT_V1,
  AddInstrumentPayloadV1
>;

export const ADD_INSTRUMENT_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["currentPart", "fullScore", "system", "import"],
    allowedSurfaces: ["currentPart", "fullScore", "headless"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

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

function scoreDocumentFromContext(context: {
  scoreDocument?: {
    instruments?: ScoreTopologySnapshot["instruments"];
    staves?: ScoreTopologySnapshot["staves"];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: ScoreTopologySnapshot["staffTrackMappings"];
  };
}) {
  return context.scoreDocument;
}

export const addInstrumentV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AddInstrumentCommandV1
> = {
  type: ADD_INSTRUMENT_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: ADD_INSTRUMENT_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const validated = validateAddInstrumentPlan({
      state: { scoreTopology: state.scoreTopology },
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDocumentFromContext(context),
      },
    });
    return toCommandDiagnostics(String(command.id), validated.diagnostics);
  },

  execute(state, command, context) {
    const planned = planAddInstrument({
      state: { scoreTopology: state.scoreTopology },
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
        scoreDocument: scoreDocumentFromContext(context),
      },
    });

    if (!planned.ok || !planned.details || !planned.changeSet) {
      const diagnostics = toCommandDiagnostics(
        String(command.id),
        planned.diagnostics.length > 0
          ? planned.diagnostics
          : [
              {
                code: TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_EDIT_UNSUPPORTED,
                severity: "error",
                message: "Add instrument plan failed",
              },
            ]
      );
      return rejectedEditResult(state, diagnostics);
    }

    const nextState = applyAddInstrumentPlan(state, planned.details);
    return appliedEditResult(
      nextState,
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerAddInstrumentHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  return registerEditCommandHandler(
    registry,
    addInstrumentV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}
