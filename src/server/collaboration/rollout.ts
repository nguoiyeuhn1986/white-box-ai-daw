/**
 * Phase 10.9 — Staged production rollout and deterministic rollback decisions.
 */

import { deepFreezeCanonical } from "@/lib/collaboration";
import type { CollaborationProductionReadiness } from "./productionSecurity";

export const COLLABORATION_ROLLOUT_STAGES = Object.freeze([
  "migration",
  "single-node",
  "backup-drill",
  "invites",
  "two-nodes",
  "reconnect",
  "key-rotation",
  "failure-injection",
  "wider-rollout",
] as const);

export type CollaborationRolloutStage =
  (typeof COLLABORATION_ROLLOUT_STAGES)[number];

export type CollaborationRolloutGateId =
  | "schema.compatible"
  | "repository.reachable"
  | "auth.keys.usable"
  | "signing.keys.usable"
  | "fanout.subscription.ready"
  | "recovery.smoke.passed"
  | "backup.drill.passed"
  | "invite.flow.passed"
  | "multi.node.passed"
  | "reconnect.passed"
  | "key.rotation.passed"
  | "failure.injection.passed";

export type CollaborationRolloutGateResult = Readonly<{
  id: CollaborationRolloutGateId;
  passed: boolean;
}>;

export type CollaborationRollbackDecision = Readonly<{
  rollback: boolean;
  reasonCode:
    | "ROLLOUT_NONE"
    | "ROLLOUT_GATE_FAILED"
    | "ROLLOUT_READINESS_FAILED";
  failedStage: CollaborationRolloutStage;
  failedGateId: CollaborationRolloutGateId | "readiness";
}>;

export type CollaborationRolloutStatus = Readonly<{
  stage: CollaborationRolloutStage;
  stageIndex: number;
  completedStages: readonly CollaborationRolloutStage[];
  pendingGateIds: readonly CollaborationRolloutGateId[];
  rollback: CollaborationRollbackDecision;
  readyForTraffic: boolean;
}>;

const STAGE_REQUIRED_GATES = Object.freeze({
  migration: ["schema.compatible", "repository.reachable"],
  "single-node": [
    "auth.keys.usable",
    "signing.keys.usable",
    "fanout.subscription.ready",
    "recovery.smoke.passed",
  ],
  "backup-drill": ["backup.drill.passed"],
  invites: ["invite.flow.passed"],
  "two-nodes": ["multi.node.passed"],
  reconnect: ["reconnect.passed"],
  "key-rotation": ["key.rotation.passed"],
  "failure-injection": ["failure.injection.passed"],
  "wider-rollout": ["recovery.smoke.passed"],
} satisfies Record<CollaborationRolloutStage, readonly CollaborationRolloutGateId[]>);

function stageIndex(stage: CollaborationRolloutStage): number {
  return COLLABORATION_ROLLOUT_STAGES.indexOf(stage);
}

function gateMap(
  gateResults: readonly CollaborationRolloutGateResult[]
): Readonly<Record<CollaborationRolloutGateId, boolean>> {
  const map = {} as Record<CollaborationRolloutGateId, boolean>;
  for (const gate of gateResults) {
    map[gate.id] = gate.passed;
  }
  return Object.freeze(map);
}

export function requiredCollaborationRolloutGates(
  stage: CollaborationRolloutStage
): readonly CollaborationRolloutGateId[] {
  return STAGE_REQUIRED_GATES[stage];
}

export function evaluateCollaborationRolloutStageGates(input: {
  stage: CollaborationRolloutStage;
  gateResults: readonly CollaborationRolloutGateResult[];
}): Readonly<{ passed: boolean; failedGateId?: CollaborationRolloutGateId }> {
  const results = gateMap(input.gateResults);
  for (const gateId of STAGE_REQUIRED_GATES[input.stage]) {
    if (!results[gateId]) {
      return Object.freeze({ passed: false, failedGateId: gateId });
    }
  }
  return Object.freeze({ passed: true });
}

export function decideCollaborationRollback(input: {
  stage: CollaborationRolloutStage;
  gateResults: readonly CollaborationRolloutGateResult[];
  readiness?: CollaborationProductionReadiness;
}): CollaborationRollbackDecision {
  const stageEvaluation = evaluateCollaborationRolloutStageGates({
    stage: input.stage,
    gateResults: input.gateResults,
  });
  if (!stageEvaluation.passed) {
    return Object.freeze({
      rollback: true,
      reasonCode: "ROLLOUT_GATE_FAILED",
      failedStage: input.stage,
      failedGateId: stageEvaluation.failedGateId!,
    });
  }
  if (input.readiness && !input.readiness.ready) {
    return Object.freeze({
      rollback: true,
      reasonCode: "ROLLOUT_READINESS_FAILED",
      failedStage: input.stage,
      failedGateId: "readiness",
    });
  }
  return Object.freeze({
    rollback: false,
    reasonCode: "ROLLOUT_NONE",
    failedStage: input.stage,
    failedGateId: "readiness",
  });
}

export function advanceCollaborationRolloutStage(input: {
  currentStage: CollaborationRolloutStage;
  gateResults: readonly CollaborationRolloutGateResult[];
  readiness?: CollaborationProductionReadiness;
}): Readonly<{
  nextStage: CollaborationRolloutStage;
  advanced: boolean;
  rollback: CollaborationRollbackDecision;
}> {
  const rollback = decideCollaborationRollback({
    stage: input.currentStage,
    gateResults: input.gateResults,
    readiness: input.readiness,
  });
  if (rollback.rollback) {
    return Object.freeze({
      nextStage: input.currentStage,
      advanced: false,
      rollback,
    });
  }
  const currentIndex = stageIndex(input.currentStage);
  const nextStage =
    COLLABORATION_ROLLOUT_STAGES[
      Math.min(currentIndex + 1, COLLABORATION_ROLLOUT_STAGES.length - 1)
    ]!;
  return Object.freeze({
    nextStage,
    advanced: nextStage !== input.currentStage,
    rollback,
  });
}

export function projectCollaborationRolloutStatus(input: {
  stage: CollaborationRolloutStage;
  gateResults: readonly CollaborationRolloutGateResult[];
  readiness: CollaborationProductionReadiness;
}): CollaborationRolloutStatus {
  const currentIndex = stageIndex(input.stage);
  const results = gateMap(input.gateResults);
  const pendingGateIds = STAGE_REQUIRED_GATES[input.stage].filter(
    (gateId) => !results[gateId]
  );
  const rollback = decideCollaborationRollback({
    stage: input.stage,
    gateResults: input.gateResults,
    readiness: input.readiness,
  });
  return deepFreezeCanonical({
    stage: input.stage,
    stageIndex: currentIndex,
    completedStages: Object.freeze(
      COLLABORATION_ROLLOUT_STAGES.slice(0, currentIndex)
    ),
    pendingGateIds: Object.freeze(pendingGateIds),
    rollback,
    readyForTraffic:
      input.readiness.ready &&
      !rollback.rollback &&
      input.stage !== "migration",
  });
}

export function createCollaborationRolloutPlan(input?: {
  stage?: CollaborationRolloutStage;
}): CollaborationRolloutStatus {
  const stage = input?.stage ?? "migration";
  return projectCollaborationRolloutStatus({
    stage,
    gateResults: [],
    readiness: deepFreezeCanonical({
      ready: false,
      checks: Object.freeze([]),
    }),
  });
}
