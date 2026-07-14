/**
 * Phase 3A.6 — Orchestrate domain events + invalidation after committed edits.
 *
 * Pure command/history layers remain side-effect free; this adapter boundary
 * publishes events and applies cache invalidation after successful commits.
 */

import { assertAppliedChangeSetCompleteness } from "./changeSetAssertions";
import type { EditingDomainEvent } from "./domainEvents";
import type { EditTransactionId, EditRevision } from "./ids";
import {
  deriveEditInvalidationPlan,
  EMPTY_EDIT_INVALIDATION_PLAN,
  type EditInvalidationPlan,
  type EditSystemMapping,
} from "./invalidationPlan";
import type { EditSideEffectAdapter } from "./sideEffects";
import type { CommandBusHistoryState } from "./historyState";
import type { EditChangeSet, EditCommandDiagnostic } from "./types";
import { EMPTY_EDIT_CHANGE_SET } from "./changeSet";

export type PublishEditEffectsInput = {
  sideEffects: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
  previousState?: Readonly<CommandBusHistoryState>;
  nextState?: Readonly<CommandBusHistoryState>;
};

export type PublishAppliedEditEffectsInput = PublishEditEffectsInput & {
  transactionId: EditTransactionId;
  revision: EditRevision;
  changeSet: EditChangeSet;
  beforeState: Readonly<CommandBusHistoryState>;
  afterState: Readonly<CommandBusHistoryState>;
};

export type PublishRejectedEditEffectsInput = {
  sideEffects: EditSideEffectAdapter;
  transactionId: EditTransactionId;
  diagnostics: readonly EditCommandDiagnostic[];
};

export type PublishHistoryEditEffectsInput = PublishEditEffectsInput & {
  kind: "undo" | "redo";
  revision: EditRevision;
  changeSet: EditChangeSet;
  beforeState: Readonly<CommandBusHistoryState>;
  afterState: Readonly<CommandBusHistoryState>;
};

export type EditEffectsResult = {
  invalidationPlan: EditInvalidationPlan;
  events: EditingDomainEvent[];
  diagnostics: EditCommandDiagnostic[];
};

function escalateToConservativePlan(
  plan: EditInvalidationPlan,
  mapping?: EditSystemMapping
): EditInvalidationPlan {
  if (plan.invalidateAllSystems) return plan;
  return {
    ...plan,
    invalidateAllSystems: true,
    affectedSystemIds:
      mapping?.allSystemIds && mapping.allSystemIds.length > 0
        ? mapping.allSystemIds
        : plan.affectedSystemIds,
  };
}

/**
 * After a successful applied commit: assert ChangeSet, derive invalidation,
 * apply side effects, emit EDIT_TRANSACTION_APPLIED.
 */
export function publishAppliedEditEffects(
  input: PublishAppliedEditEffectsInput
): EditEffectsResult {
  const diagnostics = assertAppliedChangeSetCompleteness({
    changeSet: input.changeSet,
    beforeState: input.beforeState,
    afterState: input.afterState,
    systemMapping: input.systemMapping,
  });

  for (const d of diagnostics) {
    input.sideEffects.publishDevDiagnostic?.(d);
  }

  let plan = deriveEditInvalidationPlan({
    previousState: input.beforeState,
    nextState: input.afterState,
    changeSet: input.changeSet,
    systemMapping: input.systemMapping,
  });

  const hasErrors = diagnostics.some((d) => d.severity === "error");
  if (hasErrors) {
    // Fail safe: do not leave stale cache when ChangeSet is incomplete.
    plan = escalateToConservativePlan(plan, input.systemMapping);
  }

  if (
    plan !== EMPTY_EDIT_INVALIDATION_PLAN &&
    (plan.invalidateAllSystems ||
      plan.affectedSystemIds.length > 0 ||
      plan.invalidateTopology)
  ) {
    input.sideEffects.applyInvalidation(plan);
  }

  input.sideEffects.updateRenderRevision?.(input.revision);
  input.sideEffects.notifyDerivedScoreSync?.();

  const event: EditingDomainEvent = {
    type: "EDIT_TRANSACTION_APPLIED",
    transactionId: input.transactionId,
    revision: input.revision,
    changeSet: input.changeSet,
  };
  input.sideEffects.publishEvent(event);

  return {
    invalidationPlan: plan,
    events: [event],
    diagnostics,
  };
}

/**
 * Rejected transactions emit EDIT_TRANSACTION_REJECTED and never invalidate.
 */
export function publishRejectedEditEffects(
  input: PublishRejectedEditEffectsInput
): EditEffectsResult {
  const event: EditingDomainEvent = {
    type: "EDIT_TRANSACTION_REJECTED",
    transactionId: input.transactionId,
    diagnostics: [...input.diagnostics],
  };
  input.sideEffects.publishEvent(event);
  return {
    invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
    events: [event],
    diagnostics: [],
  };
}

/**
 * Undo/Redo: derive equivalent invalidation from the entry ChangeSet and emit
 * history domain events. Does not re-execute command heuristics.
 */
export function publishHistoryEditEffects(
  input: PublishHistoryEditEffectsInput
): EditEffectsResult {
  const changeSet = input.changeSet ?? EMPTY_EDIT_CHANGE_SET;
  const plan = deriveEditInvalidationPlan({
    previousState: input.beforeState,
    nextState: input.afterState,
    changeSet,
    systemMapping: input.systemMapping,
  });

  if (
    plan !== EMPTY_EDIT_INVALIDATION_PLAN &&
    (plan.invalidateAllSystems ||
      plan.affectedSystemIds.length > 0 ||
      plan.invalidateTopology)
  ) {
    input.sideEffects.applyInvalidation(plan);
  }

  input.sideEffects.updateRenderRevision?.(input.revision);
  input.sideEffects.notifyDerivedScoreSync?.();

  const event: EditingDomainEvent =
    input.kind === "undo"
      ? {
          type: "EDIT_HISTORY_UNDO",
          revision: input.revision,
          changeSet,
        }
      : {
          type: "EDIT_HISTORY_REDO",
          revision: input.revision,
          changeSet,
        };
  input.sideEffects.publishEvent(event);

  return {
    invalidationPlan: plan,
    events: [event],
    diagnostics: [],
  };
}

/**
 * Opening Current Part (or any non-edit navigation) produces no invalidation
 * and no domain edit events.
 */
export function publishCurrentPartOpenEffects(): EditEffectsResult {
  return {
    invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
    events: [],
    diagnostics: [],
  };
}
