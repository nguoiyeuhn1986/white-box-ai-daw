/**
 * Phase 3H.3 — REORDER_INSTRUMENT_V1 pure command handler.
 */

import {
  appliedEditResult,
  noopEditResult,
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
  REORDER_INSTRUMENT_V1,
  TOPOLOGY_COMMAND_VERSION,
  type ReorderInstrumentPayloadV1,
} from "./commands";
import type { TopologyDiagnostic } from "./diagnostics";
import { applyReorderInstrumentPlan } from "./applyReorderTopology";
import { planReorderInstrument } from "./planReorderInstrument";
import { topologyChangeSetToEditChangeSet } from "./topologyChangeSetBridge";
import type { ScoreTopologySnapshot } from "./scoreTopologySnapshot";

export type ReorderInstrumentCommandV1 = EditCommandEnvelope<
  typeof REORDER_INSTRUMENT_V1,
  ReorderInstrumentPayloadV1
>;

export const REORDER_INSTRUMENT_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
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

export const reorderInstrumentV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  ReorderInstrumentCommandV1
> = {
  type: REORDER_INSTRUMENT_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: REORDER_INSTRUMENT_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const planned = planReorderInstrument({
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
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },

  execute(state, command, context) {
    const planned = planReorderInstrument({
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

    if (!planned.ok) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }

    if (!planned.details || !planned.changeSet) {
      return noopEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }

    const nextState = applyReorderInstrumentPlan(state, planned.details);
    return appliedEditResult(
      nextState,
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerReorderInstrumentHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  return registerEditCommandHandler(
    registry,
    reorderInstrumentV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}
