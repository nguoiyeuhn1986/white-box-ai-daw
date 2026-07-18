/**
 * Phase 3H.4 — REMOVE_AUXILIARY_STAFF_V1 pure command handler.
 */

import {
  appliedEditResult,
  normalizeEditChangeSet,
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
  REMOVE_AUXILIARY_STAFF_V1,
  TOPOLOGY_COMMAND_VERSION,
  type RemoveAuxiliaryStaffPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import { applyRemoveAuxiliaryStaffPlan } from "./applyRemoveAuxiliaryStaff";
import { planRemoveAuxiliaryStaff } from "./planRemoveAuxiliaryStaff";
import { topologyChangeSetToEditChangeSet } from "./topologyChangeSetBridge";
import type { ScoreTopologySnapshot } from "./scoreTopologySnapshot";

export type RemoveAuxiliaryStaffCommandV1 = EditCommandEnvelope<
  typeof REMOVE_AUXILIARY_STAFF_V1,
  RemoveAuxiliaryStaffPayloadV1
>;

export const REMOVE_AUXILIARY_STAFF_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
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

export const removeAuxiliaryStaffV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveAuxiliaryStaffCommandV1
> = {
  type: REMOVE_AUXILIARY_STAFF_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: REMOVE_AUXILIARY_STAFF_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const planned = planRemoveAuxiliaryStaff({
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
    const planned = planRemoveAuxiliaryStaff({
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
                message: "Remove auxiliary staff plan failed",
              },
            ]
      );
      return rejectedEditResult(state, diagnostics);
    }

    const nextState = applyRemoveAuxiliaryStaffPlan(state, planned.details);
    const baseChange = topologyChangeSetToEditChangeSet(planned.changeSet);
    const changeSet = normalizeEditChangeSet({
      noteIds: [
        ...planned.details.ownedNoteIds,
        ...planned.details.remappedNoteIds,
      ] as never,
      instrumentIds: baseChange.instrumentIds,
      staffIds: baseChange.staffIds,
      measureIds: [],
      relationIds: planned.details.relationIds,
      engravingMarkIds: [
        ...planned.details.engravingMarkIds,
        ...planned.details.remappedMarkIds,
      ],
      structuralChange: true,
    });

    return appliedEditResult(
      nextState,
      changeSet,
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerRemoveAuxiliaryStaffHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  return registerEditCommandHandler(
    registry,
    removeAuxiliaryStaffV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}
