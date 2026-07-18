/**
 * Phase 3I.7 — Score annotation command handlers.
 * Headless-safe. No React / Zustand / VexFlow / MIDI / playback imports.
 * Does not mutate Phase 3G expression/technique text.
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
  ADD_SCORE_ANNOTATION_V1,
  UPDATE_SCORE_ANNOTATION_V1,
  REMOVE_SCORE_ANNOTATION_V1,
  SCORE_EVENT_COMMAND_VERSION,
  type AddScoreAnnotationPayloadV1,
  type UpdateScoreAnnotationPayloadV1,
  type RemoveScoreAnnotationPayloadV1,
} from "./commands";
import {
  planAddScoreAnnotation,
  planUpdateScoreAnnotation,
  planRemoveScoreAnnotation,
} from "./planScoreAnnotation";
import {
  applyScoreAnnotationPlan,
  applyRemoveScoreAnnotationPlan,
} from "./applyScoreAnnotationPlans";
import { scoreEventChangeSetToEditChangeSet } from "./scoreEventChangeSetBridge";
import type { ScoreEventDiagnostic } from "./diagnostics";

export type AddScoreAnnotationCommandV1 = EditCommandEnvelope<
  typeof ADD_SCORE_ANNOTATION_V1,
  AddScoreAnnotationPayloadV1
>;
export type UpdateScoreAnnotationCommandV1 = EditCommandEnvelope<
  typeof UPDATE_SCORE_ANNOTATION_V1,
  UpdateScoreAnnotationPayloadV1
>;
export type RemoveScoreAnnotationCommandV1 = EditCommandEnvelope<
  typeof REMOVE_SCORE_ANNOTATION_V1,
  RemoveScoreAnnotationPayloadV1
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

export const addScoreAnnotationV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AddScoreAnnotationCommandV1
> = {
  type: ADD_SCORE_ANNOTATION_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planAddScoreAnnotation({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planAddScoreAnnotation({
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
      applyScoreAnnotationPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const updateScoreAnnotationV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  UpdateScoreAnnotationCommandV1
> = {
  type: UPDATE_SCORE_ANNOTATION_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planUpdateScoreAnnotation({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planUpdateScoreAnnotation({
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
      applyScoreAnnotationPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeScoreAnnotationV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveScoreAnnotationCommandV1
> = {
  type: REMOVE_SCORE_ANNOTATION_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveScoreAnnotation({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveScoreAnnotation({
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
      applyRemoveScoreAnnotationPlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerScoreAnnotationHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, addScoreAnnotationV1Handler);
  registerEditCommandHandler(registry, updateScoreAnnotationV1Handler);
  registerEditCommandHandler(registry, removeScoreAnnotationV1Handler);
}

export function createScoreAnnotationRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerScoreAnnotationHandlers(registry);
  return registry;
}
