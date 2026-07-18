/**
 * Phase 3J.2 — System/page break and keep-together command handlers.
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
  ADD_PAGE_BREAK_V1,
  ADD_SYSTEM_BREAK_V1,
  ENGRAVING_COMMAND_VERSION,
  REMOVE_KEEP_MEASURES_TOGETHER_V1,
  REMOVE_PAGE_BREAK_V1,
  REMOVE_SYSTEM_BREAK_V1,
  SET_KEEP_MEASURES_TOGETHER_V1,
  type AddPageBreakPayloadV1,
  type AddSystemBreakPayloadV1,
  type RemoveKeepMeasuresTogetherPayloadV1,
  type RemovePageBreakPayloadV1,
  type RemoveSystemBreakPayloadV1,
  type SetKeepMeasuresTogetherPayloadV1,
} from "./commands";
import {
  planAddPageBreak,
  planAddSystemBreak,
  planRemoveKeepMeasuresTogether,
  planRemovePageBreak,
  planRemoveSystemBreak,
  planSetKeepMeasuresTogether,
} from "./planBreakDirectives";
import { applyEngravingDirectiveMutation } from "./applyBreakPlans";
import { engravingChangeSetToEditChangeSet } from "./engravingChangeSetBridge";
import type { EngravingDiagnostic } from "./diagnostics";

export type AddSystemBreakCommandV1 = EditCommandEnvelope<
  typeof ADD_SYSTEM_BREAK_V1,
  AddSystemBreakPayloadV1
>;
export type RemoveSystemBreakCommandV1 = EditCommandEnvelope<
  typeof REMOVE_SYSTEM_BREAK_V1,
  RemoveSystemBreakPayloadV1
>;
export type AddPageBreakCommandV1 = EditCommandEnvelope<
  typeof ADD_PAGE_BREAK_V1,
  AddPageBreakPayloadV1
>;
export type RemovePageBreakCommandV1 = EditCommandEnvelope<
  typeof REMOVE_PAGE_BREAK_V1,
  RemovePageBreakPayloadV1
>;
export type SetKeepMeasuresTogetherCommandV1 = EditCommandEnvelope<
  typeof SET_KEEP_MEASURES_TOGETHER_V1,
  SetKeepMeasuresTogetherPayloadV1
>;
export type RemoveKeepMeasuresTogetherCommandV1 = EditCommandEnvelope<
  typeof REMOVE_KEEP_MEASURES_TOGETHER_V1,
  RemoveKeepMeasuresTogetherPayloadV1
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

export const addSystemBreakV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AddSystemBreakCommandV1
> = {
  type: ADD_SYSTEM_BREAK_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planAddSystemBreak({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planAddSystemBreak({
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

export const removeSystemBreakV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveSystemBreakCommandV1
> = {
  type: REMOVE_SYSTEM_BREAK_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveSystemBreak({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveSystemBreak({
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

export const addPageBreakV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AddPageBreakCommandV1
> = {
  type: ADD_PAGE_BREAK_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planAddPageBreak({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planAddPageBreak({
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

export const removePageBreakV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemovePageBreakCommandV1
> = {
  type: REMOVE_PAGE_BREAK_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemovePageBreak({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemovePageBreak({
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

export const setKeepMeasuresTogetherV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetKeepMeasuresTogetherCommandV1
> = {
  type: SET_KEEP_MEASURES_TOGETHER_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetKeepMeasuresTogether({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetKeepMeasuresTogether({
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

export const removeKeepMeasuresTogetherV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveKeepMeasuresTogetherCommandV1
> = {
  type: REMOVE_KEEP_MEASURES_TOGETHER_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveKeepMeasuresTogether({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveKeepMeasuresTogether({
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

export function registerBreakDirectiveHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, addSystemBreakV1Handler);
  registerEditCommandHandler(registry, removeSystemBreakV1Handler);
  registerEditCommandHandler(registry, addPageBreakV1Handler);
  registerEditCommandHandler(registry, removePageBreakV1Handler);
  registerEditCommandHandler(registry, setKeepMeasuresTogetherV1Handler);
  registerEditCommandHandler(registry, removeKeepMeasuresTogetherV1Handler);
}

export function createBreakDirectiveRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerBreakDirectiveHandlers(registry);
  return registry;
}
