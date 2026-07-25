/**
 * Phase 12.2 — Semantic operation footprints for three-way merge planning.
 */

import { cloneCanonicalJson, collaborationFingerprint, deepFreezeCanonical } from "../canonicalJson";
import type {
  CollaborationMutationClass,
  CollaborationOperation,
  CollaborationScopeKind,
} from "../types";
import type { SemanticMergeRelationKind } from "./types";

export type SemanticEditDomain =
  | "note"
  | "repitch"
  | "rhythm"
  | "articulation"
  | "dynamic"
  | "relation"
  | "expression"
  | "performance"
  | "comment"
  | "scoreMetadata"
  | "layoutMetadata";

export type SemanticFootprintRational = Readonly<{
  numerator: number;
  denominator: number;
}>;

export type SemanticMergeOperationPayload = Readonly<{
  domain: SemanticEditDomain;
  mutation: CollaborationMutationClass;
  entityId: string;
  measureId?: string;
  fieldKey?: string;
  fieldKeys?: readonly string[];
  valueFingerprint?: string;
  stableIdentity?: string;
  layoutProfileId?: string;
  relationEndpointId?: string;
  orderingKey?: string;
  duration?: SemanticFootprintRational;
  pitchTransform?: string;
}>;

export type SemanticOperationFootprint = Readonly<{
  footprintId: string;
  domain: SemanticEditDomain;
  mutation: CollaborationMutationClass;
  entityId: string;
  measureId: string;
  fieldKeys: readonly string[];
  valueFingerprint: string;
  stableIdentity?: string;
  layoutProfileId?: string;
  relationEndpointId?: string;
  orderingKey?: string;
  duration?: SemanticFootprintRational;
  pitchTransform?: string;
  scopeKind: CollaborationScopeKind;
  operationId: string;
  operationFingerprint: string;
}>;

export type SemanticMergeBranchSnapshot = Readonly<{
  revision: number;
  fingerprint: string;
  footprints: readonly SemanticOperationFootprint[];
}>;

function uniqueSorted(values: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(values.filter((value) => value.length > 0))].sort()
  );
}

function normalizeRational(
  value: SemanticFootprintRational
): SemanticFootprintRational {
  if (
    !Number.isSafeInteger(value.numerator) ||
    !Number.isSafeInteger(value.denominator) ||
    value.denominator <= 0
  ) {
    throw new TypeError("Rational duration must use safe positive integer terms");
  }
  return Object.freeze({
    numerator: value.numerator,
    denominator: value.denominator,
  });
}

export function rationalsEqual(
  left: SemanticFootprintRational,
  right: SemanticFootprintRational
): boolean {
  return (
    left.numerator * right.denominator ===
    right.numerator * left.denominator
  );
}

function readSemanticPayload(
  operation: CollaborationOperation
): SemanticMergeOperationPayload {
  const payload = operation.payload?.semantic;
  if (!payload || typeof payload !== "object") {
    throw new TypeError("Semantic merge operations require payload.semantic");
  }
  const semantic = payload as SemanticMergeOperationPayload;
  if (!semantic.domain || !semantic.mutation || !semantic.entityId) {
    throw new TypeError("Semantic payload requires domain, mutation, and entityId");
  }
  return semantic;
}

export function semanticOperationFootprintId(
  input: Omit<
    SemanticOperationFootprint,
    "footprintId" | "operationId" | "operationFingerprint" | "scopeKind"
  >
): string {
  return collaborationFingerprint(
    {
      domain: input.domain,
      mutation: input.mutation,
      entityId: input.entityId,
      measureId: input.measureId,
      fieldKeys: input.fieldKeys,
      valueFingerprint: input.valueFingerprint,
      stableIdentity: input.stableIdentity,
      layoutProfileId: input.layoutProfileId,
      relationEndpointId: input.relationEndpointId,
      orderingKey: input.orderingKey,
      duration: input.duration,
      pitchTransform: input.pitchTransform,
    },
    "colmf"
  );
}

export function createSemanticOperationFootprint(input: {
  semantic: SemanticMergeOperationPayload;
  operation: CollaborationOperation;
}): SemanticOperationFootprint {
  const semantic = cloneCanonicalJson(input.semantic);
  const fieldKeys = uniqueSorted(
    semantic.fieldKeys ??
      (semantic.fieldKey !== undefined ? [semantic.fieldKey] : [])
  );
  const footprintBase = {
    domain: semantic.domain,
    mutation: semantic.mutation,
    entityId: semantic.entityId,
    measureId: semantic.measureId ?? input.operation.scope.measureIds[0] ?? "",
    fieldKeys,
    valueFingerprint: semantic.valueFingerprint ?? "value:none",
    ...(semantic.stableIdentity !== undefined
      ? { stableIdentity: semantic.stableIdentity }
      : {}),
    ...(semantic.layoutProfileId !== undefined
      ? { layoutProfileId: semantic.layoutProfileId }
      : {}),
    ...(semantic.relationEndpointId !== undefined
      ? { relationEndpointId: semantic.relationEndpointId }
      : {}),
    ...(semantic.orderingKey !== undefined
      ? { orderingKey: semantic.orderingKey }
      : {}),
    ...(semantic.duration !== undefined
      ? { duration: normalizeRational(semantic.duration) }
      : {}),
    ...(semantic.pitchTransform !== undefined
      ? { pitchTransform: semantic.pitchTransform }
      : {}),
  };
  const footprintId = semanticOperationFootprintId(footprintBase);
  return deepFreezeCanonical({
    ...footprintBase,
    footprintId,
    scopeKind: input.operation.scope.kind,
    operationId: String(input.operation.id),
    operationFingerprint: input.operation.contentFingerprint,
  });
}

export function extractSemanticOperationFootprints(
  operation: CollaborationOperation
): readonly SemanticOperationFootprint[] {
  const semantic = readSemanticPayload(operation);
  return Object.freeze([createSemanticOperationFootprint({ semantic, operation })]);
}

export function normalizeSemanticMergeBranchSnapshot(
  snapshot: SemanticMergeBranchSnapshot
): SemanticMergeBranchSnapshot {
  const footprints = Object.freeze(
    [...snapshot.footprints]
      .map((footprint) => deepFreezeCanonical(cloneCanonicalJson(footprint)))
      .sort((left, right) => left.footprintId.localeCompare(right.footprintId))
  );
  return deepFreezeCanonical({
    revision: snapshot.revision,
    fingerprint: snapshot.fingerprint,
    footprints,
  });
}

export function semanticFootprintsOverlap(
  left: SemanticOperationFootprint,
  right: SemanticOperationFootprint
): boolean {
  if (left.entityId !== right.entityId) return false;
  if (left.domain === "layoutMetadata" && right.domain === "layoutMetadata") {
    return (
      left.layoutProfileId === right.layoutProfileId &&
      left.fieldKeys.some((field) => right.fieldKeys.includes(field))
    );
  }
  if (left.domain === "scoreMetadata" && right.domain === "scoreMetadata") {
    return left.fieldKeys.some((field) => right.fieldKeys.includes(field));
  }
  if (left.domain === "comment" && right.domain === "comment") {
    return left.stableIdentity === right.stableIdentity;
  }
  if (left.orderingKey && right.orderingKey) {
    return left.orderingKey === right.orderingKey;
  }
  if (left.fieldKeys.length > 0 && right.fieldKeys.length > 0) {
    return left.fieldKeys.some((field) => right.fieldKeys.includes(field));
  }
  return true;
}

export function semanticFootprintsDisjointEntities(
  left: SemanticOperationFootprint,
  right: SemanticOperationFootprint
): boolean {
  return left.entityId !== right.entityId;
}

export function semanticFootprintsDisjointMeasures(
  left: SemanticOperationFootprint,
  right: SemanticOperationFootprint
): boolean {
  return (
    left.entityId === right.entityId &&
    left.measureId !== right.measureId &&
    left.measureId.length > 0 &&
    right.measureId.length > 0
  );
}

export type SemanticRuleEvaluation = Readonly<{
  ruleId: string;
  relation: SemanticMergeRelationKind;
  disposition: import("./types").SemanticMergeDisposition;
  summary: string;
  requiresManual: boolean;
  rejects: boolean;
  createsRevision: boolean;
}>;
