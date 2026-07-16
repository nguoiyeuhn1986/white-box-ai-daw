/**
 * Phase 3F.5 — SPLIT_MEASURE_V1 and JOIN_MEASURES_V1 pure command handlers.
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
import type { StructuralEditDiagnostic } from "./diagnostics";
import { SPLIT_JOIN_DIAGNOSTIC_CODES } from "./splitJoinDiagnostics";
import { applySplitMeasurePlan } from "./applySplitMeasure";
import { applyJoinMeasuresPlan } from "./applyJoinMeasures";
import {
  planSplitMeasure,
  validateSplitMeasurePlan,
  type SplitMeasureCommandPayloadV1,
} from "./planSplitMeasure";
import {
  planJoinMeasures,
  validateJoinMeasuresPlan,
  type JoinMeasuresCommandPayloadV1,
} from "./planJoinMeasures";
import { registerInsertMeasureHandlers } from "./insertMeasureCommand";
import { registerDeleteMeasureHandlers } from "./deleteMeasureCommand";

export const SPLIT_MEASURE_V1 = "SPLIT_MEASURE_V1" as const;
export const JOIN_MEASURES_V1 = "JOIN_MEASURES_V1" as const;
export const SPLIT_JOIN_COMMAND_VERSION = 1 as const;

export type SplitMeasureCommandV1 = EditCommandEnvelope<
  typeof SPLIT_MEASURE_V1,
  SplitMeasureCommandPayloadV1
>;

export type JoinMeasuresCommandV1 = EditCommandEnvelope<
  typeof JOIN_MEASURES_V1,
  JoinMeasuresCommandPayloadV1
>;

export const SPLIT_JOIN_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities = {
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
  return {
    instrumentIds: context.scoreDocument?.instruments?.map((i) => i.id) ?? [],
    staffIds: context.scoreDocument?.staves?.map((s) => s.id) ?? [],
  };
}

export const splitMeasureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SplitMeasureCommandV1
> = {
  type: SPLIT_MEASURE_V1,
  version: SPLIT_JOIN_COMMAND_VERSION,
  capabilities: SPLIT_JOIN_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const meterMap =
      state.timeline != null
        ? buildEffectiveMeterMap(state.timeline, state.scoreEvents, "4/4")
        : undefined;
    const validated = validateSplitMeasurePlan({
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
    const planned = planSplitMeasure({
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
                  code: SPLIT_JOIN_DIAGNOSTIC_CODES.SPLIT_POSITION_INVALID,
                  severity: "error",
                  message: "Split measure plan failed",
                },
              ]
        )
      );
    }
    const next = applySplitMeasurePlan(state, planned.details);
    return appliedEditResult(
      next,
      toEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const joinMeasuresV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  JoinMeasuresCommandV1
> = {
  type: JOIN_MEASURES_V1,
  version: SPLIT_JOIN_COMMAND_VERSION,
  capabilities: SPLIT_JOIN_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const meterMap =
      state.timeline != null
        ? buildEffectiveMeterMap(state.timeline, state.scoreEvents, "4/4")
        : undefined;
    const validated = validateJoinMeasuresPlan({
      state,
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
    const planned = planJoinMeasures({
      state,
      command: {
        payload: command.payload,
        expectedRevision: command.expectedRevision,
      },
      context: {
        idFactory: context.idFactory,
        currentRevision: Number(context.currentRevision),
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
                  code: SPLIT_JOIN_DIAGNOSTIC_CODES.JOIN_ENTITY_REMAP_FAILED,
                  severity: "error",
                  message: "Join measures plan failed",
                },
              ]
        )
      );
    }
    const applied = applyJoinMeasuresPlan(state, planned.details);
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

export function registerSplitJoinHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const split = registerEditCommandHandler(
    registry,
    splitMeasureV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
  if (!split.ok) return split;
  return registerEditCommandHandler(
    registry,
    joinMeasuresV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}

export function createSplitJoinRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerSplitJoinHandlers(registry);
  return registry;
}

/** Full structural measure command registry (insert/delete/split/join). */
export function createStructuralMeasureRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerInsertMeasureHandlers(registry);
  registerDeleteMeasureHandlers(registry);
  registerSplitJoinHandlers(registry);
  return registry;
}
