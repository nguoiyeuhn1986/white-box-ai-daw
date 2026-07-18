/**
 * Phase 3I.3 — Key signature / tonality command handlers.
 * Headless-safe. No React / Zustand / VexFlow / MIDI imports.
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
  SET_KEY_SIGNATURE_V1,
  REMOVE_KEY_SIGNATURE_V1,
  SET_TONALITY_CONTEXT_V1,
  REMOVE_TONALITY_CONTEXT_V1,
  SCORE_EVENT_COMMAND_VERSION,
  type SetKeySignaturePayloadV1,
  type RemoveKeySignaturePayloadV1,
  type SetTonalityContextPayloadV1,
  type RemoveTonalityContextPayloadV1,
} from "./commands";
import { planKeySignatureChange } from "./planKeySignatureChange";
import { planRemoveKeySignature } from "./planRemoveKeySignature";
import {
  applyKeySignatureChangePlan,
  applyRemoveKeySignaturePlan,
} from "./applyKeySignaturePlans";
import { scoreEventChangeSetToEditChangeSet } from "./scoreEventChangeSetBridge";
import type { ScoreEventDiagnostic } from "./diagnostics";
import { registerTimeSignatureHandlers } from "./timeSignatureCommands";
import { registerTempoHandlers } from "./tempoCommands";
import { registerClefHandlers } from "./clefCommands";
import { registerConductorMarkHandlers } from "./conductorMarkCommands";
import { registerScoreAnnotationHandlers } from "./scoreAnnotationCommands";
import { registerStaffMeterContextHandlers } from "./staffMeterContextCommands";

export type SetKeySignatureCommandV1 = EditCommandEnvelope<
  typeof SET_KEY_SIGNATURE_V1,
  SetKeySignaturePayloadV1
>;
export type RemoveKeySignatureCommandV1 = EditCommandEnvelope<
  typeof REMOVE_KEY_SIGNATURE_V1,
  RemoveKeySignaturePayloadV1
>;
export type SetTonalityContextCommandV1 = EditCommandEnvelope<
  typeof SET_TONALITY_CONTEXT_V1,
  SetTonalityContextPayloadV1
>;
export type RemoveTonalityContextCommandV1 = EditCommandEnvelope<
  typeof REMOVE_TONALITY_CONTEXT_V1,
  RemoveTonalityContextPayloadV1
>;

const CAPABILITIES: EditCommandHandlerCapabilities = {
  allowedSources: ["currentPart", "fullScore", "system", "import"],
  allowedSurfaces: ["headless", "currentPart"],
  requiresActiveInstrument: false,
  headlessSafe: true,
};

export const SET_KEY_SIGNATURE_HANDLER_CAPABILITIES = CAPABILITIES;
export const REMOVE_KEY_SIGNATURE_HANDLER_CAPABILITIES = CAPABILITIES;
export const SET_TONALITY_CONTEXT_HANDLER_CAPABILITIES = CAPABILITIES;
export const REMOVE_TONALITY_CONTEXT_HANDLER_CAPABILITIES = CAPABILITIES;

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

export const setKeySignatureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetKeySignatureCommandV1
> = {
  type: SET_KEY_SIGNATURE_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planKeySignatureChange({
        state,
        payload: command.payload,
        family: "keySignature",
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planKeySignatureChange({
      state,
      payload: command.payload,
      family: "keySignature",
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
      applyKeySignatureChangePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeKeySignatureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveKeySignatureCommandV1
> = {
  type: REMOVE_KEY_SIGNATURE_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveKeySignature({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveKeySignature({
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
      applyRemoveKeySignaturePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const setTonalityContextV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetTonalityContextCommandV1
> = {
  type: SET_TONALITY_CONTEXT_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planKeySignatureChange({
        state,
        payload: command.payload,
        family: "tonalityContext",
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planKeySignatureChange({
      state,
      payload: command.payload,
      family: "tonalityContext",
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
      applyKeySignatureChangePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeTonalityContextV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveTonalityContextCommandV1
> = {
  type: REMOVE_TONALITY_CONTEXT_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveKeySignature({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    const planned = planRemoveKeySignature({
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
      applyRemoveKeySignaturePlan(state, planned.details),
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerKeySignatureHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setKeySignatureV1Handler);
  registerEditCommandHandler(registry, removeKeySignatureV1Handler);
  registerEditCommandHandler(registry, setTonalityContextV1Handler);
  registerEditCommandHandler(registry, removeTonalityContextV1Handler);
}

export function createKeySignatureRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerKeySignatureHandlers(registry);
  return registry;
}

/** Combined meter + key + tempo + clef + conductor-mark registry. */
export function createScoreEventEditingRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerTimeSignatureHandlers(registry);
  registerKeySignatureHandlers(registry);
  registerTempoHandlers(registry);
  registerClefHandlers(registry);
  registerConductorMarkHandlers(registry);
  registerScoreAnnotationHandlers(registry);
  registerStaffMeterContextHandlers(registry);
  return registry;
}
