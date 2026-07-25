/**
 * Phase 12.1 — Canonical semantic merge model gate.
 *
 * Run: npx vitest run src/lib/collaboration/__tests__/phase121SemanticMergeModel.test.ts
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  SEMANTIC_MERGE_DISPOSITIONS,
  SEMANTIC_MERGE_RELATION_KINDS,
  asSemanticMergeConflictId,
  asSemanticMergePlanId,
  asSemanticMergeRequestId,
  asSemanticMergeResolutionId,
  collaborationFingerprint,
  createSemanticMergePlan,
  createSemanticMergeRequest,
  detectSemanticMergeGraphCycle,
  normalizeSemanticMergeRequest,
  semanticMergePlanFingerprint,
  semanticMergeRequestFingerprint,
  validateSemanticMergePlan,
  validateSemanticMergeRequest,
  type SemanticMergeConflictGraph,
  type SemanticMergeRequest,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  PROJECT_ID,
  operation,
} from "./phase8CollaborationHarness";

const NOW = 1_860_000_000_000;
const BASE_FP = "cols_0123456789abcdef";
const HEAD_FP = "cols_fedcba9876543210";
const INCOMING_FP = "colo_abcdef0123456789";

function conflictNode(
  id: string,
  relation: (typeof SEMANTIC_MERGE_RELATION_KINDS)[number] = "commutative",
  disposition: (typeof SEMANTIC_MERGE_DISPOSITIONS)[number] = "applyIncoming"
) {
  return {
    id: asSemanticMergeConflictId(id),
    relation,
    disposition,
    headOperationFingerprint: HEAD_FP,
    incomingOperationFingerprint: INCOMING_FP,
    affectedEntityIds: ["entity-b", "entity-a"],
    affectedMeasureIds: ["measure-2", "measure-1"],
    scopeKinds: ["note", "measure"] as const,
  };
}

function emptyGraph(): SemanticMergeConflictGraph {
  return { nodes: [], edges: [] };
}

function requestFixture(
  overrides: Partial<Parameters<typeof createSemanticMergeRequest>[0]> = {}
): SemanticMergeRequest {
  const incoming = operation({ sequence: 9, baseRevision: 4 });
  return createSemanticMergeRequest({
    id: asSemanticMergeRequestId("merge-request-1"),
    baseRevision: 4,
    baseFingerprint: BASE_FP,
    headRevision: 7,
    headFingerprint: HEAD_FP,
    incomingOperationId: incoming.id,
    incomingOperationFingerprint: incoming.contentFingerprint,
    provenance: {
      operationId: incoming.id,
      actorId: ACTOR_A,
      clientSequence: 9,
      lamport: 12,
      createdAtUnixMs: NOW,
    },
    affectedEntityIds: ["entity-z", "entity-a", "entity-a"],
    affectedMeasureIds: ["measure-9", "measure-1"],
    scopeKinds: ["topology", "note"],
    dependencyEdges: [],
    conflictGraph: emptyGraph(),
    ...overrides,
  });
}

const SEMANTIC_MERGE_DIR = path.resolve(
  process.cwd(),
  "src/lib/collaboration/semanticMerge"
);

describe("Phase 12.1 — canonical semantic merge model", () => {
  it("1. Valid semantic merge request ids are branded without transformation", () => {
    expect(String(asSemanticMergeRequestId("merge-request-1"))).toBe(
      "merge-request-1"
    );
  });

  it("2. Valid semantic merge plan ids are branded without transformation", () => {
    expect(String(asSemanticMergePlanId("merge-plan-1"))).toBe("merge-plan-1");
  });

  it("3. Valid semantic merge conflict ids are branded without transformation", () => {
    expect(String(asSemanticMergeConflictId("conflict-a"))).toBe("conflict-a");
  });

  it("4. Valid semantic merge resolution ids are branded without transformation", () => {
    expect(String(asSemanticMergeResolutionId("resolution-a"))).toBe(
      "resolution-a"
    );
  });

  it("5. Unsafe semantic merge ids are rejected", () => {
    expect(() => asSemanticMergeRequestId("../escape")).toThrow(/safe ASCII/);
    expect(() => asSemanticMergePlanId("white space")).toThrow(/safe ASCII/);
  });

  it("6. Request captures base and head revision fingerprints", () => {
    const request = requestFixture();
    expect(request.baseRevision).toBe(4);
    expect(request.headRevision).toBe(7);
    expect(request.baseFingerprint).toBe(BASE_FP);
    expect(request.headFingerprint).toBe(HEAD_FP);
    expect(request.requestFingerprint).toMatch(/^colmr_[0-9a-f]{16}$/);
  });

  it("7. Request captures incoming operation identity and fingerprint", () => {
    const request = requestFixture();
    expect(String(request.incomingOperationId)).toMatch(/^op:/);
    expect(request.incomingOperationFingerprint).toMatch(/^colo_[0-9a-f]{16}$/);
    expect(request.provenance.operationId).toBe(request.incomingOperationId);
  });

  it("8. Operation provenance is normalized and validated", () => {
    const request = requestFixture();
    expect(request.provenance.actorId).toBe(ACTOR_A);
    expect(request.provenance.clientSequence).toBe(9);
    expect(request.provenance.lamport).toBe(12);
    expect(request.provenance.createdAtUnixMs).toBe(NOW);
    expect(() =>
      createSemanticMergeRequest({
        id: asSemanticMergeRequestId("merge-request-bad-provenance"),
        baseRevision: 4,
        baseFingerprint: BASE_FP,
        headRevision: 7,
        headFingerprint: HEAD_FP,
        incomingOperationId: requestFixture().incomingOperationId,
        incomingOperationFingerprint: INCOMING_FP,
        provenance: {
          operationId: requestFixture().incomingOperationId,
          actorId: ACTOR_A,
          clientSequence: 9,
          lamport: -1,
          createdAtUnixMs: NOW,
        },
        affectedEntityIds: ["entity-a"],
        affectedMeasureIds: ["measure-1"],
        scopeKinds: ["note"],
        dependencyEdges: [],
        conflictGraph: emptyGraph(),
      })
    ).toThrow(/lamport/);
  });

  it("9. Affected entities are sorted and deduped", () => {
    const request = requestFixture();
    expect(request.affectedEntityIds).toEqual(["entity-a", "entity-z"]);
  });

  it("10. Affected measures are sorted and deduped", () => {
    const request = requestFixture();
    expect(request.affectedMeasureIds).toEqual(["measure-1", "measure-9"]);
  });

  it("11. Scope kinds are sorted and deduped", () => {
    const request = requestFixture({
      scopeKinds: ["note", "topology", "note"],
    });
    expect(request.scopeKinds).toEqual(["note", "topology"]);
  });

  it("12. Stable normalization is independent of arrival order", () => {
    const first = requestFixture({
      affectedEntityIds: ["m-2", "a-1"],
      affectedMeasureIds: ["z", "a"],
      dependencyEdges: [
        {
          fromConflictId: asSemanticMergeConflictId("c-b"),
          toConflictId: asSemanticMergeConflictId("c-a"),
        },
        {
          fromConflictId: asSemanticMergeConflictId("c-a"),
          toConflictId: asSemanticMergeConflictId("c-c"),
        },
      ],
      conflictGraph: {
        nodes: [conflictNode("c-b"), conflictNode("c-a")],
        edges: [],
      },
    });
    const second = requestFixture({
      affectedEntityIds: ["a-1", "m-2"],
      affectedMeasureIds: ["a", "z"],
      dependencyEdges: [
        {
          fromConflictId: asSemanticMergeConflictId("c-a"),
          toConflictId: asSemanticMergeConflictId("c-c"),
        },
        {
          fromConflictId: asSemanticMergeConflictId("c-b"),
          toConflictId: asSemanticMergeConflictId("c-a"),
        },
      ],
      conflictGraph: {
        nodes: [conflictNode("c-a"), conflictNode("c-b")],
        edges: [],
      },
    });
    expect(first.requestFingerprint).toBe(second.requestFingerprint);
    expect(first.dependencyEdges).toEqual(second.dependencyEdges);
    expect(first.conflictGraph.nodes.map((node) => String(node.id))).toEqual(
      second.conflictGraph.nodes.map((node) => String(node.id))
    );
  });

  it("13. Request state is deep-frozen and immutable", () => {
    const request = requestFixture();
    expect(Object.isFrozen(request)).toBe(true);
    expect(Object.isFrozen(request.affectedEntityIds)).toBe(true);
    expect(() => {
      (request as { baseRevision: number }).baseRevision = 99;
    }).toThrow();
  });

  it("14. Bounded affected entity count is enforced", () => {
    const entities = Array.from({ length: 257 }, (_, index) => `entity-${index}`);
    expect(() =>
      requestFixture({
        affectedEntityIds: entities,
      })
    ).toThrow(/maxAffectedEntities/);
  });

  it("15. Bounded affected measure count is enforced", () => {
    const measures = Array.from({ length: 257 }, (_, index) => `measure-${index}`);
    expect(() =>
      requestFixture({
        affectedMeasureIds: measures,
      })
    ).toThrow(/maxAffectedMeasures/);
  });

  it("16. Bounded dependency edge count is enforced", () => {
    const edges = Array.from({ length: 129 }, (_, index) => ({
      fromConflictId: asSemanticMergeConflictId(`c-from-${index}`),
      toConflictId: asSemanticMergeConflictId(`c-to-${index}`),
    }));
    expect(() =>
      requestFixture({
        dependencyEdges: edges,
      })
    ).toThrow(/maxDependencyEdges/);
  });

  it("17. Conflict graph rejects duplicate nodes", () => {
    expect(() =>
      requestFixture({
        conflictGraph: {
          nodes: [conflictNode("dup"), conflictNode("dup")],
          edges: [],
        },
      })
    ).toThrow(/Duplicate conflict graph node/);
  });

  it("18. Conflict graph rejects duplicate edges", () => {
    const graph = {
      nodes: [conflictNode("c-a"), conflictNode("c-b")],
      edges: [
        {
          fromConflictId: asSemanticMergeConflictId("c-a"),
          toConflictId: asSemanticMergeConflictId("c-b"),
        },
        {
          fromConflictId: asSemanticMergeConflictId("c-a"),
          toConflictId: asSemanticMergeConflictId("c-b"),
        },
      ],
    };
    expect(() => requestFixture({ conflictGraph: graph })).toThrow(
      /Duplicate conflict graph edge/
    );
  });

  it("19. Conflict graph rejects self-loop edges", () => {
    expect(() =>
      requestFixture({
        conflictGraph: {
          nodes: [conflictNode("c-a")],
          edges: [
            {
              fromConflictId: asSemanticMergeConflictId("c-a"),
              toConflictId: asSemanticMergeConflictId("c-a"),
            },
          ],
        },
      })
    ).toThrow(/self-loop/);
  });

  it("20. Cycle detection finds dependency cycles", () => {
    const cycle = detectSemanticMergeGraphCycle(
      [
        {
          fromConflictId: asSemanticMergeConflictId("c-a"),
          toConflictId: asSemanticMergeConflictId("c-b"),
        },
        {
          fromConflictId: asSemanticMergeConflictId("c-b"),
          toConflictId: asSemanticMergeConflictId("c-a"),
        },
      ],
      ["c-a", "c-b"]
    );
    expect(cycle).toBe(true);
    expect(() =>
      requestFixture({
        conflictGraph: {
          nodes: [conflictNode("c-a"), conflictNode("c-b")],
          edges: [
            {
              fromConflictId: asSemanticMergeConflictId("c-a"),
              toConflictId: asSemanticMergeConflictId("c-b"),
            },
            {
              fromConflictId: asSemanticMergeConflictId("c-b"),
              toConflictId: asSemanticMergeConflictId("c-a"),
            },
          ],
        },
      })
    ).toThrow(/dependency cycle/);
  });

  it("21. Acyclic conflict graph passes validation", () => {
    const request = requestFixture({
      conflictGraph: {
        nodes: [conflictNode("c-a"), conflictNode("c-b")],
        edges: [
          {
            fromConflictId: asSemanticMergeConflictId("c-a"),
            toConflictId: asSemanticMergeConflictId("c-b"),
          },
        ],
      },
    });
    expect(() => validateSemanticMergeRequest(request)).not.toThrow();
  });

  it("22. All relation kinds are accepted in conflict nodes", () => {
    for (const relation of SEMANTIC_MERGE_RELATION_KINDS) {
      const request = requestFixture({
        conflictGraph: {
          nodes: [conflictNode(`c-${relation}`, relation)],
          edges: [],
        },
      });
      expect(request.conflictGraph.nodes[0]?.relation).toBe(relation);
    }
  });

  it("23. All disposition kinds are accepted in resolutions", () => {
    const request = requestFixture({
      conflictGraph: {
        nodes: SEMANTIC_MERGE_DISPOSITIONS.map((disposition, index) =>
          conflictNode(`c-${index}`, "manual", disposition)
        ),
        edges: [],
      },
    });
    const plan = createSemanticMergePlan({
      id: asSemanticMergePlanId("merge-plan-dispositions"),
      request,
      resolutions: SEMANTIC_MERGE_DISPOSITIONS.map((disposition, index) => ({
        id: asSemanticMergeResolutionId(`resolution-${index}`),
        conflictId: asSemanticMergeConflictId(`c-${index}`),
        relation: "manual",
        disposition,
      })),
    });
    expect(plan.resolutions).toHaveLength(SEMANTIC_MERGE_DISPOSITIONS.length);
  });

  it("24. Merge request fingerprint is deterministic", () => {
    const request = requestFixture();
    const replay = requestFixture();
    expect(request.requestFingerprint).toBe(replay.requestFingerprint);
  });

  it("25. Merge request fingerprint changes with semantic content", () => {
    const left = requestFixture();
    const right = requestFixture({ headRevision: 8 });
    expect(left.requestFingerprint).not.toBe(right.requestFingerprint);
  });

  it("26. Merge plan fingerprint is deterministic and key-order stable", () => {
    const request = requestFixture({
      conflictGraph: {
        nodes: [conflictNode("c-a")],
        edges: [],
      },
    });
    const planA = createSemanticMergePlan({
      id: asSemanticMergePlanId("merge-plan-1"),
      request,
      resolutions: [
        {
          id: asSemanticMergeResolutionId("resolution-a"),
          conflictId: asSemanticMergeConflictId("c-a"),
          relation: "commutative",
          disposition: "applyIncoming",
        },
      ],
    });
    const planB = createSemanticMergePlan({
      id: asSemanticMergePlanId("merge-plan-1"),
      request,
      resolutions: [
        {
          id: asSemanticMergeResolutionId("resolution-a"),
          conflictId: asSemanticMergeConflictId("c-a"),
          relation: "commutative",
          disposition: "applyIncoming",
        },
      ],
    });
    expect(planA.planFingerprint).toBe(planB.planFingerprint);
    expect(planA.planFingerprint).toMatch(/^colmp_[0-9a-f]{16}$/);
    expect(
      collaborationFingerprint(
        { b: 2, a: 1 },
        "colmp"
      )
    ).toBe(collaborationFingerprint({ a: 1, b: 2 }, "colmp"));
    expect(semanticMergePlanFingerprint(planA)).toBe(planA.planFingerprint);
  });

  it("27. Request fingerprint mismatch is rejected on validation", () => {
    const request = requestFixture();
    const tampered = {
      ...request,
      requestFingerprint: semanticMergeRequestFingerprint({
        ...request,
        headRevision: request.headRevision + 1,
      }),
    };
    expect(() => validateSemanticMergeRequest(tampered)).toThrow(
      /fingerprint mismatch/
    );
  });

  it("28. Plan links to request id and revision pins", () => {
    const request = requestFixture({
      conflictGraph: {
        nodes: [conflictNode("c-a")],
        edges: [],
      },
    });
    const plan = createSemanticMergePlan({
      id: asSemanticMergePlanId("merge-plan-linked"),
      request,
      resolutions: [
        {
          id: asSemanticMergeResolutionId("resolution-a"),
          conflictId: asSemanticMergeConflictId("c-a"),
          relation: "sameValue",
          disposition: "noop",
        },
      ],
    });
    expect(plan.requestId).toBe(request.id);
    expect(plan.baseRevision).toBe(request.baseRevision);
    expect(plan.headRevision).toBe(request.headRevision);
    expect(plan.incomingOperationFingerprint).toBe(
      request.incomingOperationFingerprint
    );
    expect(() => validateSemanticMergePlan(plan)).not.toThrow();
  });

  it("29. Resolutions are sorted stably by conflict id", () => {
    const request = requestFixture({
      conflictGraph: {
        nodes: [conflictNode("c-b"), conflictNode("c-a")],
        edges: [],
      },
    });
    const plan = createSemanticMergePlan({
      id: asSemanticMergePlanId("merge-plan-sorted"),
      request,
      resolutions: [
        {
          id: asSemanticMergeResolutionId("resolution-b"),
          conflictId: asSemanticMergeConflictId("c-b"),
          relation: "orderSensitive",
          disposition: "manualReview",
        },
        {
          id: asSemanticMergeResolutionId("resolution-a"),
          conflictId: asSemanticMergeConflictId("c-a"),
          relation: "independent",
          disposition: "keepHead",
        },
      ],
    });
    expect(plan.resolutions.map((resolution) => String(resolution.conflictId))).toEqual(
      ["c-a", "c-b"]
    );
  });

  it("30. Semantic merge module avoids forbidden imports", () => {
    const files = [
      "types.ts",
      "identity.ts",
      "conflictGraph.ts",
      "normalization.ts",
      "index.ts",
    ];
    const forbidden =
      /from ["']@\/server\/|from ["']@\/lib\/playback|from ["']react|from ["']ws|from ["']pg|from ["']redis|WebSocket|repository/i;
    for (const file of files) {
      const source = readFileSync(path.join(SEMANTIC_MERGE_DIR, file), "utf8");
      expect(source).not.toMatch(forbidden);
    }
  });

  it("31. normalizeSemanticMergeRequest is idempotent", () => {
    const request = requestFixture({
      conflictGraph: {
        nodes: [conflictNode("c-a")],
        edges: [],
      },
    });
    const normalized = normalizeSemanticMergeRequest(request);
    expect(normalized.requestFingerprint).toBe(request.requestFingerprint);
    expect(normalizeSemanticMergeRequest(normalized).requestFingerprint).toBe(
      request.requestFingerprint
    );
  });

  it("32. createSemanticMergePlan does not apply operations", () => {
    const normalizationSource = readFileSync(
      path.join(SEMANTIC_MERGE_DIR, "normalization.ts"),
      "utf8"
    );
    expect(normalizationSource).not.toContain("applyCollaborationEditOperation");
    expect(normalizationSource).not.toContain("executeEditTransactionWithHistory");
    expect(normalizationSource).not.toContain("dispatchEditTransaction");
    const plan = createSemanticMergePlan({
      id: asSemanticMergePlanId("merge-plan-no-apply"),
      request: requestFixture({
        conflictGraph: {
          nodes: [conflictNode("c-a")],
          edges: [],
        },
      }),
      resolutions: [
        {
          id: asSemanticMergeResolutionId("resolution-a"),
          conflictId: asSemanticMergeConflictId("c-a"),
          relation: "commutative",
          disposition: "applyIncoming",
        },
      ],
    });
    expect(plan.planFingerprint).toBeTruthy();
    expect(String(plan.requestId)).toBe("merge-request-1");
    expect(PROJECT_ID).toBeTruthy();
  });
});
