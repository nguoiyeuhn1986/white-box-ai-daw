/**
 * Phase 3J.4 — Vertical / family / system spacing command handlers.
 * Headless-safe. No React / Zustand / VexFlow. No note/y-coordinate mutation.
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
  REMOVE_VERTICAL_SPACING_OVERRIDE_V1,
  SET_FAMILY_SPACING_OVERRIDE_V1,
  SET_SYSTEM_SPACING_POLICY_V1,
  SET_VERTICAL_SPACING_OVERRIDE_V1,
  type RemoveVerticalSpacingOverridePayloadV1,
  type SetFamilySpacingOverridePayloadV1,
  type SetSystemSpacingPolicyPayloadV1,
  type SetVerticalSpacingOverridePayloadV1,
} from "./commands";
import {
  planRemoveVerticalSpacingOverride,
  planSetFamilySpacingOverride,
  planSetSystemSpacingPolicy,
  planSetVerticalSpacingOverride,
} from "./planSpacingDirectives";
import { applyEngravingDirectiveMutation } from "./applyBreakPlans";
import { engravingChangeSetToEditChangeSet } from "./engravingChangeSetBridge";
import type { EngravingDiagnostic } from "./diagnostics";

export type SetVerticalSpacingOverrideCommandV1 = EditCommandEnvelope<
  typeof SET_VERTICAL_SPACING_OVERRIDE_V1,
  SetVerticalSpacingOverridePayloadV1
>;
export type RemoveVerticalSpacingOverrideCommandV1 = EditCommandEnvelope<
  typeof REMOVE_VERTICAL_SPACING_OVERRIDE_V1,
  RemoveVerticalSpacingOverridePayloadV1
>;
export type SetSystemSpacingPolicyCommandV1 = EditCommandEnvelope<
  typeof SET_SYSTEM_SPACING_POLICY_V1,
  SetSystemSpacingPolicyPayloadV1
>;
export type SetFamilySpacingOverrideCommandV1 = EditCommandEnvelope<
  typeof SET_FAMILY_SPACING_OVERRIDE_V1,
  SetFamilySpacingOverridePayloadV1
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

export const setVerticalSpacingOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetVerticalSpacingOverrideCommandV1
> = {
  type: SET_VERTICAL_SPACING_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetVerticalSpacingOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetVerticalSpacingOverride({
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

export const removeVerticalSpacingOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveVerticalSpacingOverrideCommandV1
> = {
  type: REMOVE_VERTICAL_SPACING_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveVerticalSpacingOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveVerticalSpacingOverride({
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

export const setSystemSpacingPolicyV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetSystemSpacingPolicyCommandV1
> = {
  type: SET_SYSTEM_SPACING_POLICY_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetSystemSpacingPolicy({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetSystemSpacingPolicy({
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

export const setFamilySpacingOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetFamilySpacingOverrideCommandV1
> = {
  type: SET_FAMILY_SPACING_OVERRIDE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetFamilySpacingOverride({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetFamilySpacingOverride({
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

export function registerSpacingDirectiveHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setVerticalSpacingOverrideV1Handler);
  registerEditCommandHandler(registry, removeVerticalSpacingOverrideV1Handler);
  registerEditCommandHandler(registry, setSystemSpacingPolicyV1Handler);
  registerEditCommandHandler(registry, setFamilySpacingOverrideV1Handler);
}

export function createSpacingDirectiveRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerSpacingDirectiveHandlers(registry);
  return registry;
}
