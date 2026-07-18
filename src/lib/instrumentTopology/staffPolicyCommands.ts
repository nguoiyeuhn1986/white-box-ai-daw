/**
 * Phase 3H.7 — SET transposition / clef / staff-type policy handlers.
 */

import {
  appliedEditResult,
  registerEditCommandHandler,
  rejectedEditResult,
  type CommandBusHistoryState,
  type EditCommandEnvelope,
  type EditCommandHandler,
  type EditCommandRegistry,
  type EditCommandDiagnostic,
} from "@/lib/editing/commandBus";
import {
  SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
  SET_STAFF_CLEF_POLICY_V1,
  SET_STAFF_TYPE_V1,
  TOPOLOGY_COMMAND_VERSION,
  type SetInstrumentTranspositionPolicyPayloadV1,
  type SetStaffClefPolicyPayloadV1,
  type SetStaffTypePayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  applySetInstrumentTranspositionPolicyPlan,
  applySetStaffClefPolicyPlan,
  applySetStaffTypePlan,
} from "./applyStaffPolicyPlans";
import { planSetInstrumentTranspositionPolicy } from "./planSetInstrumentTranspositionPolicy";
import { planSetStaffClefPolicy } from "./planSetStaffClefPolicy";
import { planSetStaffType } from "./planSetStaffType";
import { topologyChangeSetToEditChangeSet } from "./topologyChangeSetBridge";
import type { ScoreTopologySnapshot } from "./scoreTopologySnapshot";
import { ADD_INSTRUMENT_HANDLER_CAPABILITIES } from "./addInstrumentCommand";

const CAPABILITIES = ADD_INSTRUMENT_HANDLER_CAPABILITIES;

function toCommandDiagnostics(
  commandId: string,
  diagnostics: readonly TopologyDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId: commandId as EditCommandDiagnostic["commandId"],
    message: d.message,
    entityIds: d.entityIds ? [...d.entityIds] : undefined,
  }));
}

function scoreDoc(context: {
  scoreDocument?: Partial<ScoreTopologySnapshot>;
}) {
  return context.scoreDocument;
}

function fail(
  state: CommandBusHistoryState,
  commandId: string,
  diagnostics: readonly TopologyDiagnostic[],
  fallback: string
) {
  return rejectedEditResult(
    state,
    toCommandDiagnostics(
      commandId,
      diagnostics.length > 0
        ? diagnostics
        : [
            {
              code: TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_EDIT_UNSUPPORTED,
              severity: "error",
              message: fallback,
            },
          ]
    )
  );
}

export type SetInstrumentTranspositionPolicyCommandV1 = EditCommandEnvelope<
  typeof SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
  SetInstrumentTranspositionPolicyPayloadV1
>;

export const setInstrumentTranspositionPolicyV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetInstrumentTranspositionPolicyCommandV1
> = {
  type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planSetInstrumentTranspositionPolicy({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },
  execute(state, command, context) {
    const planned = planSetInstrumentTranspositionPolicy({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return fail(
        state,
        String(command.id),
        planned.diagnostics,
        "Set instrument transposition policy plan failed"
      );
    }
    return appliedEditResult(
      applySetInstrumentTranspositionPolicyPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type SetStaffClefPolicyCommandV1 = EditCommandEnvelope<
  typeof SET_STAFF_CLEF_POLICY_V1,
  SetStaffClefPolicyPayloadV1
>;

export const setStaffClefPolicyV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetStaffClefPolicyCommandV1
> = {
  type: SET_STAFF_CLEF_POLICY_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planSetStaffClefPolicy({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },
  execute(state, command, context) {
    const planned = planSetStaffClefPolicy({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return fail(
        state,
        String(command.id),
        planned.diagnostics,
        "Set staff clef policy plan failed"
      );
    }
    return appliedEditResult(
      applySetStaffClefPolicyPlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export type SetStaffTypeCommandV1 = EditCommandEnvelope<
  typeof SET_STAFF_TYPE_V1,
  SetStaffTypePayloadV1
>;

export const setStaffTypeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetStaffTypeCommandV1
> = {
  type: SET_STAFF_TYPE_V1,
  version: TOPOLOGY_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    const planned = planSetStaffType({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    return toCommandDiagnostics(String(command.id), planned.diagnostics);
  },
  execute(state, command, context) {
    const planned = planSetStaffType({
      state,
      command: {
        payload: command.payload,
        expectedRevision:
          command.expectedRevision !== undefined
            ? Number(command.expectedRevision)
            : undefined,
      },
      context: {
        currentRevision: Number(context.currentRevision),
        scoreDocument: scoreDoc(context),
      },
    });
    if (!planned.ok || !planned.details || !planned.changeSet) {
      return fail(
        state,
        String(command.id),
        planned.diagnostics,
        "Set staff type plan failed"
      );
    }
    return appliedEditResult(
      applySetStaffTypePlan(state, planned.details),
      topologyChangeSetToEditChangeSet(planned.changeSet),
      toCommandDiagnostics(String(command.id), planned.diagnostics)
    );
  },
};

export const SET_INSTRUMENT_TRANSPOSITION_POLICY_HANDLER_CAPABILITIES =
  CAPABILITIES;
export const SET_STAFF_CLEF_POLICY_HANDLER_CAPABILITIES = CAPABILITIES;
export const SET_STAFF_TYPE_HANDLER_CAPABILITIES = CAPABILITIES;

export function registerStaffPolicyHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setInstrumentTranspositionPolicyV1Handler);
  registerEditCommandHandler(registry, setStaffClefPolicyV1Handler);
  registerEditCommandHandler(registry, setStaffTypeV1Handler);
}
