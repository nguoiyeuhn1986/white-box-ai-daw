/**
 * Phase 3I.6 — Rehearsal, bar-number policy, and navigation mark handlers.
 * Headless-safe. No React / Zustand / VexFlow / MIDI / playback imports.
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
  ADD_REHEARSAL_MARK_V1,
  UPDATE_REHEARSAL_MARK_V1,
  REMOVE_REHEARSAL_MARK_V1,
  ADD_NAVIGATION_MARK_V1,
  UPDATE_NAVIGATION_MARK_V1,
  REMOVE_NAVIGATION_MARK_V1,
  SET_BAR_NUMBER_POLICY_V1,
  SCORE_EVENT_COMMAND_VERSION,
  type AddRehearsalMarkPayloadV1,
  type UpdateRehearsalMarkPayloadV1,
  type RemoveRehearsalMarkPayloadV1,
  type AddNavigationMarkPayloadV1,
  type UpdateNavigationMarkPayloadV1,
  type RemoveNavigationMarkPayloadV1,
  type SetBarNumberPolicyPayloadV1,
} from "./commands";
import {
  planAddRehearsalMark,
  planUpdateRehearsalMark,
  planRemoveRehearsalMark,
} from "./planRehearsalMark";
import {
  planAddNavigationMark,
  planUpdateNavigationMark,
  planRemoveNavigationMark,
} from "./planNavigationMark";
import { planSetBarNumberPolicy } from "./planBarNumberPolicy";
import {
  applyRehearsalMarkPlan,
  applyRemoveRehearsalMarkPlan,
  applyNavigationMarkPlan,
  applyRemoveNavigationMarkPlan,
  applyBarNumberPolicyPlan,
} from "./applyConductorMarkPlans";
import { scoreEventChangeSetToEditChangeSet } from "./scoreEventChangeSetBridge";
import type { ScoreEventDiagnostic } from "./diagnostics";

export type AddRehearsalMarkCommandV1 = EditCommandEnvelope<
  typeof ADD_REHEARSAL_MARK_V1,
  AddRehearsalMarkPayloadV1
>;
export type UpdateRehearsalMarkCommandV1 = EditCommandEnvelope<
  typeof UPDATE_REHEARSAL_MARK_V1,
  UpdateRehearsalMarkPayloadV1
>;
export type RemoveRehearsalMarkCommandV1 = EditCommandEnvelope<
  typeof REMOVE_REHEARSAL_MARK_V1,
  RemoveRehearsalMarkPayloadV1
>;
export type AddNavigationMarkCommandV1 = EditCommandEnvelope<
  typeof ADD_NAVIGATION_MARK_V1,
  AddNavigationMarkPayloadV1
>;
export type UpdateNavigationMarkCommandV1 = EditCommandEnvelope<
  typeof UPDATE_NAVIGATION_MARK_V1,
  UpdateNavigationMarkPayloadV1
>;
export type RemoveNavigationMarkCommandV1 = EditCommandEnvelope<
  typeof REMOVE_NAVIGATION_MARK_V1,
  RemoveNavigationMarkPayloadV1
>;
export type SetBarNumberPolicyCommandV1 = EditCommandEnvelope<
  typeof SET_BAR_NUMBER_POLICY_V1,
  SetBarNumberPolicyPayloadV1
>;

const CAPABILITIES: EditCommandHandlerCapabilities = {
  allowedSources: ["currentPart", "fullScore", "system", "import"],
  allowedSurfaces: ["headless", "currentPart"],
  requiresActiveInstrument: false,
  headlessSafe: true,
};

function toCommandDiagnostics(
  commandId: string,
  diagnostics: readonly ScoreEventDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId: commandId as EditCommandDiagnostic["commandId"],
    message: d.message,
    entityIds: d.entityIds ? [...d.entityIds] : undefined,
  }));
}

export const addRehearsalMarkV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AddRehearsalMarkCommandV1
> = {
  type: ADD_REHEARSAL_MARK_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planAddRehearsalMark({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planAddRehearsalMark({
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
      applyRehearsalMarkPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const updateRehearsalMarkV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateRehearsalMarkCommandV1
> = {
  type: UPDATE_REHEARSAL_MARK_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planUpdateRehearsalMark({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planUpdateRehearsalMark({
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
      applyRehearsalMarkPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeRehearsalMarkV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveRehearsalMarkCommandV1
> = {
  type: REMOVE_REHEARSAL_MARK_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveRehearsalMark({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveRehearsalMark({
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
      applyRemoveRehearsalMarkPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const addNavigationMarkV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AddNavigationMarkCommandV1
> = {
  type: ADD_NAVIGATION_MARK_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planAddNavigationMark({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planAddNavigationMark({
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
      applyNavigationMarkPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const updateNavigationMarkV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateNavigationMarkCommandV1
> = {
  type: UPDATE_NAVIGATION_MARK_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planUpdateNavigationMark({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planUpdateNavigationMark({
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
      applyNavigationMarkPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeNavigationMarkV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveNavigationMarkCommandV1
> = {
  type: REMOVE_NAVIGATION_MARK_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveNavigationMark({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveNavigationMark({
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
      applyRemoveNavigationMarkPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const setBarNumberPolicyV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetBarNumberPolicyCommandV1
> = {
  type: SET_BAR_NUMBER_POLICY_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetBarNumberPolicy({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planSetBarNumberPolicy({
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
      applyBarNumberPolicyPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerConductorMarkHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, addRehearsalMarkV1Handler);
  registerEditCommandHandler(registry, updateRehearsalMarkV1Handler);
  registerEditCommandHandler(registry, removeRehearsalMarkV1Handler);
  registerEditCommandHandler(registry, addNavigationMarkV1Handler);
  registerEditCommandHandler(registry, updateNavigationMarkV1Handler);
  registerEditCommandHandler(registry, removeNavigationMarkV1Handler);
  registerEditCommandHandler(registry, setBarNumberPolicyV1Handler);
}

export function createConductorMarkRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerConductorMarkHandlers(registry);
  return registry;
}
