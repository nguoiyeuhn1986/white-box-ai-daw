/**
 * Phase 3F.2 — INSERT_MEASURE_V1 pure command handler.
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
import { toEditChangeSet } from "./structuralChangeSet";
import {
  STRUCTURAL_DIAGNOSTIC_CODES,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { applyInsertMeasurePlan } from "./applyInsertMeasure";
import {
  planInsertMeasure,
  validateInsertMeasurePlan,
  type InsertMeasureCommandPayloadV1,
} from "./planInsertMeasure";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import type { InstrumentId, StaffId } from "@/types/orchestralScore";

export const INSERT_MEASURE_V1 = "INSERT_MEASURE_V1" as const;
export const INSERT_MEASURE_COMMAND_VERSION = 1 as const;

export type InsertMeasureCommandV1 = EditCommandEnvelope<
  typeof INSERT_MEASURE_V1,
  InsertMeasureCommandPayloadV1
>;

export const INSERT_MEASURE_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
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

export const insertMeasureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  InsertMeasureCommandV1
> = {
  type: INSERT_MEASURE_V1,
  version: INSERT_MEASURE_COMMAND_VERSION,
  capabilities: INSERT_MEASURE_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const meterMap =
      state.timeline != null
        ? buildEffectiveMeterMap(state.timeline, state.scoreEvents, "4/4")
        : undefined;
    const validated = validateInsertMeasurePlan({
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

    const planned = planInsertMeasure({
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
      const diagnostics = toCommandDiagnostics(
        String(command.id),
        planned.diagnostics.length > 0
          ? planned.diagnostics
          : [
              {
                code: STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_EDIT_UNSUPPORTED,
                severity: "error",
                message: "Insert measure plan failed",
              },
            ]
      );
      return rejectedEditResult(state, diagnostics);
    }

    const nextState = applyInsertMeasurePlan(state, planned.details, {
      measureBeats: context.measureBeats ?? 4,
    });

    return appliedEditResult(
      nextState,
      toEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerInsertMeasureHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  return registerEditCommandHandler(
    registry,
    insertMeasureV1Handler as EditCommandHandler<
      CommandBusHistoryState,
      EditCommandEnvelope<string, unknown>
    >
  );
}

/** Fresh registry with only INSERT_MEASURE_V1 (tests / headless). */
export function createInsertMeasureRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerInsertMeasureHandlers(registry);
  return registry;
}
