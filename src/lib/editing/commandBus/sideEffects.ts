/**
 * Phase 3A.6 — Side-effect boundary for editing domain events + invalidation.
 *
 * Keeps cache/render/sync effects out of handlers, validators, and dispatchers.
 */

import type { EditingDomainEvent } from "./domainEvents";
import type { EditRevision } from "./ids";
import type {
  EditInvalidationPlan,
} from "./invalidationPlan";
import type { EditCommandDiagnostic } from "./types";

export type EditSideEffectAdapter = {
  /** Invalidate Full Score system cache according to the plan. */
  applyInvalidation(plan: EditInvalidationPlan): void;
  /** Publish a serializable domain event after commit / rejection. */
  publishEvent(event: EditingDomainEvent): void;
  /** Optional: bump derived/runtime render revision. */
  updateRenderRevision?(revision: EditRevision): void;
  /** Optional: notify derived score synchronization. */
  notifyDerivedScoreSync?(): void;
  /** Optional: development diagnostics channel. */
  publishDevDiagnostic?(diagnostic: EditCommandDiagnostic): void;
};

export type InMemoryEditSideEffectState = {
  events: EditingDomainEvent[];
  invalidationPlans: EditInvalidationPlan[];
  renderRevisions: EditRevision[];
  derivedSyncCount: number;
  diagnostics: EditCommandDiagnostic[];
  /** Simulated cache: systemId → present */
  cachedSystemIds: Set<string>;
};

export function createInMemoryEditSideEffectState(
  initialCachedSystemIds: readonly string[] = []
): InMemoryEditSideEffectState {
  return {
    events: [],
    invalidationPlans: [],
    renderRevisions: [],
    derivedSyncCount: 0,
    diagnostics: [],
    cachedSystemIds: new Set(initialCachedSystemIds),
  };
}

/**
 * In-memory side-effect adapter for tests and headless orchestration.
 */
export function createInMemoryEditSideEffectAdapter(
  state: InMemoryEditSideEffectState
): EditSideEffectAdapter {
  return {
    applyInvalidation(plan) {
      state.invalidationPlans.push(plan);
      if (plan.invalidateAllSystems) {
        state.cachedSystemIds.clear();
        return;
      }
      for (const systemId of plan.affectedSystemIds) {
        state.cachedSystemIds.delete(String(systemId));
      }
    },
    publishEvent(event) {
      state.events.push(event);
    },
    updateRenderRevision(revision) {
      state.renderRevisions.push(revision);
    },
    notifyDerivedScoreSync() {
      state.derivedSyncCount += 1;
    },
    publishDevDiagnostic(diagnostic) {
      state.diagnostics.push(diagnostic);
    },
  };
}
