/**
 * Phase 12.2 — Deterministic semantic merge engine gate.
 *
 * Run: npx vitest run src/lib/collaboration/__tests__/phase122SemanticMergeEngine.test.ts
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  SEMANTIC_MERGE_RULE_IDS,
  cloneCanonicalJson,
  createCollaborationOperation,
  createSemanticOperationFootprint,
  extractSemanticOperationFootprints,
  planSemanticThreeWayMerge,
  planSemanticThreeWayMergePermutationInvariant,
  rationalsEqual,
  semanticMergeEngineResultIsImmutable,
  validateSemanticThreeWayMergeResult,
  type SemanticEditDomain,
  type SemanticMergeBranchSnapshot,
  type SemanticMergeOperationPayload,
  type SemanticOperationFootprint,
} from "@/lib/collaboration";
import type { CollaborationMutationClass, CollaborationScope } from "@/lib/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  PROJECT_ID,
  SESSION_A,
  operation,
} from "./phase8CollaborationHarness";

const BASE_FP = "cols_base000000000001";
const HEAD_FP = "cols_head000000000001";

function scopeForDomain(
  domain: SemanticEditDomain,
  entityId: string,
  measureId: string,
  mutation: CollaborationMutationClass
): CollaborationScope {
  const kind =
    domain === "relation"
      ? "relation"
      : domain === "comment"
        ? "comment"
        : domain === "layoutMetadata"
          ? "layout"
          : domain === "scoreMetadata"
            ? "project"
            : domain === "expression" || domain === "performance"
              ? "scoreEvent"
              : "note";
  return {
    kind,
    entityIds: [entityId],
    measureIds: [measureId],
    mutation,
  };
}

function semanticCollaborationOperation(input: {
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
  duration?: { numerator: number; denominator: number };
  pitchTransform?: string;
  sequence?: number;
  actorId?: typeof ACTOR_A | typeof ACTOR_B;
  scopeKind?: CollaborationScope["kind"];
}) {
  const sequence = input.sequence ?? 1;
  const semantic: SemanticMergeOperationPayload = {
    domain: input.domain,
    mutation: input.mutation,
    entityId: input.entityId,
    measureId: input.measureId ?? "measure-1",
    ...(input.fieldKey !== undefined ? { fieldKey: input.fieldKey } : {}),
    ...(input.fieldKeys !== undefined ? { fieldKeys: input.fieldKeys } : {}),
    ...(input.valueFingerprint !== undefined
      ? { valueFingerprint: input.valueFingerprint }
      : {}),
    ...(input.stableIdentity !== undefined
      ? { stableIdentity: input.stableIdentity }
      : {}),
    ...(input.layoutProfileId !== undefined
      ? { layoutProfileId: input.layoutProfileId }
      : {}),
    ...(input.relationEndpointId !== undefined
      ? { relationEndpointId: input.relationEndpointId }
      : {}),
    ...(input.orderingKey !== undefined ? { orderingKey: input.orderingKey } : {}),
    ...(input.duration !== undefined ? { duration: input.duration } : {}),
    ...(input.pitchTransform !== undefined
      ? { pitchTransform: input.pitchTransform }
      : {}),
  };
  return createCollaborationOperation({
    projectId: PROJECT_ID,
    sessionId: SESSION_A,
    actorId: input.actorId ?? ACTOR_A,
    clientSequence: sequence,
    baseRevision: 4,
    lamport: sequence,
    vectorClock: { [String(input.actorId ?? ACTOR_A)]: sequence },
    kind: "edit",
    scope: input.scopeKind
      ? {
          kind: input.scopeKind,
          entityIds: [input.entityId],
          measureIds: [input.measureId ?? "measure-1"],
          mutation: input.mutation,
        }
      : scopeForDomain(
          input.domain,
          input.entityId,
          input.measureId ?? "measure-1",
          input.mutation
        ),
    payload: { semantic },
    createdAtUnixMs: 1_860_000_000_000 + sequence,
  });
}

function footprintFromSemantic(
  input: Parameters<typeof semanticCollaborationOperation>[0]
): SemanticOperationFootprint {
  const collaborationOperation = semanticCollaborationOperation(input);
  return createSemanticOperationFootprint({
    semantic: collaborationOperation.payload!.semantic as SemanticMergeOperationPayload,
    operation: collaborationOperation,
  });
}

function branch(
  revision: number,
  fingerprint: string,
  footprints: readonly SemanticOperationFootprint[]
): SemanticMergeBranchSnapshot {
  return {
    revision,
    fingerprint,
    footprints,
  };
}

function mergePlan(input: {
  headFootprints?: readonly SemanticOperationFootprint[];
  incoming: ReturnType<typeof semanticCollaborationOperation>;
  requestId?: string;
  planId?: string;
}) {
  return planSemanticThreeWayMerge({
    requestId: input.requestId ?? "merge-request-engine-1",
    planId: input.planId ?? "merge-plan-engine-1",
    base: branch(4, BASE_FP, []),
    head: branch(7, HEAD_FP, input.headFootprints ?? []),
    incomingOperation: input.incoming,
  });
}

describe("Phase 12.2 — deterministic semantic merge engine", () => {
  it("1. Extracts semantic operation footprints from collaboration payload", () => {
    const incoming = semanticCollaborationOperation({
      domain: "note",
      mutation: "insert",
      entityId: "note-a",
      valueFingerprint: "pitch:c4",
      stableIdentity: "note-a",
    });
    const footprints = extractSemanticOperationFootprints(incoming);
    expect(footprints).toHaveLength(1);
    expect(footprints[0]?.domain).toBe("note");
    expect(footprints[0]?.footprintId).toMatch(/^colmf_[0-9a-f]{16}$/);
  });

  it("2. Disjoint entity edits commute and apply incoming", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "note",
          mutation: "update",
          entityId: "note-head",
          valueFingerprint: "pitch:d4",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "update",
        entityId: "note-incoming",
        valueFingerprint: "pitch:e4",
      }),
    });
    expect(result.status).toBe("auto");
    expect(result.createsRevision).toBe(true);
    expect(result.proofs.some(
      (proof) => proof.ruleId === SEMANTIC_MERGE_RULE_IDS.INDEPENDENT_NO_OVERLAP
    )).toBe(true);
  });

  it("3. Disjoint measure edits on the same entity commute", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "note",
          mutation: "update",
          entityId: "note-a",
          measureId: "measure-1",
          valueFingerprint: "pitch:d4",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "update",
        entityId: "note-a",
        measureId: "measure-2",
        valueFingerprint: "pitch:e4",
      }),
    });
    expect(result.status).toBe("auto");
    expect(result.createsRevision).toBe(true);
  });

  it("4. Identical value updates coalesce without creating a revision", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "note",
          mutation: "update",
          entityId: "note-a",
          valueFingerprint: "pitch:same",
          sequence: 2,
          actorId: ACTOR_B,
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "update",
        entityId: "note-a",
        valueFingerprint: "pitch:same",
        sequence: 3,
      }),
    });
    expect(
      [SEMANTIC_MERGE_RULE_IDS.IDENTICAL_VALUE_COALESCE, SEMANTIC_MERGE_RULE_IDS.SAME_FINGERPRINT_NOOP]
    ).toContain(result.proofs[0]?.ruleId);
    expect(result.createsRevision).toBe(false);
    expect(["coalesce", "noop"]).toContain(result.plan.resolutions[0]?.disposition);
  });

  it("5. Delete/delete on the same target coalesces to noop", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "note",
          mutation: "delete",
          entityId: "note-a",
          sequence: 2,
          actorId: ACTOR_B,
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "delete",
        entityId: "note-a",
        sequence: 3,
      }),
    });
    expect(
      [SEMANTIC_MERGE_RULE_IDS.DELETE_DELETE_NOOP, SEMANTIC_MERGE_RULE_IDS.SAME_FINGERPRINT_NOOP]
    ).toContain(result.proofs[0]?.ruleId);
    expect(result.plan.resolutions[0]?.disposition).toBe("noop");
    expect(result.createsRevision).toBe(false);
  });

  it("6. Note insert conflicts on stable identity with different content require manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "note",
          mutation: "insert",
          entityId: "note-a",
          stableIdentity: "note-a",
          valueFingerprint: "pitch:c4",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "insert",
        entityId: "note-a",
        stableIdentity: "note-a",
        valueFingerprint: "pitch:d4",
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.INSERT_IDENTITY_COLLISION_MANUAL
    );
  });

  it("7. Note update against a deleted note requires manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "note",
          mutation: "delete",
          entityId: "note-a",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "update",
        entityId: "note-a",
        valueFingerprint: "pitch:e4",
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(SEMANTIC_MERGE_RULE_IDS.DELETE_UPDATE_MANUAL);
  });

  it("8. Repitch conflicts with incompatible transforms are rejected", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "repitch",
          mutation: "update",
          entityId: "note-a",
          pitchTransform: "transpose:+2",
          valueFingerprint: "pitch:d4",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "repitch",
        mutation: "update",
        entityId: "note-a",
        pitchTransform: "transpose:+5",
        valueFingerprint: "pitch:f4",
      }),
    });
    expect(result.status).toBe("reject");
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.INCOMPATIBLE_PITCH_MANUAL
    );
  });

  it("9. Rhythm conflicts compare rational durations exactly without rounding", () => {
    expect(rationalsEqual({ numerator: 1, denominator: 2 }, { numerator: 2, denominator: 4 })).toBe(
      true
    );
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "rhythm",
          mutation: "update",
          entityId: "note-a",
          duration: { numerator: 1, denominator: 3 },
          valueFingerprint: "dur:1/3",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "rhythm",
        mutation: "update",
        entityId: "note-a",
        duration: { numerator: 1, denominator: 2 },
        valueFingerprint: "dur:1/2",
      }),
    });
    expect(result.status).toBe("reject");
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.INCOMPATIBLE_DURATION_MANUAL
    );
  });

  it("10. Articulation edits on the same field with different values require manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "articulation",
          mutation: "update",
          entityId: "note-a",
          fieldKey: "accent",
          valueFingerprint: "art:accent",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "articulation",
        mutation: "update",
        entityId: "note-a",
        fieldKey: "accent",
        valueFingerprint: "art:staccato",
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.SAME_FIELD_DIFF_VALUE_MANUAL
    );
  });

  it("11. Dynamic edits on the same field with different values require manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "dynamic",
          mutation: "update",
          entityId: "note-a",
          fieldKey: "dynamic",
          valueFingerprint: "dyn:mf",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "dynamic",
        mutation: "update",
        entityId: "note-a",
        fieldKey: "dynamic",
        valueFingerprint: "dyn:ff",
      }),
    });
    expect(result.status).toBe("manual");
  });

  it("12. Relation edits against a deleted endpoint require manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "note",
          mutation: "delete",
          entityId: "note-target",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "relation",
        mutation: "insert",
        entityId: "relation-a",
        relationEndpointId: "note-target",
        valueFingerprint: "rel:slur",
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.RELATION_ENDPOINT_DELETED_MANUAL
    );
  });

  it("13. Expression mark edits with different values require manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "expression",
          mutation: "update",
          entityId: "expr-a",
          fieldKey: "text",
          valueFingerprint: "expr:legato",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "expression",
        mutation: "update",
        entityId: "expr-a",
        fieldKey: "text",
        valueFingerprint: "expr:tenuto",
      }),
    });
    expect(result.status).toBe("manual");
  });

  it("14. Performance mark order-sensitive conflicts require manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "performance",
          mutation: "update",
          entityId: "perf-a",
          orderingKey: "order:1",
          valueFingerprint: "perf:a",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "performance",
        mutation: "update",
        entityId: "perf-a",
        orderingKey: "order:1",
        valueFingerprint: "perf:b",
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.ORDER_SENSITIVE_MANUAL
    );
  });

  it("15. Comment operations on different anchors commute", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "comment",
          mutation: "insert",
          entityId: "comment-a",
          stableIdentity: "anchor-a",
          valueFingerprint: "comment:1",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "comment",
        mutation: "insert",
        entityId: "comment-b",
        stableIdentity: "anchor-b",
        valueFingerprint: "comment:2",
      }),
    });
    expect(result.status).toBe("auto");
    expect(result.createsRevision).toBe(true);
  });

  it("16. Score metadata updates on different fields commute", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "scoreMetadata",
          mutation: "metadata",
          entityId: "project-meta",
          fieldKey: "title",
          valueFingerprint: "meta:title",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "scoreMetadata",
        mutation: "metadata",
        entityId: "project-meta",
        fieldKey: "composer",
        valueFingerprint: "meta:composer",
      }),
    });
    expect(result.status).toBe("auto");
    expect(result.createsRevision).toBe(true);
  });

  it("17. Layout metadata updates on different profiles commute", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "layoutMetadata",
          mutation: "metadata",
          entityId: "layout-a",
          layoutProfileId: "profile-a",
          fieldKey: "marginTop",
          valueFingerprint: "layout:top",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "layoutMetadata",
        mutation: "metadata",
        entityId: "layout-a",
        layoutProfileId: "profile-b",
        fieldKey: "marginTop",
        valueFingerprint: "layout:top-b",
      }),
    });
    expect(result.status).toBe("auto");
    expect(result.createsRevision).toBe(true);
  });

  it("18. Same operation retry is idempotent", () => {
    const incoming = semanticCollaborationOperation({
      domain: "note",
      mutation: "update",
      entityId: "note-a",
      valueFingerprint: "pitch:same",
      sequence: 9,
    });
    const headFootprint = createSemanticOperationFootprint({
      semantic: incoming.payload!.semantic as SemanticMergeOperationPayload,
      operation: incoming,
    });
    const result = mergePlan({
      headFootprints: [headFootprint],
      incoming,
    });
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.OPERATION_RETRY_IDEMPOTENT
    );
    expect(result.plan.resolutions[0]?.disposition).toBe("noop");
    expect(result.createsRevision).toBe(false);
  });

  it("19. Same semantic fingerprint does not create an extra revision", () => {
    const incoming = semanticCollaborationOperation({
      domain: "note",
      mutation: "update",
      entityId: "note-a",
      valueFingerprint: "pitch:shared",
      sequence: 10,
    });
    const headFootprint = footprintFromSemantic({
      domain: "note",
      mutation: "update",
      entityId: "note-a",
      valueFingerprint: "pitch:shared",
      sequence: 11,
      actorId: ACTOR_B,
    });
    const result = mergePlan({ headFootprints: [headFootprint], incoming });
    expect(result.proofs[0]?.ruleId).toBe(SEMANTIC_MERGE_RULE_IDS.SAME_FINGERPRINT_NOOP);
    expect(result.createsRevision).toBe(false);
  });

  it("20. Divergent reuse of the same operation id with different fingerprint forks to manual review", () => {
    const baseOperation = semanticCollaborationOperation({
      domain: "note",
      mutation: "update",
      entityId: "note-a",
      valueFingerprint: "pitch:a",
      sequence: 12,
    });
    const forked = createCollaborationOperation({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      actorId: ACTOR_A,
      clientSequence: 12,
      baseRevision: 4,
      lamport: 12,
      vectorClock: { [String(ACTOR_A)]: 12 },
      kind: "edit",
      scope: scopeForDomain("note", "note-a", "measure-1", "update"),
      payload: {
        semantic: {
          domain: "note",
          mutation: "update",
          entityId: "note-a",
          measureId: "measure-1",
          valueFingerprint: "pitch:b",
        },
      },
      createdAtUnixMs: 1_860_000_000_012,
    });
    const headFootprint = createSemanticOperationFootprint({
      semantic: baseOperation.payload!.semantic as SemanticMergeOperationPayload,
      operation: baseOperation,
    });
    const result = mergePlan({
      headFootprints: [headFootprint],
      incoming: forked,
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.SAME_FIELD_DIFF_VALUE_MANUAL
    );
  });

  it("21. Structural operations defer to manual review for Phase 12.3", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "note",
          mutation: "structural",
          entityId: "measure-block",
          valueFingerprint: "struct:split",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "update",
        entityId: "measure-block",
        valueFingerprint: "struct:other",
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(SEMANTIC_MERGE_RULE_IDS.STRUCTURAL_DEFERRED);
  });

  it("22. Topology operations defer to manual review for Phase 12.3", () => {
    const result = mergePlan({
      headFootprints: [],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "insert",
        entityId: "instrument-a",
        valueFingerprint: "topo:add",
        scopeKind: "topology",
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(SEMANTIC_MERGE_RULE_IDS.TOPOLOGY_DEFERRED);
  });

  it("23. Merge result includes diagnostics with rule identifiers", () => {
    const result = mergePlan({
      headFootprints: [],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "insert",
        entityId: "note-new",
        valueFingerprint: "pitch:g4",
        stableIdentity: "note-new",
      }),
    });
    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.diagnostics[0]?.ruleId).toBeTruthy();
    expect(result.proofs[0]?.ruleId).toBeTruthy();
  });

  it("24. Merge plan and request are revalidatable", () => {
    const result = mergePlan({
      headFootprints: [],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "insert",
        entityId: "note-new",
        valueFingerprint: "pitch:a4",
        stableIdentity: "note-new",
      }),
    });
    expect(() => validateSemanticThreeWayMergeResult(result)).not.toThrow();
  });

  it("25. Merge engine result is deep-frozen and immutable", () => {
    const result = mergePlan({
      headFootprints: [],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "insert",
        entityId: "note-new",
        valueFingerprint: "pitch:b4",
        stableIdentity: "note-new",
      }),
    });
    expect(semanticMergeEngineResultIsImmutable(result)).toBe(true);
    expect(() => {
      (result as { status: string }).status = "reject";
    }).toThrow();
  });

  it("26. Merge engine does not mutate base, head, or incoming operation inputs", () => {
    const base = branch(4, BASE_FP, []);
    const headFootprint = footprintFromSemantic({
      domain: "note",
      mutation: "update",
      entityId: "note-a",
      valueFingerprint: "pitch:c4",
    });
    const head = branch(7, HEAD_FP, [headFootprint]);
    const incoming = semanticCollaborationOperation({
      domain: "note",
      mutation: "update",
      entityId: "note-b",
      valueFingerprint: "pitch:d4",
    });
    const baseClone = cloneCanonicalJson(base);
    const headClone = cloneCanonicalJson(head);
    const incomingClone = cloneCanonicalJson(incoming);
    planSemanticThreeWayMerge({
      requestId: "merge-request-immutable",
      planId: "merge-plan-immutable",
      base,
      head,
      incomingOperation: incoming,
    });
    expect(base).toEqual(baseClone);
    expect(head).toEqual(headClone);
    expect(incoming).toEqual(incomingClone);
  });

  it("27. Merge planning is invariant under head footprint permutation", () => {
    const headA = footprintFromSemantic({
      domain: "note",
      mutation: "update",
      entityId: "note-a",
      measureId: "measure-1",
      valueFingerprint: "pitch:a",
    });
    const headB = footprintFromSemantic({
      domain: "note",
      mutation: "update",
      entityId: "note-b",
      measureId: "measure-2",
      valueFingerprint: "pitch:b",
    });
    const incoming = semanticCollaborationOperation({
      domain: "note",
      mutation: "update",
      entityId: "note-c",
      valueFingerprint: "pitch:c",
    });
    const input = {
      requestId: "merge-request-permute",
      planId: "merge-plan-permute",
      base: branch(4, BASE_FP, []),
      head: branch(7, HEAD_FP, [headA, headB]),
      incomingOperation: incoming,
    };
    const forward = planSemanticThreeWayMerge(input);
    const reversed = planSemanticThreeWayMergePermutationInvariant(
      input,
      (footprints) => [...footprints].reverse()
    );
    expect(forward.plan.planFingerprint).toBe(reversed.plan.planFingerprint);
    expect(forward.request.requestFingerprint).toBe(
      reversed.request.requestFingerprint
    );
  });

  it("28. Merge planning is invariant under incoming evaluation order", () => {
    const incomingA = semanticCollaborationOperation({
      domain: "note",
      mutation: "update",
      entityId: "note-z",
      valueFingerprint: "pitch:z",
      sequence: 20,
    });
    const incomingB = semanticCollaborationOperation({
      domain: "note",
      mutation: "update",
      entityId: "note-a",
      valueFingerprint: "pitch:a",
      sequence: 21,
    });
    const first = planSemanticThreeWayMerge({
      requestId: "merge-request-order-a",
      planId: "merge-plan-order-a",
      base: branch(4, BASE_FP, []),
      head: branch(7, HEAD_FP, []),
      incomingOperation: incomingA,
    });
    const second = planSemanticThreeWayMerge({
      requestId: "merge-request-order-b",
      planId: "merge-plan-order-b",
      base: branch(4, BASE_FP, []),
      head: branch(7, HEAD_FP, []),
      incomingOperation: incomingB,
    });
    expect(first.plan.planFingerprint).not.toBe(second.plan.planFingerprint);
    expect(first.request.incomingOperationFingerprint).not.toBe(
      second.request.incomingOperationFingerprint
    );
  });

  it("29. Note insert on an empty head applies automatically", () => {
    const result = mergePlan({
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "insert",
        entityId: "note-new",
        stableIdentity: "note-new",
        valueFingerprint: "pitch:f4",
      }),
    });
    expect(result.status).toBe("auto");
    expect(result.createsRevision).toBe(true);
    expect(result.plan.resolutions[0]?.disposition).toBe("applyIncoming");
  });

  it("30. Same field with different values requires manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "note",
          mutation: "update",
          entityId: "note-a",
          fieldKey: "pitch",
          valueFingerprint: "pitch:c4",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "update",
        entityId: "note-a",
        fieldKey: "pitch",
        valueFingerprint: "pitch:d4",
      }),
    });
    expect(result.status).toBe("manual");
    expect(result.proofs[0]?.ruleId).toBe(
      SEMANTIC_MERGE_RULE_IDS.SAME_FIELD_DIFF_VALUE_MANUAL
    );
  });

  it("31. Engine sources avoid command bus apply imports", () => {
    const files = [
      "operationFootprint.ts",
      "semanticRules.ts",
      "threeWayMerge.ts",
      "mergeValidation.ts",
    ];
    const forbidden =
      /applyCollaborationEditOperation|executeEditTransactionWithHistory|dispatchEditTransaction/;
    for (const file of files) {
      const source = readFileSync(
        path.join(process.cwd(), "src/lib/collaboration/semanticMerge", file),
        "utf8"
      );
      expect(source).not.toMatch(forbidden);
    }
  });

  it("32. Engine sources avoid playback and credential imports", () => {
    const files = [
      "operationFootprint.ts",
      "semanticRules.ts",
      "threeWayMerge.ts",
      "mergeValidation.ts",
    ];
    const forbidden =
      /from ["']@\/lib\/playback|from ["']@\/server\/collaboration|WebSocket|credential|jwt|cookie/i;
    for (const file of files) {
      const source = readFileSync(
        path.join(process.cwd(), "src/lib/collaboration/semanticMerge", file),
        "utf8"
      );
      expect(source).not.toMatch(forbidden);
    }
  });

  it("33. Comment operations on the same anchor with different values require manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "comment",
          mutation: "update",
          entityId: "comment-a",
          stableIdentity: "anchor-a",
          valueFingerprint: "comment:one",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "comment",
        mutation: "update",
        entityId: "comment-a",
        stableIdentity: "anchor-a",
        valueFingerprint: "comment:two",
      }),
    });
    expect(result.status).toBe("manual");
  });

  it("34. Layout metadata on the same profile and field requires manual review when values differ", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "layoutMetadata",
          mutation: "metadata",
          entityId: "layout-a",
          layoutProfileId: "profile-a",
          fieldKey: "marginLeft",
          valueFingerprint: "layout:left-a",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "layoutMetadata",
        mutation: "metadata",
        entityId: "layout-a",
        layoutProfileId: "profile-a",
        fieldKey: "marginLeft",
        valueFingerprint: "layout:left-b",
      }),
    });
    expect(result.status).toBe("manual");
  });

  it("35. Score metadata on the same field with different values requires manual review", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "scoreMetadata",
          mutation: "metadata",
          entityId: "project-meta",
          fieldKey: "subtitle",
          valueFingerprint: "meta:sub-a",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "scoreMetadata",
        mutation: "metadata",
        entityId: "project-meta",
        fieldKey: "subtitle",
        valueFingerprint: "meta:sub-b",
      }),
    });
    expect(result.status).toBe("manual");
  });

  it("36. Relation edits on disjoint endpoints commute when head has no delete conflict", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "relation",
          mutation: "insert",
          entityId: "relation-a",
          relationEndpointId: "note-a",
          valueFingerprint: "rel:a",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "relation",
        mutation: "insert",
        entityId: "relation-b",
        relationEndpointId: "note-b",
        valueFingerprint: "rel:b",
      }),
    });
    expect(result.status).toBe("auto");
    expect(result.createsRevision).toBe(true);
  });

  it("37. Incoming operation without semantic payload is rejected at extraction", () => {
  const bare = operation();
    expect(() => extractSemanticOperationFootprints(bare)).toThrow(/payload\.semantic/);
  });

  it("38. Proofs align one-to-one with plan resolutions", () => {
    const result = mergePlan({
      headFootprints: [
        footprintFromSemantic({
          domain: "dynamic",
          mutation: "update",
          entityId: "note-a",
          fieldKey: "dynamic",
          valueFingerprint: "dyn:p",
        }),
      ],
      incoming: semanticCollaborationOperation({
        domain: "dynamic",
        mutation: "update",
        entityId: "note-a",
        fieldKey: "dynamic",
        valueFingerprint: "dyn:ff",
      }),
    });
    expect(result.proofs).toHaveLength(result.plan.resolutions.length);
    for (const proof of result.proofs) {
      expect(
        result.plan.resolutions.some(
          (resolution) => String(resolution.conflictId) === proof.conflictId
        )
      ).toBe(true);
    }
  });

  it("39. Head and incoming branch revisions are preserved on the merge plan", () => {
    const result = mergePlan({
      headFootprints: [],
      incoming: semanticCollaborationOperation({
        domain: "note",
        mutation: "insert",
        entityId: "note-x",
        stableIdentity: "note-x",
        valueFingerprint: "pitch:x",
      }),
    });
    expect(result.plan.baseRevision).toBe(4);
    expect(result.plan.headRevision).toBe(7);
    expect(result.request.baseRevision).toBe(4);
    expect(result.request.headRevision).toBe(7);
  });

  it("40. Permutation invariance holds for commutative multi-head conflicts", () => {
    const headFootprints = [
      footprintFromSemantic({
        domain: "note",
        mutation: "update",
        entityId: "note-1",
        valueFingerprint: "v:1",
      }),
      footprintFromSemantic({
        domain: "note",
        mutation: "update",
        entityId: "note-2",
        valueFingerprint: "v:2",
      }),
      footprintFromSemantic({
        domain: "note",
        mutation: "update",
        entityId: "note-3",
        valueFingerprint: "v:3",
      }),
    ];
    const incoming = semanticCollaborationOperation({
      domain: "note",
      mutation: "update",
      entityId: "note-9",
      valueFingerprint: "v:9",
    });
    const input = {
      requestId: "merge-request-commute",
      planId: "merge-plan-commute",
      base: branch(4, BASE_FP, []),
      head: branch(7, HEAD_FP, headFootprints),
      incomingOperation: incoming,
    };
    const ordered = planSemanticThreeWayMerge(input);
    const shuffled = planSemanticThreeWayMergePermutationInvariant(
      input,
      (footprints) => [footprints[2]!, footprints[0]!, footprints[1]!]
    );
    expect(ordered.plan.planFingerprint).toBe(shuffled.plan.planFingerprint);
    expect(ordered.status).toBe("auto");
    expect(ordered.createsRevision).toBe(true);
  });
});
