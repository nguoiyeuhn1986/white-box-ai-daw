/**
 * Phase 3J.5 — Measure-width / horizontal spacing command handlers.
 * Headless-safe. No React / Zustand / VexFlow. No note-timing or x mutation.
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
import {
  ENGRAVING_COMMAND_VERSION,
  REMOVE_MEASURE_WIDTH_OVERRIDE_V1,
  SET_HORIZONTAL_SPACING_POLICY_V1,
  SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
  SET_MEASURE_WIDTH_OVERRIDE_V1,
  type RemoveMeasureWidthOverridePayloadV1,
  type SetHorizontalSpacingPolicyPayloadV1,
  type SetMeasureRangeSpacingOverridePayloadV1,
  type SetMeasureWidthOverridePayloadV1,
} from "./commands";
import {
  planRemoveMeasureWidthOverride,
  planSetHorizontalSpacingPolicy,
  planSetMeasureRangeSpacingOverride,
  planSetMeasureWidthOverride,
} from "./planHorizontalSpacingDirectives";
import { applyEngravingDirectiveMutation } from "./applyBreakPlans";
import { engravingChangeSetToEditChangeSet } from "./engravingChangeSetBridge";
import type { EngravingDiagnostic } from "./diagnostics";

export type SetMeasureWidthOverrideCommandV1 = EditCommandEnvelope<
  typeof SET_MEASURE_WIDTH_OVERRIDE_V1,
  SetMeasureWidthOverridePayloadV1
>;
export type RemoveMeasureWidthOverrideCommandV1 = EditCommandEnvelope<
  typeof REMOVE_MEASURE_WIDTH_OVERRIDE_V1,
  RemoveMeasureWidthOverridePayloadV1
>;
export type SetHorizontalSpacingPolicyCommandV1 = EditCommandEnvelope<
  typeof SET_HORIZONTAL_SPACING_POLICY_V1,
  SetHorizontalSpacingPolicyPayloadV1
>;
export type SetMeasureRangeSpacingOverrideCommandV1 = EditCommandEnvelope<
  typeof SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
  SetMeasureRangeSpacingOverridePayloadV1
>;

const CAPABILITIES: EditCommandHandlerCapabilities = {
  allowedSources: ["currentPart", "fullScore", "system", "import"],
  allowedSurfaces: ["headless", "fullScore", "currentPart"],
  requiresActiveInstrument: false,
  headlessSafe: true,
};

function toCommandDiagnostics(
  commandId: string,
  diagnostics: readonly EngravingDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId: commandId as EditCommandDiagnostic["commandId"],
    message: d.message,
    entityIds: d.entityIds ? [...d.entityIds] : undefined,
  }));
}

export const setMeasureWidthOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetMeasureWidthOverrideCommandV1
> = {
  type: SET_MEASURE_WIDTH_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetMeasureWidthOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetMeasureWidthOverride({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
      idFactory: context.idFactory,
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyEngravingDirectiveMutation(state, {
        directives: planned.details.nextDirectives,
        layoutProfiles: planned.details.layoutProfiles,
      }),
      engravingChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeMeasureWidthOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveMeasureWidthOverrideCommandV1
> = {
  type: REMOVE_MEASURE_WIDTH_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveMeasureWidthOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveMeasureWidthOverride({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyEngravingDirectiveMutation(state, {
        directives: planned.details.nextDirectives,
        layoutProfiles: planned.details.layoutProfiles,
      }),
      engravingChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const setHorizontalSpacingPolicyV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetHorizontalSpacingPolicyCommandV1
> = {
  type: SET_HORIZONTAL_SPACING_POLICY_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetHorizontalSpacingPolicy({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetHorizontalSpacingPolicy({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
      idFactory: context.idFactory,
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyEngravingDirectiveMutation(state, {
        directives: planned.details.nextDirectives,
        layoutProfiles: planned.details.layoutProfiles,
      }),
      engravingChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const setMeasureRangeSpacingOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetMeasureRangeSpacingOverrideCommandV1
> = {
  type: SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetMeasureRangeSpacingOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetMeasureRangeSpacingOverride({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
      idFactory: context.idFactory,
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }
    return appliedEditResult(
      applyEngravingDirectiveMutation(state, {
        directives: planned.details.nextDirectives,
        layoutProfiles: planned.details.layoutProfiles,
      }),
      engravingChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerHorizontalSpacingDirectiveHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setMeasureWidthOverrideV1Handler);
  registerEditCommandHandler(registry, removeMeasureWidthOverrideV1Handler);
  registerEditCommandHandler(registry, setHorizontalSpacingPolicyV1Handler);
  registerEditCommandHandler(
    registry,
    setMeasureRangeSpacingOverrideV1Handler
  );
}

export function createHorizontalSpacingDirectiveRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerHorizontalSpacingDirectiveHandlers(registry);
  return registry;
}
