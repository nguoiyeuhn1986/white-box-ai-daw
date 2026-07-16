/**
 * Phase 3F.3 — DELETE_MEASURE_V1 pure command handler.
 *
 * No React / Zustand / DOM / VexFlow imports.
 * Executes through the canonical EditTransaction/history pipeline.
 */

import {
  appliedEditResult,
  createEditCommandRegistry,
  registerEditCommandHandler,
  rejectedEditResult,
  type CommandBusHistoryState,
  type EditCommandEnvelope,
  type EditCommandHandler,
  type EditCommandHandlerCapabilities,
  type EditCommandRegistry,
  type EditCommandDiagnostic,
} from "@/lib/editing/commandBus";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import type { InstrumentId, StaffId } from "@/types/orchestralScore";
import { toEditChangeSet } from "./structuralChangeSet";
import {
  DELETE_MEASURE_DIAGNOSTIC_CODES,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { applyDeleteMeasurePlan } from "./applyDeleteMeasure";
import { registerInsertMeasureHandlers } from "./insertMeasureCommand";
import {
  planDeleteMeasure,
  validateDeleteMeasurePlan,
  type DeleteMeasureCommandPayloadV1,
} from "./planDeleteMeasure";

export const DELETE_MEASURE_V1 = "DELETE_MEASURE_V1" as const;
export const DELETE_MEASURE_COMMAND_VERSION = 1 as const;

export type DeleteMeasureCommandV1 = EditCommandEnvelope<
  typeof DELETE_MEASURE_V1,
  DeleteMeasureCommandPayloadV1
>;

export const DELETE_MEASURE_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["currentPart", "fullScore", "system", "import"],
    allowedSurfaces: ["currentPart", "fullScore", "headless"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

function toCommandDiagnostics(
  commandId: string,
  diagnostics: readonly StructuralEditDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId: commandId as EditCommandDiagnostic["commandId"],
    message: d.message,
    entityIds: d.entityIds ? [...d.entityIds] : undefined,
  }));
}

function documentInstrumentStaffIds(context: {
  scoreDocument?: {
    instruments?: readonly { id: InstrumentId }[];
    staves?: readonly { id: StaffId }[];
  };
}): { instrumentIds: InstrumentId[]; staffIds: StaffId[] } {
  const instrumentIds =
    context.scoreDocument?.instruments?.map((i) => i.id) ?? [];
  const staffIds = context.scoreDocument?.staves?.map((s) => s.id) ?? [];
  return { instrumentIds, staffIds };
}

export const deleteMeasureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  DeleteMeasureCommandV1
> = {
  type: DELETE_MEASURE_V1,
  version: DELETE_MEASURE_COMMAND_VERSION,
  capabilities: DELETE_MEASURE_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const meterMap =
      state.timeline != null
        ? buildEffectiveMeterMap(state.timeline, state.scoreEvents, "4/4")
        : undefined;
    const validated = validateDeleteMeasurePlan({
      state,
      command: {
        payload: command.payload,
        expectedRevision: command.expectedRevision,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        measureBeats: context.measureBeats,
        meterMap,
      },
    });
    return toCommandDiagnostics(String(command.id), validated.diagnostics);
  },

  execute(state, command, context) {
    const { instrumentIds, staffIds } = documentInstrumentStaffIds(context);
    const meterMap =
      state.timeline != null
        ? buildEffectiveMeterMap(state.timeline, state.scoreEvents, "4/4")
        : undefined;

    const planned = planDeleteMeasure({
      state,
      command: {
        payload: command.payload,
        expectedRevision: command.expectedRevision,
      },
      context: {
        idFactory: context.idFactory,
        currentRevision: Number(context.currentRevision),
        measureBeats: context.measureBeats,
        meterMap,
        instrumentIds,
        staffIds,
      },
    });

    if (!planned.ok || !planned.details || !planned.changeSet) {
      const diagnostics = toCommandDiagnostics(
        String(command.id),
        planned.diagnostics.length > 0
          ? planned.diagnostics
          : [
              {
                code: DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CLEANUP_INCOMPLETE,
                severity: "error",
                message: "Delete measure plan failed",
              },
            ]
      );
      return rejectedEditResult(state, diagnostics);
    }

    const applied = applyDeleteMeasurePlan(state, planned.details, {
      measureBeats: context.measureBeats ?? 4,
    });

    if (!applied.ok) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), applied.diagnostics)
      );
    }

    return appliedEditResult(
      applied.state,
      toEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerDeleteMeasureHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  return registerEditCommandHandler(
    registry,
    deleteMeasureV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}

/** Fresh registry with INSERT + DELETE structural handlers (tests / headless). */
export function createDeleteMeasureRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerDeleteMeasureHandlers(registry);
  return registry;
}

/** Registry with both insert and delete structural commands. */
export function createStructuralMeasureRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerInsertMeasureHandlers(registry);
  registerDeleteMeasureHandlers(registry);
  return registry;
}
