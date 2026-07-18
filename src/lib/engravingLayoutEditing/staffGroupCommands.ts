/**
 * Phase 3J.6 — Staff-group / barline override command handlers.
 * Headless-safe. No React / Zustand / VexFlow. No ownership or SVG mutation.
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
  REMOVE_BARLINE_OVERRIDE_V1,
  REMOVE_STAFF_GROUP_OVERRIDE_V1,
  SET_BARLINE_OVERRIDE_V1,
  SET_STAFF_GROUP_OVERRIDE_V1,
  UPDATE_STAFF_GROUP_OVERRIDE_V1,
  type RemoveBarlineOverridePayloadV1,
  type RemoveStaffGroupOverridePayloadV1,
  type SetBarlineOverridePayloadV1,
  type SetStaffGroupOverridePayloadV1,
  type UpdateStaffGroupOverridePayloadV1,
} from "./commands";
import {
  planRemoveBarlineOverride,
  planRemoveStaffGroupOverride,
  planSetBarlineOverride,
  planSetStaffGroupOverride,
  planUpdateStaffGroupOverride,
} from "./planStaffGroupDirectives";
import { applyEngravingDirectiveMutation } from "./applyBreakPlans";
import { engravingChangeSetToEditChangeSet } from "./engravingChangeSetBridge";
import type { EngravingDiagnostic } from "./diagnostics";

export type SetStaffGroupOverrideCommandV1 = EditCommandEnvelope<
  typeof SET_STAFF_GROUP_OVERRIDE_V1,
  SetStaffGroupOverridePayloadV1
>;
export type UpdateStaffGroupOverrideCommandV1 = EditCommandEnvelope<
  typeof UPDATE_STAFF_GROUP_OVERRIDE_V1,
  UpdateStaffGroupOverridePayloadV1
>;
export type RemoveStaffGroupOverrideCommandV1 = EditCommandEnvelope<
  typeof REMOVE_STAFF_GROUP_OVERRIDE_V1,
  RemoveStaffGroupOverridePayloadV1
>;
export type SetBarlineOverrideCommandV1 = EditCommandEnvelope<
  typeof SET_BARLINE_OVERRIDE_V1,
  SetBarlineOverridePayloadV1
>;
export type RemoveBarlineOverrideCommandV1 = EditCommandEnvelope<
  typeof REMOVE_BARLINE_OVERRIDE_V1,
  RemoveBarlineOverridePayloadV1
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

export const setStaffGroupOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetStaffGroupOverrideCommandV1
> = {
  type: SET_STAFF_GROUP_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetStaffGroupOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetStaffGroupOverride({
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

export const updateStaffGroupOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateStaffGroupOverrideCommandV1
> = {
  type: UPDATE_STAFF_GROUP_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planUpdateStaffGroupOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planUpdateStaffGroupOverride({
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

export const removeStaffGroupOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveStaffGroupOverrideCommandV1
> = {
  type: REMOVE_STAFF_GROUP_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveStaffGroupOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveStaffGroupOverride({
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

export const setBarlineOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetBarlineOverrideCommandV1
> = {
  type: SET_BARLINE_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetBarlineOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetBarlineOverride({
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

export const removeBarlineOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveBarlineOverrideCommandV1
> = {
  type: REMOVE_BARLINE_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveBarlineOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveBarlineOverride({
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

export function registerStaffGroupDirectiveHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setStaffGroupOverrideV1Handler);
  registerEditCommandHandler(registry, updateStaffGroupOverrideV1Handler);
  registerEditCommandHandler(registry, removeStaffGroupOverrideV1Handler);
  registerEditCommandHandler(registry, setBarlineOverrideV1Handler);
  registerEditCommandHandler(registry, removeBarlineOverrideV1Handler);
}

export function createStaffGroupDirectiveRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerStaffGroupDirectiveHandlers(registry);
  return registry;
}
