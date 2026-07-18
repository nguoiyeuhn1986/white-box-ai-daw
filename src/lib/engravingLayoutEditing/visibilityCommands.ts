/**
 * Phase 3J.3 — Staff visibility / hide-empty command handlers.
 * Headless-safe. No React / Zustand / VexFlow. No note/event/topology mutation.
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
  REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  REMOVE_STAFF_VISIBILITY_OVERRIDE_V1,
  SET_HIDE_EMPTY_STAVES_POLICY_V1,
  SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  SET_STAFF_VISIBILITY_OVERRIDE_V1,
  type RemoveInstrumentVisibilityLayoutOverridePayloadV1,
  type RemoveStaffVisibilityOverridePayloadV1,
  type SetHideEmptyStavesPolicyPayloadV1,
  type SetInstrumentVisibilityLayoutOverridePayloadV1,
  type SetStaffVisibilityOverridePayloadV1,
} from "./commands";
import {
  planRemoveInstrumentVisibilityLayoutOverride,
  planRemoveStaffVisibilityOverride,
  planSetHideEmptyStavesPolicy,
  planSetInstrumentVisibilityLayoutOverride,
  planSetStaffVisibilityOverride,
} from "./planVisibilityDirectives";
import { applyEngravingDirectiveMutation } from "./applyBreakPlans";
import { engravingChangeSetToEditChangeSet } from "./engravingChangeSetBridge";
import type { EngravingDiagnostic } from "./diagnostics";

export type SetStaffVisibilityOverrideCommandV1 = EditCommandEnvelope<
  typeof SET_STAFF_VISIBILITY_OVERRIDE_V1,
  SetStaffVisibilityOverridePayloadV1
>;
export type RemoveStaffVisibilityOverrideCommandV1 = EditCommandEnvelope<
  typeof REMOVE_STAFF_VISIBILITY_OVERRIDE_V1,
  RemoveStaffVisibilityOverridePayloadV1
>;
export type SetHideEmptyStavesPolicyCommandV1 = EditCommandEnvelope<
  typeof SET_HIDE_EMPTY_STAVES_POLICY_V1,
  SetHideEmptyStavesPolicyPayloadV1
>;
export type SetInstrumentVisibilityLayoutOverrideCommandV1 =
  EditCommandEnvelope<
    typeof SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
    SetInstrumentVisibilityLayoutOverridePayloadV1
  >;
export type RemoveInstrumentVisibilityLayoutOverrideCommandV1 =
  EditCommandEnvelope<
    typeof REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
    RemoveInstrumentVisibilityLayoutOverridePayloadV1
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

export const setStaffVisibilityOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetStaffVisibilityOverrideCommandV1
> = {
  type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetStaffVisibilityOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetStaffVisibilityOverride({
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

export const removeStaffVisibilityOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveStaffVisibilityOverrideCommandV1
> = {
  type: REMOVE_STAFF_VISIBILITY_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveStaffVisibilityOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveStaffVisibilityOverride({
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

export const setHideEmptyStavesPolicyV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetHideEmptyStavesPolicyCommandV1
> = {
  type: SET_HIDE_EMPTY_STAVES_POLICY_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetHideEmptyStavesPolicy({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetHideEmptyStavesPolicy({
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

export const setInstrumentVisibilityLayoutOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetInstrumentVisibilityLayoutOverrideCommandV1
> = {
  type: SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetInstrumentVisibilityLayoutOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetInstrumentVisibilityLayoutOverride({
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

export const removeInstrumentVisibilityLayoutOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveInstrumentVisibilityLayoutOverrideCommandV1
> = {
  type: REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveInstrumentVisibilityLayoutOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveInstrumentVisibilityLayoutOverride({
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

export function registerVisibilityDirectiveHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setStaffVisibilityOverrideV1Handler);
  registerEditCommandHandler(registry, removeStaffVisibilityOverrideV1Handler);
  registerEditCommandHandler(registry, setHideEmptyStavesPolicyV1Handler);
  registerEditCommandHandler(
    registry,
    setInstrumentVisibilityLayoutOverrideV1Handler
  );
  registerEditCommandHandler(
    registry,
    removeInstrumentVisibilityLayoutOverrideV1Handler
  );
}

export function createVisibilityDirectiveRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerVisibilityDirectiveHandlers(registry);
  return registry;
}
