/**
 * Phase 12.3 — Manual structural/topology merge resolution model.
 *
 * Manual resolutions never mutate score state directly. They produce validated
 * canonical merge plans for the command bus to apply later.
 */

import { cloneCanonicalJson, collaborationFingerprint, deepFreezeCanonical } from "../canonicalJson";
import type { CollaborationActorId, CollaborationScopeKind } from "../types";
import {
  asSemanticMergeConflictId,
  asSemanticMergePlanId,
  asSemanticMergeRequestId,
  asSemanticMergeResolutionId,
} from "./identity";
import { asCollaborationOperationId } from "../identity";
import {
  createSemanticMergePlan,
  createSemanticMergeRequest,
  validateSemanticMergePlan,
  validateSemanticMergeRequest,
} from "./normalization";
import {
  createStructuralTopologyDescriptor,
  type StructuralTopologyMergeEvaluation,
  type StructuralTopologyOperationDescriptor,
} from "./structuralMerge";
import { evaluateStructuralTopologyMerge } from "./topologyMerge";
import type {
  SemanticMergeConflictGraph,
  SemanticMergeConflictNode,
  SemanticMergePlan,
  SemanticMergeRequest,
  SemanticMergeResolution,
} from "./types";

export const MANUAL_MERGE_RESOLUTION_KINDS = Object.freeze([
  "chooseHead",
  "chooseIncoming",
  "chooseExplicitReplacement",
  "remapAnchor",
  "dropIncoming",
  "abortMerge",
] as const);

export type ManualMergeResolutionKind =
  (typeof MANUAL_MERGE_RESOLUTION_KINDS)[number];

export type ManualMergeResolution = Readonly<{
  kind: ManualMergeResolutionKind;
  conflictId: string;
  expectedProjectVersion: number;
  expectedHeadFingerprint: string;
  resolutionFingerprint: string;
  actorId: CollaborationActorId;
  accountId?: string;
  explicitReplacementFingerprint?: string;
  remapTargetAnchorId?: string;
}>;

export type StructuralTopologyBranchSnapshot = Readonly<{
  revision: number;
  fingerprint: string;
  descriptors: readonly StructuralTopologyOperationDescriptor[];
}>;

export type StructuralTopologyThreeWayMergeStatus =
  | "auto"
  | "manual"
  | "reject"
  | "noop";

export type StructuralTopologyMergeProof = Readonly<{
  ruleId: string;
  relation: SemanticMergeConflictNode["relation"];
  disposition: SemanticMergeConflictNode["disposition"];
  summary: string;
  conflictId: string;
}>;

export type StructuralTopologyThreeWayMergeResult = Readonly<{
  status: StructuralTopologyThreeWayMergeStatus;
  request: SemanticMergeRequest;
  plan: SemanticMergePlan;
  proofs: readonly StructuralTopologyMergeProof[];
  createsRevision: boolean;
}>;

export type PlanStructuralTopologyThreeWayMergeInput = Readonly<{
  requestId: string;
  planId: string;
  base: StructuralTopologyBranchSnapshot;
  head: StructuralTopologyBranchSnapshot;
  incoming: StructuralTopologyOperationDescriptor;
  lineage: import("./anchorRemap").AnchorLineageGraph;
  actorId: CollaborationActorId;
  clientSequence?: number;
  lamport?: number;
  createdAtUnixMs?: number;
  editedChildMeasureIds?: ReadonlySet<string>;
  deletedAnchorIds?: ReadonlySet<string>;
  topologyDependencyNodeIds?: readonly string[];
  topologyDependencyEdges?: ReadonlyArray<{
    fromAnchorId: string;
    toAnchorId: string;
  }>;
}>;

function uniqueSorted(values: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(values.filter((value) => value.length > 0))].sort()
  );
}

function dispositionForKind(kind: ManualMergeResolutionKind): SemanticMergeResolution["disposition"] {
  switch (kind) {
    case "chooseHead":
      return "keepHead";
    case "chooseIncoming":
    case "chooseExplicitReplacement":
    case "remapAnchor":
      return "applyIncoming";
    case "dropIncoming":
      return "noop";
    case "abortMerge":
      return "reject";
  }
}

export function manualMergeResolutionFingerprintInput(
  resolution: Omit<ManualMergeResolution, "resolutionFingerprint">
): Record<string, unknown> {
  return {
    kind: resolution.kind,
    conflictId: resolution.conflictId,
    expectedProjectVersion: resolution.expectedProjectVersion,
    expectedHeadFingerprint: resolution.expectedHeadFingerprint,
    actorId: resolution.actorId,
    ...(resolution.accountId !== undefined ? { accountId: resolution.accountId } : {}),
    ...(resolution.explicitReplacementFingerprint !== undefined
      ? { explicitReplacementFingerprint: resolution.explicitReplacementFingerprint }
      : {}),
    ...(resolution.remapTargetAnchorId !== undefined
      ? { remapTargetAnchorId: resolution.remapTargetAnchorId }
      : {}),
  };
}

export function createManualMergeResolution(input: {
  kind: ManualMergeResolutionKind;
  conflictId: string;
  expectedProjectVersion: number;
  expectedHeadFingerprint: string;
  actorId: CollaborationActorId;
  accountId?: string;
  explicitReplacementFingerprint?: string;
  remapTargetAnchorId?: string;
}): ManualMergeResolution {
  if (!Number.isSafeInteger(input.expectedProjectVersion) || input.expectedProjectVersion < 0) {
    throw new TypeError("expectedProjectVersion must be a non-negative safe integer");
  }
  if (input.kind === "chooseExplicitReplacement" && !input.explicitReplacementFingerprint) {
    throw new TypeError("chooseExplicitReplacement requires explicitReplacementFingerprint");
  }
  if (input.kind === "remapAnchor" && !input.remapTargetAnchorId) {
    throw new TypeError("remapAnchor requires remapTargetAnchorId");
  }
  const base = manualMergeResolutionFingerprintInput(input);
  return deepFreezeCanonical({
    ...input,
    resolutionFingerprint: collaborationFingerprint(base, "colmr"),
  });
}

export function validateManualMergeResolution(resolution: ManualMergeResolution): void {
  if (!MANUAL_MERGE_RESOLUTION_KINDS.includes(resolution.kind)) {
    throw new TypeError("Unknown manual merge resolution kind");
  }
  if (!resolution.resolutionFingerprint) {
    throw new TypeError("Manual merge resolution requires resolutionFingerprint");
  }
  const expected = collaborationFingerprint(
    manualMergeResolutionFingerprintInput(resolution),
    "colmr"
  );
  if (expected !== resolution.resolutionFingerprint) {
    throw new TypeError("Manual merge resolution fingerprint mismatch");
  }
}

export function revalidateManualMergeResolutionBeforeApply(input: {
  resolution: ManualMergeResolution;
  projectVersion: number;
  headFingerprint: string;
  conflictId: string;
}): void {
  validateManualMergeResolution(input.resolution);
  if (input.resolution.expectedProjectVersion !== input.projectVersion) {
    throw new TypeError("Manual merge resolution project version mismatch");
  }
  if (input.resolution.expectedHeadFingerprint !== input.headFingerprint) {
    throw new TypeError("Manual merge resolution head fingerprint mismatch");
  }
  if (input.resolution.conflictId !== input.conflictId) {
    throw new TypeError("Manual merge resolution conflict id mismatch");
  }
}

function conflictIdForDescriptors(
  head: StructuralTopologyOperationDescriptor | null,
  incoming: StructuralTopologyOperationDescriptor
): string {
  return head
    ? `stconflict:${head.descriptorId}:${incoming.descriptorId}`
    : `stconflict:none:${incoming.descriptorId}`;
}

function updateStatus(
  current: StructuralTopologyThreeWayMergeStatus,
  evaluation: StructuralTopologyMergeEvaluation
): StructuralTopologyThreeWayMergeStatus {
  if (evaluation.rejects) return "reject";
  if (evaluation.requiresManual && current !== "reject") return "manual";
  if (
    evaluation.disposition === "noop" &&
    current === "auto" &&
    !evaluation.createsRevision
  ) {
    return "noop";
  }
  return current;
}

export function planStructuralTopologyThreeWayMerge(
  input: PlanStructuralTopologyThreeWayMergeInput
): StructuralTopologyThreeWayMergeResult {
  const incoming = cloneCanonicalJson(input.incoming);
  const headDescriptors = [...input.head.descriptors].sort((left, right) =>
    left.descriptorId.localeCompare(right.descriptorId)
  );
  const headDescriptor = headDescriptors[0] ?? null;

  const evaluation = evaluateStructuralTopologyMerge({
    head: headDescriptor ?? incoming,
    incoming,
    lineage: input.lineage,
    editedChildMeasureIds: input.editedChildMeasureIds,
    deletedAnchorIds: input.deletedAnchorIds,
    topologyDependencyNodeIds: input.topologyDependencyNodeIds,
    topologyDependencyEdges: input.topologyDependencyEdges,
  });

  const conflictId = conflictIdForDescriptors(headDescriptor, incoming);
  const nodes: SemanticMergeConflictNode[] = [
    {
      id: asSemanticMergeConflictId(conflictId),
      relation: evaluation.relation,
      disposition: evaluation.disposition,
      headOperationFingerprint: headDescriptor?.operationFingerprint ?? input.head.fingerprint,
      incomingOperationFingerprint: incoming.operationFingerprint,
      affectedEntityIds: uniqueSorted(
        headDescriptor
          ? [headDescriptor.stableEntityId, incoming.stableEntityId]
          : [incoming.stableEntityId]
      ),
      affectedMeasureIds: uniqueSorted(
        headDescriptor
          ? [...headDescriptor.measureIds, ...incoming.measureIds]
          : [...incoming.measureIds]
      ),
      scopeKinds: Object.freeze(
        (
          headDescriptor
            ? [
                headDescriptor.layer === "structural" ? "measure" : "topology",
                incoming.layer === "structural" ? "measure" : "topology",
              ]
            : [incoming.layer === "structural" ? "measure" : "topology"]
        )
          .slice()
          .sort() as CollaborationScopeKind[]
      ),
    },
  ];
  const resolutions: SemanticMergeResolution[] = [
    {
      id: asSemanticMergeResolutionId(`stresolution:${conflictId}`),
      conflictId: asSemanticMergeConflictId(conflictId),
      relation: evaluation.relation,
      disposition: evaluation.disposition,
    },
  ];
  const proofs: StructuralTopologyMergeProof[] = [
    Object.freeze({
      ruleId: evaluation.ruleId,
      relation: evaluation.relation,
      disposition: evaluation.disposition,
      summary: evaluation.summary,
      conflictId,
    }),
  ];
  const createsRevision = evaluation.createsRevision;
  const status = updateStatus("auto", evaluation);

  const conflictGraph: SemanticMergeConflictGraph = deepFreezeCanonical({
    nodes: Object.freeze(nodes),
    edges: Object.freeze([]),
  });

  const request = createSemanticMergeRequest({
    id: asSemanticMergeRequestId(input.requestId),
    baseRevision: input.base.revision,
    baseFingerprint: input.base.fingerprint,
    headRevision: input.head.revision,
    headFingerprint: input.head.fingerprint,
    incomingOperationId: asCollaborationOperationId(incoming.operationId),
    incomingOperationFingerprint: incoming.operationFingerprint,
    provenance: {
      operationId: asCollaborationOperationId(incoming.operationId),
      actorId: input.actorId,
      clientSequence: input.clientSequence ?? 0,
      lamport: input.lamport ?? 0,
      createdAtUnixMs: input.createdAtUnixMs ?? 0,
    },
    affectedEntityIds: uniqueSorted([incoming.stableEntityId]),
    affectedMeasureIds: uniqueSorted([...incoming.measureIds]),
    scopeKinds: Object.freeze([
      (incoming.layer === "structural" ? "measure" : "topology") as CollaborationScopeKind,
    ]),
    dependencyEdges: [],
    conflictGraph,
  });

  const plan = createSemanticMergePlan({
    id: asSemanticMergePlanId(input.planId),
    request,
    resolutions,
  });

  return deepFreezeCanonical({
    status: nodes.length === 0 ? "noop" : status,
    request,
    plan,
    proofs: Object.freeze(proofs),
    createsRevision,
  });
}

export function applyManualResolutionsToPlan(input: {
  plan: SemanticMergePlan;
  request: SemanticMergeRequest;
  resolutions: readonly ManualMergeResolution[];
  projectVersion: number;
  headFingerprint: string;
}): SemanticMergePlan {
  validateSemanticMergeRequest(input.request);
  validateSemanticMergePlan(input.plan);
  if (input.plan.requestId !== input.request.id) {
    throw new TypeError("Manual resolution plan request id mismatch");
  }

  const updatedResolutions: SemanticMergeResolution[] = [];
  for (const manualResolution of input.resolutions) {
    revalidateManualMergeResolutionBeforeApply({
      resolution: manualResolution,
      projectVersion: input.projectVersion,
      headFingerprint: input.headFingerprint,
      conflictId: manualResolution.conflictId,
    });
    const existing = input.plan.resolutions.find(
      (candidate) => String(candidate.conflictId) === manualResolution.conflictId
    );
    if (!existing) {
      throw new TypeError(`Unknown conflict id ${manualResolution.conflictId}`);
    }
    updatedResolutions.push(
      deepFreezeCanonical({
        id: existing.id,
        conflictId: existing.conflictId,
        relation: existing.relation,
        disposition: dispositionForKind(manualResolution.kind),
      })
    );
  }

  const mergedResolutions = Object.freeze(
    [...input.plan.resolutions]
      .map((resolution) => {
        const override = updatedResolutions.find(
          (candidate) => String(candidate.conflictId) === String(resolution.conflictId)
        );
        return override ?? resolution;
      })
      .sort((left, right) =>
        String(left.conflictId).localeCompare(String(right.conflictId))
      )
  );

  return createSemanticMergePlan({
    id: input.plan.id,
    request: input.request,
    resolutions: mergedResolutions,
  });
}

export function structuralTopologyDescriptorFromOperation(input: {
  layer: "structural" | "topology";
  scope: string;
  mutation: import("../types").CollaborationMutationClass;
  stableEntityId: string;
  anchorId: string;
  operationId: string;
  operationFingerprint: string;
  overrides?: Partial<
    Omit<
      Parameters<typeof createStructuralTopologyDescriptor>[0],
      "layer" | "scope" | "mutation" | "stableEntityId" | "anchorId" | "operationId" | "operationFingerprint"
    >
  >;
}): StructuralTopologyOperationDescriptor {
  return createStructuralTopologyDescriptor({
    layer: input.layer,
    scope: input.scope,
    mutation: input.mutation,
    stableEntityId: input.stableEntityId,
    anchorId: input.anchorId,
    operationId: input.operationId,
    operationFingerprint: input.operationFingerprint,
    ...input.overrides,
  });
}

export function structuralTopologyMergeResultIsImmutable(
  result: StructuralTopologyThreeWayMergeResult
): boolean {
  return (
    Object.isFrozen(result) &&
    Object.isFrozen(result.request) &&
    Object.isFrozen(result.plan) &&
    Object.isFrozen(result.proofs)
  );
}

export function validateStructuralTopologyThreeWayMergeResult(
  result: StructuralTopologyThreeWayMergeResult
): void {
  validateSemanticMergeRequest(result.request);
  validateSemanticMergePlan(result.plan);
  if (result.plan.requestId !== result.request.id) {
    throw new TypeError("Structural topology merge plan request id mismatch");
  }
  if (result.proofs.length !== result.plan.resolutions.length) {
    throw new TypeError("Structural topology proofs must align with resolutions");
  }
}
