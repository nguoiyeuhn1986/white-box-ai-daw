/**
 * Phase 3H.2 — REMOVE_INSTRUMENT_V1 pure command handler.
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
  REMOVE_INSTRUMENT_V1,
  TOPOLOGY_COMMAND_VERSION,
  type RemoveInstrumentPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import { applyRemoveInstrumentPlan } from "./applyRemoveInstrument";
import { planRemoveInstrument } from "./planRemoveInstrument";
import { topologyChangeSetToEditChangeSet } from "./topologyChangeSetBridge";
import type { ScoreTopologySnapshot } from "./scoreTopologySnapshot";
import { normalizeEditChangeSet } from "@/lib/editing/commandBus";

export type RemoveInstrumentCommandV1 = EditCommandEnvelope<
  typeof REMOVE_INSTRUMENT_V1,
  RemoveInstrumentPayloadV1
>;

export const REMOVE_INSTRUMENT_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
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

export const removeInstrumentV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveInstrumentCommandV1
> = {
  type: REMOVE_INSTRUMENT_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: REMOVE_INSTRUMENT_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const planned = planRemoveInstrument({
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
        activeInstrumentId: context.activeInstrumentId
          ? String(context.activeInstrumentId)
          : undefined,
        scoreDocument: context.scoreDocument as
          | {
              instruments?: ScoreTopologySnapshot["instruments"];
              staves?: ScoreTopologySnapshot["staves"];
              groups?: ScoreTopologySnapshot["groups"];
              staffTrackMappings?: ScoreTopologySnapshot["staffTrackMappings"];
            }
          | undefined,
      },
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },

  execute(state, command, context) {
    const planned = planRemoveInstrument({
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
        activeInstrumentId: context.activeInstrumentId
          ? String(context.activeInstrumentId)
          : undefined,
        scoreDocument: context.scoreDocument as
          | {
              instruments?: ScoreTopologySnapshot["instruments"];
              staves?: ScoreTopologySnapshot["staves"];
              groups?: ScoreTopologySnapshot["groups"];
              staffTrackMappings?: ScoreTopologySnapshot["staffTrackMappings"];
            }
          | undefined,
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
                message: "Remove instrument plan failed",
              },
            ]
      );
      return rejectedEditResult(state, diagnostics);
    }

    const nextState = applyRemoveInstrumentPlan(state, planned.details);
    const baseChange = topologyChangeSetToEditChangeSet(planned.changeSet);
    const changeSet = normalizeEditChangeSet({
      noteIds: planned.details.ownedNoteIds as never,
      instrumentIds: baseChange.instrumentIds,
      staffIds: baseChange.staffIds,
      measureIds: [],
      relationIds: planned.details.relationIds,
      engravingMarkIds: planned.details.engravingMarkIds,
      structuralChange: true,
    });

    return appliedEditResult(
      nextState,
      changeSet,
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerRemoveInstrumentHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  return registerEditCommandHandler(
    registry,
    removeInstrumentV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}
