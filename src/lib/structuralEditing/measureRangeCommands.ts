/**
 * Phase 3F.6 — INSERT_MEASURE_RANGE_V1 / DELETE_MEASURE_RANGE_V1 handlers.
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
  MEASURE_RANGE_DIAGNOSTIC_CODES,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { applyInsertMeasureRangePlan } from "./applyInsertMeasureRange";
import { applyDeleteMeasureRangePlan } from "./applyDeleteMeasureRange";
import {
  planInsertMeasureRange,
  validateInsertMeasureRangePlan,
  type InsertMeasureRangeCommandPayloadV1,
} from "./planInsertMeasureRange";
import {
  planDeleteMeasureRange,
  validateDeleteMeasureRangePlan,
  type DeleteMeasureRangeCommandPayloadV1,
} from "./planDeleteMeasureRange";
import { registerInsertMeasureHandlers } from "./insertMeasureCommand";
import { registerDeleteMeasureHandlers } from "./deleteMeasureCommand";
import { registerSplitJoinHandlers } from "./splitJoinCommands";
import { registerDuplicateMeasureHandlers } from "./duplicateMeasureCommand";

export const INSERT_MEASURE_RANGE_V1 = "INSERT_MEASURE_RANGE_V1" as const;
export const DELETE_MEASURE_RANGE_V1 = "DELETE_MEASURE_RANGE_V1" as const;
export const MEASURE_RANGE_COMMAND_VERSION = 1 as const;

export type InsertMeasureRangeCommandV1 = EditCommandEnvelope<
  typeof INSERT_MEASURE_RANGE_V1,
  InsertMeasureRangeCommandPayloadV1
>;

export type DeleteMeasureRangeCommandV1 = EditCommandEnvelope<
  typeof DELETE_MEASURE_RANGE_V1,
  DeleteMeasureRangeCommandPayloadV1
>;

export const MEASURE_RANGE_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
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

export const insertMeasureRangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  InsertMeasureRangeCommandV1
> = {
  type: INSERT_MEASURE_RANGE_V1,
  version: MEASURE_RANGE_COMMAND_VERSION,
  capabilities: MEASURE_RANGE_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const meterMap =
      state.timeline != null
        ? buildEffectiveMeterMap(state.timeline, state.scoreEvents, "4/4")
        : undefined;
    const validated = validateInsertMeasureRangePlan({
      state: { timeline: state.timeline },
      command: {
        payload: command.payload,
        expectedRevision: command.expectedRevision,
      },
      context: {
        currentRevision: Number(context.currentRevision),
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

    const planned = planInsertMeasureRange({
      state: { timeline: state.timeline },
      command: {
        payload: command.payload,
        expectedRevision: command.expectedRevision,
      },
      context: {
        idFactory: context.idFactory,
        currentRevision: Number(context.currentRevision),
        instrumentIds,
        staffIds,
        meterMap,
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
                  code: MEASURE_RANGE_DIAGNOSTIC_CODES.INSERT_RANGE_COUNT_INVALID,
                  severity: "error",
                  message: "Insert measure range plan failed",
                },
              ]
        )
      );
    }

    const nextState = applyInsertMeasureRangePlan(state, planned.details, {
      measureBeats: context.measureBeats ?? 4,
    });

    return appliedEditResult(
      nextState,
      toEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const deleteMeasureRangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  DeleteMeasureRangeCommandV1
> = {
  type: DELETE_MEASURE_RANGE_V1,
  version: MEASURE_RANGE_COMMAND_VERSION,
  capabilities: MEASURE_RANGE_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const meterMap =
      state.timeline != null
        ? buildEffectiveMeterMap(state.timeline, state.scoreEvents, "4/4")
        : undefined;
    const validated = validateDeleteMeasureRangePlan({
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

    const planned = planDeleteMeasureRange({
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
      return rejectedEditResult(
        state,
        toCommandDiagnostics(
          String(command.id),
          planned.diagnostics.length > 0
            ? planned.diagnostics
            : [
                {
                  code: MEASURE_RANGE_DIAGNOSTIC_CODES.DELETE_RANGE_UNSAFE,
                  severity: "error",
                  message: "Delete measure range plan failed",
                },
              ]
        )
      );
    }

    const applied = applyDeleteMeasureRangePlan(state, planned.details, {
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

export function registerMeasureRangeHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const insert = registerEditCommandHandler(
    registry,
    insertMeasureRangeV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
  if (!insert.ok) return insert;
  return registerEditCommandHandler(
    registry,
    deleteMeasureRangeV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}

export function createMeasureRangeRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerMeasureRangeHandlers(registry);
  return registry;
}

/** Full structural measure command registry including range ops. */
export function createStructuralMeasureRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerInsertMeasureHandlers(registry);
  registerDeleteMeasureHandlers(registry);
  registerSplitJoinHandlers(registry);
  registerDuplicateMeasureHandlers(registry);
  registerMeasureRangeHandlers(registry);
  return registry;
}
