/**
 * Phase 3I.2 — SET_TIME_SIGNATURE_V1 / REMOVE_TIME_SIGNATURE_V1 handlers.
 * Headless-safe. No React / Zustand / VexFlow imports.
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
  SET_TIME_SIGNATURE_V1,
  REMOVE_TIME_SIGNATURE_V1,
  SCORE_EVENT_COMMAND_VERSION,
  type SetTimeSignaturePayloadV1,
  type RemoveTimeSignaturePayloadV1,
} from "./commands";
import {
  planTimeSignatureChange,
  type TimeSignatureChangePlanDetails,
} from "./planTimeSignatureChange";
import { planRemoveTimeSignature } from "./planRemoveTimeSignature";
import {
  applyRemoveTimeSignaturePlan,
  applyTimeSignatureChangePlan,
} from "./applyTimeSignaturePlans";
import { scoreEventChangeSetToEditChangeSet } from "./scoreEventChangeSetBridge";
import type { ScoreEventDiagnostic } from "./diagnostics";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";

export type SetTimeSignatureCommandV1 = EditCommandEnvelope<
  typeof SET_TIME_SIGNATURE_V1,
  SetTimeSignaturePayloadV1
>;

export type RemoveTimeSignatureCommandV1 = EditCommandEnvelope<
  typeof REMOVE_TIME_SIGNATURE_V1,
  RemoveTimeSignaturePayloadV1
>;

export const SET_TIME_SIGNATURE_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["currentPart", "fullScore", "system", "import"],
    allowedSurfaces: ["headless", "currentPart"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

export const REMOVE_TIME_SIGNATURE_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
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

/** Optional planner context attached via module for tests (pickup overrides). */
let pickupDurationOverrides:
  | ReadonlyMap<MeasureId, Rational>
  | undefined;

export function setTimeSignaturePickupOverridesForTests(
  pickups: ReadonlyMap<MeasureId, Rational> | undefined
): void {
  pickupDurationOverrides = pickups;
}

export const setTimeSignatureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetTimeSignatureCommandV1
> = {
  type: SET_TIME_SIGNATURE_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: SET_TIME_SIGNATURE_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const planned = planTimeSignatureChange({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
      pickupDurations: pickupDurationOverrides,
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },

  execute(state, command, context) {
    const planned = planTimeSignatureChange({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
      idFactory: context.idFactory,
      pickupDurations: pickupDurationOverrides,
    });

    if (!planned.ok || !planned.details || !planned.changeSet) {
      return rejectedEditResult(
        state,
        toCommandDiagnostics(String(command.id), planned.diagnostics)
      );
    }

    const next = applyTimeSignatureChangePlan(
      state,
      planned.details as TimeSignatureChangePlanDetails
    );
    return appliedEditResult(
      next,
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const removeTimeSignatureV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveTimeSignatureCommandV1
> = {
  type: REMOVE_TIME_SIGNATURE_V1,
  version: SCORE_EVENT_COMMAND_VERSION,
  capabilities: REMOVE_TIME_SIGNATURE_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const planned = planRemoveTimeSignature({
      state,
      payload: command.payload,
      expectedRevision: Number(command.expectedRevision),
      currentRevision: Number(context.currentRevision),
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },

  execute(state, command, context) {
    const planned = planRemoveTimeSignature({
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
    const next = applyRemoveTimeSignaturePlan(state, planned.details);
    return appliedEditResult(
      next,
      scoreEventChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export function registerTimeSignatureHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setTimeSignatureV1Handler);
  registerEditCommandHandler(registry, removeTimeSignatureV1Handler);
}

export function createTimeSignatureRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerTimeSignatureHandlers(registry);
  return registry;
}

export { SCORE_EVENT_COMMAND_VERSION };
