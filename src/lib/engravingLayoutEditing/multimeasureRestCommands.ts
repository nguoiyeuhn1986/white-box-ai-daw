/**
 * Phase 3J.7 — Multimeasure-rest / part-layout command handlers.
 * Headless-safe. No React / Zustand / VexFlow. No canonical rest creation.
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
  REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  REMOVE_PART_LAYOUT_DIRECTIVE_V1,
  SET_MULTIMEASURE_REST_POLICY_V1,
  SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  SET_PART_LAYOUT_DIRECTIVE_V1,
  type RemoveMultimeasureRestRangeOverridePayloadV1,
  type RemovePartLayoutDirectivePayloadV1,
  type SetMultimeasureRestPolicyPayloadV1,
  type SetMultimeasureRestRangeOverridePayloadV1,
  type SetPartLayoutDirectivePayloadV1,
} from "./commands";
import {
  planRemoveMultimeasureRestRangeOverride,
  planRemovePartLayoutDirective,
  planSetMultimeasureRestPolicy,
  planSetMultimeasureRestRangeOverride,
  planSetPartLayoutDirective,
} from "./planMultimeasureRestDirectives";
import { applyEngravingDirectiveMutation } from "./applyBreakPlans";
import { engravingChangeSetToEditChangeSet } from "./engravingChangeSetBridge";
import type { EngravingDiagnostic } from "./diagnostics";

export type SetMultimeasureRestPolicyCommandV1 = EditCommandEnvelope<
  typeof SET_MULTIMEASURE_REST_POLICY_V1,
  SetMultimeasureRestPolicyPayloadV1
>;
export type SetMultimeasureRestRangeOverrideCommandV1 = EditCommandEnvelope<
  typeof SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  SetMultimeasureRestRangeOverridePayloadV1
>;
export type RemoveMultimeasureRestRangeOverrideCommandV1 = EditCommandEnvelope<
  typeof REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  RemoveMultimeasureRestRangeOverridePayloadV1
>;
export type SetPartLayoutDirectiveCommandV1 = EditCommandEnvelope<
  typeof SET_PART_LAYOUT_DIRECTIVE_V1,
  SetPartLayoutDirectivePayloadV1
>;
export type RemovePartLayoutDirectiveCommandV1 = EditCommandEnvelope<
  typeof REMOVE_PART_LAYOUT_DIRECTIVE_V1,
  RemovePartLayoutDirectivePayloadV1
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

export const setMultimeasureRestPolicyV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetMultimeasureRestPolicyCommandV1
> = {
  type: SET_MULTIMEASURE_REST_POLICY_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetMultimeasureRestPolicy({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetMultimeasureRestPolicy({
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

export const setMultimeasureRestRangeOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetMultimeasureRestRangeOverrideCommandV1
> = {
  type: SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetMultimeasureRestRangeOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetMultimeasureRestRangeOverride({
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

export const removeMultimeasureRestRangeOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveMultimeasureRestRangeOverrideCommandV1
> = {
  type: REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveMultimeasureRestRangeOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveMultimeasureRestRangeOverride({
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

export const setPartLayoutDirectiveV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetPartLayoutDirectiveCommandV1
> = {
  type: SET_PART_LAYOUT_DIRECTIVE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetPartLayoutDirective({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetPartLayoutDirective({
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

export const removePartLayoutDirectiveV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemovePartLayoutDirectiveCommandV1
> = {
  type: REMOVE_PART_LAYOUT_DIRECTIVE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemovePartLayoutDirective({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemovePartLayoutDirective({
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

export function registerMultimeasureRestDirectiveHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setMultimeasureRestPolicyV1Handler);
  registerEditCommandHandler(
    registry,
    setMultimeasureRestRangeOverrideV1Handler
  );
  registerEditCommandHandler(
    registry,
    removeMultimeasureRestRangeOverrideV1Handler
  );
  registerEditCommandHandler(registry, setPartLayoutDirectiveV1Handler);
  registerEditCommandHandler(registry, removePartLayoutDirectiveV1Handler);
}

export function createMultimeasureRestDirectiveRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerMultimeasureRestDirectiveHandlers(registry);
  return registry;
}
