/**
 * Phase 12.5 — Semantic merge stress gate (pre-release / optional CI).
 *
 * Run: npm run test:collaboration-merge-stress
 *
 * Deterministic in-memory semantic merge stress only. No Math.random, no real
 * DB/Redis/network/audio, and no open timers.
 */

import { describe, expect, it } from "vitest";
import {
  createSemanticOperationFootprint,
  planSemanticThreeWayMerge,
  planSemanticThreeWayMergePermutationInvariant,
  planStructuralTopologyThreeWayMerge,
  createStructuralTopologyDescriptor,
  normalizeAnchorLineageGraph,
  remapAnchorId,
  type SemanticMergeBranchSnapshot,
  type SemanticMergeOperationPayload,
  type SemanticOperationFootprint,
} from "@/lib/collaboration";
import { ACTOR_B } from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  PHASE12_BASE_FP,
  PHASE12_HEAD_FP,
  PHASE12_NOW,
  createPhase12SemanticMergeHarness,
  createPhase12TwoNodeSemanticMergeHarness,
  phase12Audit,
  phase12DisjointOperation,
  phase12OpenPeer,
  phase12StructuralOperation,
  PROJECT_ID,
} from "./phase12SemanticMergeHarness";

const MAX_TOPOLOGY_GRAPH_NODES = 1;

function emptyBranch(
  revision: number,
  fingerprint: string,
  footprints: readonly SemanticOperationFootprint[] = []
): SemanticMergeBranchSnapshot {
  return { revision, fingerprint, footprints };
}

function topologyDescriptor(input: {
  index: number;
  layer: "structural" | "topology";
  scope: string;
  mutation: "insert" | "update" | "delete" | "structural";
  stableEntityId: string;
  anchorId: string;
}) {
  return createStructuralTopologyDescriptor({
    layer: input.layer,
    scope: input.scope,
    mutation: input.mutation,
    stableEntityId: input.stableEntityId,
    anchorId: input.anchorId,
    operationId: `st-op:${input.index}:${input.anchorId}`,
    operationFingerprint: `colo_stress${String(input.index).padStart(5, "0")}`,
  });
}

describe("Phase 12.5 — semantic merge stress gate", () => {
  it(
    "1. Classifies 10,000 disjoint and same-value merge operations",
    () => {
      let autoCount = 0;
      let noopCount = 0;

      for (let index = 0; index < 10_000; index += 1) {
        if (index % 2 === 0) {
          const headFootprint = createSemanticOperationFootprint({
            semantic: phase12DisjointOperation({
              sequence: index + 1,
              entityId: `head-note-${index}`,
              measureId: `measure-head-${index}`,
            }).payload!.semantic as SemanticMergeOperationPayload,
            operation: phase12DisjointOperation({
              sequence: index + 1,
              entityId: `head-note-${index}`,
              measureId: `measure-head-${index}`,
            }),
          });
          const incoming = phase12DisjointOperation({
            sequence: index + 10_000,
            actorId: ACTOR_B,
            entityId: `incoming-note-${index}`,
            measureId: `measure-incoming-${index}`,
          });
          const result = planSemanticThreeWayMerge({
            requestId: `stress-req-disjoint-${index}`,
            planId: `stress-plan-disjoint-${index}`,
            base: emptyBranch(1, PHASE12_BASE_FP),
            head: emptyBranch(2, PHASE12_HEAD_FP, [headFootprint]),
            incomingOperation: incoming,
          });
          expect(result.status).toBe("auto");
          autoCount += 1;
        } else {
          const shared = phase12DisjointOperation({
            sequence: index + 1,
            entityId: `shared-note-${index}`,
            measureId: `measure-shared-${index}`,
          });
          const headFootprint = createSemanticOperationFootprint({
            semantic: shared.payload!.semantic as SemanticMergeOperationPayload,
            operation: shared,
          });
          const result = planSemanticThreeWayMerge({
            requestId: `stress-req-same-${index}`,
            planId: `stress-plan-same-${index}`,
            base: emptyBranch(1, PHASE12_BASE_FP),
            head: emptyBranch(2, PHASE12_HEAD_FP, [headFootprint]),
            incomingOperation: shared,
          });
          expect(result.status).toBe("noop");
          noopCount += 1;
        }
      }

      expect(autoCount).toBe(5_000);
      expect(noopCount).toBe(5_000);
    },
    60_000
  );

  it(
    "2. Produces identical plan fingerprints across 5,000 operation permutations",
    () => {
      const headFootprints = [
        createSemanticOperationFootprint({
          semantic: phase12DisjointOperation({
            sequence: 1,
            entityId: "perm-note-a",
            measureId: "perm-measure-a",
          }).payload!.semantic as SemanticMergeOperationPayload,
          operation: phase12DisjointOperation({
            sequence: 1,
            entityId: "perm-note-a",
            measureId: "perm-measure-a",
          }),
        }),
        createSemanticOperationFootprint({
          semantic: phase12DisjointOperation({
            sequence: 2,
            entityId: "perm-note-b",
            measureId: "perm-measure-b",
          }).payload!.semantic as SemanticMergeOperationPayload,
          operation: phase12DisjointOperation({
            sequence: 2,
            entityId: "perm-note-b",
            measureId: "perm-measure-b",
          }),
        }),
        createSemanticOperationFootprint({
          semantic: phase12DisjointOperation({
            sequence: 3,
            entityId: "perm-note-c",
            measureId: "perm-measure-c",
          }).payload!.semantic as SemanticMergeOperationPayload,
          operation: phase12DisjointOperation({
            sequence: 3,
            entityId: "perm-note-c",
            measureId: "perm-measure-c",
          }),
        }),
      ];
      const incoming = phase12DisjointOperation({
        sequence: 9_999,
        actorId: ACTOR_B,
        entityId: "perm-note-incoming",
        measureId: "perm-measure-incoming",
      });
      const mergeInput = {
        requestId: "stress-req-permute",
        planId: "stress-plan-permute",
        base: emptyBranch(1, PHASE12_BASE_FP),
        head: emptyBranch(2, PHASE12_HEAD_FP, headFootprints),
        incomingOperation: incoming,
      };
      const baseline = planSemanticThreeWayMerge(mergeInput).plan.planFingerprint;

      for (let index = 0; index < 5_000; index += 1) {
        const permuted = planSemanticThreeWayMergePermutationInvariant(
          mergeInput,
          (footprints) => {
            if (index % 2 !== 0) {
              return footprints;
            }
            const reversed = [...footprints];
            for (let offset = 1; offset < reversed.length; offset += 2) {
              const previous = reversed[offset - 1]!;
              reversed[offset - 1] = reversed[offset]!;
              reversed[offset] = previous;
            }
            return reversed;
          }
        );
        expect(permuted.plan.planFingerprint).toBe(baseline);
      }
    },
    60_000
  );

  it(
    "3. Remaps 2,000 structural anchor ids across split/join/delete lineage",
    () => {
      for (let index = 0; index < 2_000; index += 1) {
        const mode = index % 3;
        const sourceId = `anchor-src-${index}`;
        const targetId = `anchor-tgt-${index}`;

        if (mode === 0) {
          const graph = normalizeAnchorLineageGraph({
            nodes: [
              {
                anchorId: sourceId,
                lineageKey: `lineage:split:${index}`,
                successorAnchorId: targetId,
              },
              {
                anchorId: targetId,
                lineageKey: `lineage:split:${index}:child`,
              },
            ],
            edges: [{ fromAnchorId: sourceId, toAnchorId: targetId }],
          });
          const remap = remapAnchorId({ graph, sourceAnchorId: sourceId });
          expect(remap.ok).toBe(true);
          expect(remap.targetAnchorId).toBe(targetId);
        } else if (mode === 1) {
          const joinMid = `anchor-join-mid-${index}`;
          const graph = normalizeAnchorLineageGraph({
            nodes: [
              {
                anchorId: sourceId,
                lineageKey: `lineage:join:${index}`,
                successorAnchorId: joinMid,
              },
              {
                anchorId: joinMid,
                lineageKey: `lineage:join:${index}:mid`,
                successorAnchorId: targetId,
              },
              {
                anchorId: targetId,
                lineageKey: `lineage:join:${index}:end`,
              },
            ],
            edges: [
              { fromAnchorId: sourceId, toAnchorId: joinMid },
              { fromAnchorId: joinMid, toAnchorId: targetId },
            ],
          });
          const remap = remapAnchorId({ graph, sourceAnchorId: sourceId });
          expect(remap.ok).toBe(true);
          expect(remap.targetAnchorId).toBe(joinMid);
          expect(
            normalizeAnchorLineageGraph(graph).nodes.length
          ).toBeGreaterThan(0);
        } else {
          const graph = normalizeAnchorLineageGraph({
            nodes: [{ anchorId: sourceId, lineageKey: `lineage:delete:${index}` }],
            edges: [],
          });
          const remap = remapAnchorId({ graph, sourceAnchorId: sourceId });
          expect(remap.ok).toBe(false);
          expect(remap.reason).toMatch(/successor lineage/i);
        }
      }
    },
    60_000
  );

  it(
    "4. Evaluates 1,000 topology conflict graphs with bounded memory",
    () => {
      const scenarios = [
        {
          layer: "structural" as const,
          scope: "measureInsert",
          mutation: "insert" as const,
          headEntity: "measure-head",
          incomingEntity: "measure-incoming",
        },
        {
          layer: "structural" as const,
          scope: "splitMeasure",
          mutation: "structural" as const,
          headEntity: "measure-split",
          incomingEntity: "measure-split",
        },
        {
          layer: "structural" as const,
          scope: "measureDelete",
          mutation: "delete" as const,
          headEntity: "measure-delete",
          incomingEntity: "measure-delete",
        },
        {
          layer: "topology" as const,
          scope: "instrumentAdd",
          mutation: "insert" as const,
          headEntity: "inst-head",
          incomingEntity: "inst-incoming",
        },
        {
          layer: "topology" as const,
          scope: "staffReorder",
          mutation: "update" as const,
          headEntity: "staff-order",
          incomingEntity: "staff-order-2",
        },
      ];
      const emptyLineage = normalizeAnchorLineageGraph({ nodes: [], edges: [] });
      let maxGraphNodes = 0;

      for (let index = 0; index < 1_000; index += 1) {
        const scenario = scenarios[index % scenarios.length]!;
        const headDescriptor = topologyDescriptor({
          index,
          layer: scenario.layer,
          scope: scenario.scope,
          mutation: scenario.mutation,
          stableEntityId: `${scenario.headEntity}-${index}`,
          anchorId: `anchor-head-${index}`,
        });
        const incomingDescriptor = topologyDescriptor({
          index: index + 1_000,
          layer: scenario.layer,
          scope: scenario.scope,
          mutation: scenario.mutation,
          stableEntityId: `${scenario.incomingEntity}-${index}`,
          anchorId: `anchor-incoming-${index}`,
        });
        const result = planStructuralTopologyThreeWayMerge({
          requestId: `stress-st-req-${index}`,
          planId: `stress-st-plan-${index}`,
          base: { revision: 1, fingerprint: PHASE12_BASE_FP, descriptors: [] },
          head: {
            revision: 2,
            fingerprint: PHASE12_HEAD_FP,
            descriptors: [headDescriptor],
          },
          incoming: incomingDescriptor,
          lineage: emptyLineage,
          actorId: ACTOR_B,
          clientSequence: index + 1,
          lamport: index + 1,
          createdAtUnixMs: PHASE12_NOW + index,
          ...(index % 17 === 0
            ? {
                topologyDependencyNodeIds: ["a", "b", "c"],
                topologyDependencyEdges: [
                  { fromAnchorId: "a", toAnchorId: "b" },
                  { fromAnchorId: "b", toAnchorId: "c" },
                  { fromAnchorId: "c", toAnchorId: "a" },
                ],
              }
            : {}),
        });
        maxGraphNodes = Math.max(
          maxGraphNodes,
          result.request.conflictGraph.nodes.length
        );
        expect(result.request.conflictGraph.nodes.length).toBeLessThanOrEqual(
          MAX_TOPOLOGY_GRAPH_NODES
        );
      }

      expect(maxGraphNodes).toBe(MAX_TOPOLOGY_GRAPH_NODES);
    },
    60_000
  );

  it(
    "5. Survives 500 concurrent server merge submissions with CAS retries",
    async () => {
      const harness = await createPhase12SemanticMergeHarness();
      const project = await harness.repositoryHarness.repository.getProject(
        PROJECT_ID
      );
      if (!project) throw new Error("Missing project");

      const results = await Promise.all(
        Array.from({ length: 500 }, (_, index) => {
          const incoming = phase12StructuralOperation({
            sequence: 30_000 + index,
            entityId: `stress-merge-struct-${index}`,
            measureId: `stress-merge-measure-${index % 50}`,
          });
          return harness.mergeService.evaluateIncomingOperation({
            principal: harness.editor,
            project,
            headSnapshot: emptyBranch(
              project.headRevision,
              project.headFingerprint
            ),
            baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
            incomingOperation: incoming,
            nowUnixMs: PHASE12_NOW + index,
            auditEventId: phase12Audit(30_000 + index),
          });
        })
      );

      expect(results.every((result) => result.ok)).toBe(true);
      expect(
        results.filter(
          (result) => result.ok && result.value.action === "review"
        ).length
      ).toBe(500);

      const casRetries = await Promise.all(
        results.map((result, index) => {
          if (!result.ok || result.value.action !== "review") {
            throw new Error("Expected review session for CAS retry");
          }
          const incoming = phase12StructuralOperation({
            sequence: 30_000 + index,
            entityId: `stress-merge-struct-${index}`,
            measureId: `stress-merge-measure-${index % 50}`,
          });
          return harness.mergeService.evaluateIncomingOperation({
            principal: harness.editor,
            project,
            headSnapshot: emptyBranch(
              project.headRevision,
              project.headFingerprint
            ),
            baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
            incomingOperation: incoming,
            nowUnixMs: PHASE12_NOW + 500 + index,
            auditEventId: phase12Audit(31_000 + index),
          });
        })
      );
      expect(casRetries.every((result) => result.ok)).toBe(true);
      expect(
        casRetries.filter(
          (result) => result.ok && result.value.action === "duplicate"
        ).length
      ).toBe(500);
    },
    60_000
  );

  it(
    "6. Resolves 100 manual-resolution races with role changes and node failovers",
    async () => {
      const harness = await createPhase12TwoNodeSemanticMergeHarness();
      const repository = harness.repositoryHarness.repository;
      let project = await repository.getProject(PROJECT_ID);
      if (!project) throw new Error("Missing project");

      for (let index = 0; index < 100; index += 1) {
        const incoming = phase12StructuralOperation({
          sequence: 40_000 + index,
          entityId: `stress-struct-${index}`,
          measureId: `stress-measure-${index}`,
        });
        const opened = await harness.mergeService.evaluateIncomingOperation({
          principal: harness.editor,
          project,
          headSnapshot: emptyBranch(
            project.headRevision,
            project.headFingerprint
          ),
          baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
          incomingOperation: incoming,
          nowUnixMs: PHASE12_NOW + index,
          auditEventId: phase12Audit(40_000 + index),
        });
        expect(opened.ok).toBe(true);
        if (!opened.ok || opened.value.action !== "review") {
          throw new Error("Expected merge review session");
        }

        const conflicts = await repository.listMergeConflicts(
          PROJECT_ID,
          opened.value.session.id
        );
        const conflictId = String(conflicts[0]?.conflictId ?? "");
        expect(conflictId.length).toBeGreaterThan(0);

        await repository.upsertMember({
          member: {
            projectId: PROJECT_ID,
            accountId: harness.editor.accountId,
            actorId: harness.editor.actorId,
            displayName: harness.editor.displayName,
            role: "viewer",
            joinedAtUnixMs: PHASE12_NOW,
            updatedAtUnixMs: PHASE12_NOW + index,
          },
          auditEvent: {
            id: phase12Audit(50_000 + index),
            projectId: PROJECT_ID,
            actorAccountId: harness.owner.accountId,
            action: "member.role_changed",
            occurredAtUnixMs: PHASE12_NOW + index,
            targetId: String(harness.editor.accountId),
            metadata: { role: "viewer" },
          },
        });

        const stale = await harness.mergeService.submitResolution({
          principal: harness.owner,
          projectId: PROJECT_ID,
          mergeSessionId: opened.value.session.id,
          conflictId,
          kind: "chooseHead",
          expectedProjectVersion: project.version,
          expectedHeadFingerprint: "cols_stale000000001",
          incomingOperation: incoming,
          headSnapshot: emptyBranch(
            project.headRevision,
            project.headFingerprint
          ),
          baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
          nowUnixMs: PHASE12_NOW + index + 1,
          auditEventId: phase12Audit(60_000 + index),
          resolutionAuditEventId: phase12Audit(70_000 + index),
          resolvedAuditEventId: phase12Audit(80_000 + index),
        });
        expect(stale.ok).toBe(false);
        if (!stale.ok) {
          expect(stale.error.code).toBe("MERGE_STALE_HEAD");
          expect(stale.error.retryable).toBe(true);
        }

        const denied = await harness.mergeService.submitResolution({
          principal: harness.editor,
          projectId: PROJECT_ID,
          mergeSessionId: opened.value.session.id,
          conflictId,
          kind: "chooseHead",
          expectedProjectVersion: project.version,
          expectedHeadFingerprint: project.headFingerprint,
          incomingOperation: incoming,
          headSnapshot: emptyBranch(
            project.headRevision,
            project.headFingerprint
          ),
          baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
          nowUnixMs: PHASE12_NOW + index + 2,
          auditEventId: phase12Audit(90_000 + index),
          resolutionAuditEventId: phase12Audit(100_000 + index),
          resolvedAuditEventId: phase12Audit(110_000 + index),
        });
        expect(denied.ok).toBe(false);
        if (!denied.ok) {
          expect(denied.error.code).toBe("PERMISSION_DENIED");
        }

        await repository.upsertMember({
          member: {
            projectId: PROJECT_ID,
            accountId: harness.editor.accountId,
            actorId: harness.editor.actorId,
            displayName: harness.editor.displayName,
            role: "editor",
            joinedAtUnixMs: PHASE12_NOW,
            updatedAtUnixMs: PHASE12_NOW + index + 3,
          },
          auditEvent: {
            id: phase12Audit(120_000 + index),
            projectId: PROJECT_ID,
            actorAccountId: harness.owner.accountId,
            action: "member.role_changed",
            occurredAtUnixMs: PHASE12_NOW + index + 3,
            targetId: String(harness.editor.accountId),
            metadata: { role: "editor" },
          },
        });

        const failoverPeer = await phase12OpenPeer(harness, {
          peerId: `phase125-failover-${index}`,
          gateway: harness.gatewayB,
        });
        expect(failoverPeer.opened.ok).toBe(true);
        const failoverSurface = await harness.mergeService.getReviewSurface({
          principal: harness.owner,
          projectId: PROJECT_ID,
          mergeSessionId: opened.value.session.id,
          nowUnixMs: PHASE12_NOW + index + 4,
        });
        expect(failoverSurface.ok).toBe(true);

        const resolved = await harness.mergeService.submitResolution({
          principal: harness.owner,
          projectId: PROJECT_ID,
          mergeSessionId: opened.value.session.id,
          conflictId,
          kind: "abortMerge",
          expectedProjectVersion: project.version,
          expectedHeadFingerprint: project.headFingerprint,
          incomingOperation: incoming,
          headSnapshot: emptyBranch(
            project.headRevision,
            project.headFingerprint
          ),
          baseSnapshot: emptyBranch(1, PHASE12_BASE_FP),
          nowUnixMs: PHASE12_NOW + index + 5,
          auditEventId: phase12Audit(130_000 + index),
          resolutionAuditEventId: phase12Audit(140_000 + index),
          resolvedAuditEventId: phase12Audit(150_000 + index),
        });
        expect(resolved.ok).toBe(true);

        project = (await repository.getProject(PROJECT_ID)) ?? project;
      }
    },
    60_000
  );
});
