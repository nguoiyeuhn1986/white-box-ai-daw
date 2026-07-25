/**
 * Phase 12.3 — Structural and topology semantic merge gate.
 *
 * Run: npx vitest run src/lib/collaboration/__tests__/phase123StructuralTopologyMerge.test.ts
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MANUAL_MERGE_RESOLUTION_KINDS,
  STRUCTURAL_MERGE_RULE_IDS,
  STRUCTURAL_MERGE_SCOPES,
  TOPOLOGY_MERGE_RULE_IDS,
  TOPOLOGY_MERGE_SCOPES,
  anchorLineageGraphFingerprint,
  applyManualResolutionsToPlan,
  asSemanticMergeConflictId,
  createManualMergeResolution,
  createStructuralTopologyDescriptor,
  detectAmbiguousAnchorLineage,
  detectCyclicTopologyDependency,
  evaluateStructuralMerge,
  evaluateStructuralTopologyMerge,
  evaluateTopologyMerge,
  normalizeAnchorLineageGraph,
  planStructuralTopologyThreeWayMerge,
  remapAnchorId,
  revalidateManualMergeResolutionBeforeApply,
  structuralTopologyMergeResultIsImmutable,
  validateManualMergeResolution,
  validateStructuralTopologyThreeWayMergeResult,
} from "@/lib/collaboration";
import { ACTOR_A, ACTOR_B } from "./phase8CollaborationHarness";

const BASE_FP = "cols_base000000000002";
const HEAD_FP = "cols_head000000000002";
const OP_FP = "colo_structtopo00001";

const EMPTY_LINEAGE = normalizeAnchorLineageGraph({ nodes: [], edges: [] });

function descriptor(input: {
  layer: "structural" | "topology";
  scope: string;
  mutation: "insert" | "update" | "delete" | "structural";
  stableEntityId: string;
  anchorId: string;
  overrides?: Partial<Parameters<typeof createStructuralTopologyDescriptor>[0]>;
}) {
  return createStructuralTopologyDescriptor({
    layer: input.layer,
    scope: input.scope,
    mutation: input.mutation,
    stableEntityId: input.stableEntityId,
    anchorId: input.anchorId,
    operationId: `op:${input.anchorId}`,
    operationFingerprint: OP_FP,
    ...input.overrides,
  });
}

function lineageWithSuccessor(sourceId: string, targetId: string) {
  return normalizeAnchorLineageGraph({
    nodes: [
      { anchorId: sourceId, lineageKey: `lineage:${sourceId}`, successorAnchorId: targetId },
      { anchorId: targetId, lineageKey: `lineage:${targetId}` },
    ],
    edges: [{ fromAnchorId: sourceId, toAnchorId: targetId }],
  });
}

describe("Phase 12.3 — structural and topology semantic merge", () => {
  it("1. Structural merge scopes cover measure and anchor operations", () => {
    expect(STRUCTURAL_MERGE_SCOPES).toEqual(
      expect.arrayContaining([
        "measureInsert",
        "measureDelete",
        "splitMeasure",
        "joinMeasure",
        "rangeDelete",
        "meterAnchor",
        "layoutBreakAnchor",
      ])
    );
  });

  it("2. Topology merge scopes cover instrument and staff operations", () => {
    expect(TOPOLOGY_MERGE_SCOPES).toEqual(
      expect.arrayContaining([
        "instrumentAdd",
        "instrumentRemove",
        "staffReorder",
        "cueAnchor",
        "percussionMapping",
        "layoutProfileRef",
      ])
    );
  });

  it("3. Independent measure inserts at distinct anchors auto-merge", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "measureInsert",
        mutation: "insert",
        stableEntityId: "measure-a",
        anchorId: "anchor-a",
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "measureInsert",
        mutation: "insert",
        stableEntityId: "measure-b",
        anchorId: "anchor-b",
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.INDEPENDENT_ANCHOR_INSERT);
    expect(result.disposition).toBe("applyIncoming");
  });

  it("4. Structural delete/delete on the same entity coalesces", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "measureDelete",
        mutation: "delete",
        stableEntityId: "measure-1",
        anchorId: "anchor-1",
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "measureDelete",
        mutation: "delete",
        stableEntityId: "measure-1",
        anchorId: "anchor-1",
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.DELETE_DELETE_NOOP);
    expect(result.disposition).toBe("noop");
  });

  it("5. Split and delete on the same measure require manual review", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "splitMeasure",
        mutation: "structural",
        stableEntityId: "measure-1",
        anchorId: "anchor-1",
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "measureDelete",
        mutation: "delete",
        stableEntityId: "measure-1",
        anchorId: "anchor-1",
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.SPLIT_DELETE_MANUAL);
    expect(result.requiresManual).toBe(true);
  });

  it("6. Join while child measures are edited requires manual review", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "joinMeasure",
        mutation: "structural",
        stableEntityId: "measure-parent",
        anchorId: "anchor-parent",
        overrides: { childAnchorIds: ["child-1", "child-2"] },
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "measureInsert",
        mutation: "insert",
        stableEntityId: "measure-other",
        anchorId: "anchor-other",
        overrides: { childAnchorIds: ["child-1"] },
      }),
      lineage: EMPTY_LINEAGE,
      editedChildMeasureIds: new Set(["child-1"]),
    });
    expect(result.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.JOIN_CHILD_EDIT_MANUAL);
    expect(result.requiresManual).toBe(true);
  });

  it("7. Divergent meter/tempo on the same anchor requires manual review", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "meterAnchor",
        mutation: "update",
        stableEntityId: "meter-1",
        anchorId: "anchor-meter",
        overrides: { valueFingerprint: "meter:4/4" },
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "tempoAnchor",
        mutation: "update",
        stableEntityId: "tempo-1",
        anchorId: "anchor-meter",
        overrides: { valueFingerprint: "tempo:120" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(
      STRUCTURAL_MERGE_RULE_IDS.DIVERGENT_METER_TEMPO_MANUAL
    );
    expect(result.requiresManual).toBe(true);
  });

  it("8. Independent metadata anchors on the same anchor commute", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "keyAnchor",
        mutation: "update",
        stableEntityId: "key-1",
        anchorId: "anchor-score",
        overrides: { valueFingerprint: "key:gm" },
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "scoreEventAnchor",
        mutation: "update",
        stableEntityId: "event-1",
        anchorId: "anchor-score",
        overrides: { valueFingerprint: "event:rehearsal" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.INDEPENDENT_METADATA);
    expect(result.disposition).toBe("applyIncoming");
  });

  it("9. Known lineage remap transforms incoming structural anchor", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "measureInsert",
        mutation: "insert",
        stableEntityId: "measure-new",
        anchorId: "anchor-target",
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "measureInsert",
        mutation: "insert",
        stableEntityId: "measure-old",
        anchorId: "anchor-source",
      }),
      lineage: lineageWithSuccessor("anchor-source", "anchor-target"),
    });
    expect(result.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.KNOWN_LINEAGE_REMAP);
    expect(result.disposition).toBe("transform");
  });

  it("10. Disjoint range order changes with stable normalization commute", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "rangeDelete",
        mutation: "delete",
        stableEntityId: "range-a",
        anchorId: "anchor-a",
        overrides: { rangeStart: "m1", rangeEnd: "m2", orderingKey: "order:a" },
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "rangeDelete",
        mutation: "delete",
        stableEntityId: "range-b",
        anchorId: "anchor-b",
        overrides: { rangeStart: "m5", rangeEnd: "m6", orderingKey: "order:b" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.DISJOINT_RANGE_ORDER);
    expect(result.disposition).toBe("applyIncoming");
  });

  it("11. Ambiguous anchor lineage requires manual review", () => {
    const ambiguous = normalizeAnchorLineageGraph({
      nodes: [
        { anchorId: "a1", lineageKey: "shared", successorAnchorId: "a2" },
        { anchorId: "a3", lineageKey: "shared", successorAnchorId: "a4" },
      ],
      edges: [],
    });
    expect(detectAmbiguousAnchorLineage(ambiguous)).toContain("shared");
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "measureInsert",
        mutation: "insert",
        stableEntityId: "m1",
        anchorId: "a1",
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "measureInsert",
        mutation: "insert",
        stableEntityId: "m2",
        anchorId: "a3",
      }),
      lineage: ambiguous,
    });
    expect(result.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.AMBIGUOUS_LINEAGE_MANUAL);
  });

  it("12. Missing cue endpoint requires manual review", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "layoutBreakAnchor",
        mutation: "delete",
        stableEntityId: "layout-1",
        anchorId: "anchor-layout",
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "scoreEventAnchor",
        mutation: "update",
        stableEntityId: "cue-1",
        anchorId: "anchor-cue",
        overrides: { relationEndpointId: "anchor-layout" },
      }),
      lineage: EMPTY_LINEAGE,
      deletedAnchorIds: new Set(["anchor-layout"]),
    });
    expect(result.ruleId).toBe(
      STRUCTURAL_MERGE_RULE_IDS.MISSING_CUE_ENDPOINT_MANUAL
    );
  });

  it("13. Distinct instrument topology changes commute", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "instrumentAdd",
        mutation: "insert",
        stableEntityId: "inst-a",
        anchorId: "anchor-inst-a",
        overrides: { instrumentId: "inst-a" },
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "instrumentAdd",
        mutation: "insert",
        stableEntityId: "inst-b",
        anchorId: "anchor-inst-b",
        overrides: { instrumentId: "inst-b" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(TOPOLOGY_MERGE_RULE_IDS.DISTINCT_INSTRUMENT_COMMUTE);
  });

  it("14. Distinct staff topology changes commute", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "staffAdd",
        mutation: "insert",
        stableEntityId: "staff-a",
        anchorId: "anchor-staff-a",
        overrides: { staffId: "staff-a", instrumentId: "inst-shared" },
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "staffAdd",
        mutation: "insert",
        stableEntityId: "staff-b",
        anchorId: "anchor-staff-b",
        overrides: { staffId: "staff-b", instrumentId: "inst-shared" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(TOPOLOGY_MERGE_RULE_IDS.DISTINCT_STAFF_COMMUTE);
  });

  it("15. Topology delete/delete on the same entity coalesces", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "instrumentRemove",
        mutation: "delete",
        stableEntityId: "inst-1",
        anchorId: "anchor-1",
        overrides: { instrumentId: "inst-1" },
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "instrumentRemove",
        mutation: "delete",
        stableEntityId: "inst-1",
        anchorId: "anchor-1",
        overrides: { instrumentId: "inst-1" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(TOPOLOGY_MERGE_RULE_IDS.DELETE_DELETE_NOOP);
    expect(result.disposition).toBe("noop");
  });

  it("16. Remove instrument with concurrent note edits requires manual review", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "instrumentRemove",
        mutation: "delete",
        stableEntityId: "inst-1",
        anchorId: "anchor-1",
        overrides: { instrumentId: "inst-1" },
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "partDefinition",
        mutation: "update",
        stableEntityId: "part-1",
        anchorId: "anchor-part",
        overrides: { instrumentId: "inst-2" },
      }),
      lineage: EMPTY_LINEAGE,
      editedEntityIds: new Set(["inst-1"]),
    });
    expect(result.ruleId).toBe(
      TOPOLOGY_MERGE_RULE_IDS.REMOVE_WITH_NOTE_EDITS_MANUAL
    );
  });

  it("17. Reorder on the same topology range requires manual review", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "instrumentReorder",
        mutation: "update",
        stableEntityId: "inst-order",
        anchorId: "anchor-order",
        overrides: { orderingKey: "range:woodwinds" },
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "staffReorder",
        mutation: "update",
        stableEntityId: "staff-order",
        anchorId: "anchor-order-2",
        overrides: { orderingKey: "range:woodwinds" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(TOPOLOGY_MERGE_RULE_IDS.REORDER_SAME_RANGE_MANUAL);
  });

  it("18. Incompatible instrument/staff ownership requires manual review", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "divisiStaff",
        mutation: "update",
        stableEntityId: "staff-a",
        anchorId: "anchor-a",
        overrides: { instrumentId: "inst-1", staffId: "staff-a" },
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "auxiliaryStaff",
        mutation: "update",
        stableEntityId: "staff-b",
        anchorId: "anchor-b",
        overrides: { instrumentId: "inst-1", staffId: "staff-b" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(
      TOPOLOGY_MERGE_RULE_IDS.INCOMPATIBLE_OWNERSHIP_MANUAL
    );
  });

  it("19. Cyclic topology dependency requires manual review", () => {
    const cyclic = detectCyclicTopologyDependency(
      [
        { fromAnchorId: "a", toAnchorId: "b" },
        { fromAnchorId: "b", toAnchorId: "c" },
        { fromAnchorId: "c", toAnchorId: "a" },
      ],
      ["a", "b", "c"]
    );
    expect(cyclic).toBe(true);
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "playerDoubling",
        mutation: "update",
        stableEntityId: "player-1",
        anchorId: "a",
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "instrumentChange",
        mutation: "update",
        stableEntityId: "player-2",
        anchorId: "b",
      }),
      lineage: EMPTY_LINEAGE,
      dependencyNodeIds: ["a", "b", "c"],
      dependencyEdges: [
        { fromAnchorId: "a", toAnchorId: "b" },
        { fromAnchorId: "b", toAnchorId: "c" },
        { fromAnchorId: "c", toAnchorId: "a" },
      ],
    });
    expect(result.ruleId).toBe(TOPOLOGY_MERGE_RULE_IDS.CYCLIC_DEPENDENCY_MANUAL);
  });

  it("20. Disjoint topology reorder ranges commute", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "instrumentReorder",
        mutation: "update",
        stableEntityId: "inst-order-a",
        anchorId: "anchor-a",
        overrides: { orderingKey: "range:brass" },
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "staffReorder",
        mutation: "update",
        stableEntityId: "staff-order-b",
        anchorId: "anchor-b",
        overrides: { orderingKey: "range:strings" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(TOPOLOGY_MERGE_RULE_IDS.DISJOINT_REORDER);
  });

  it("21. evaluateStructuralTopologyMerge routes topology layer to topology evaluator", () => {
    const result = evaluateStructuralTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "condensingProfileRef",
        mutation: "update",
        stableEntityId: "condense-1",
        anchorId: "anchor-condense",
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "layoutProfileRef",
        mutation: "update",
        stableEntityId: "layout-1",
        anchorId: "anchor-layout",
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(TOPOLOGY_MERGE_RULE_IDS.DISTINCT_INSTRUMENT_COMMUTE);
  });

  it("22. Anchor remap succeeds through known lineage", () => {
    const remap = remapAnchorId({
      graph: lineageWithSuccessor("old", "new"),
      sourceAnchorId: "old",
    });
    expect(remap.ok).toBe(true);
    expect(remap.targetAnchorId).toBe("new");
  });

  it("23. Anchor lineage graph fingerprint is deterministic", () => {
    const graph = lineageWithSuccessor("x", "y");
    expect(anchorLineageGraphFingerprint(graph)).toBe(
      anchorLineageGraphFingerprint(graph)
    );
  });

  it("24. Manual resolution kinds include all required strategies", () => {
    expect(MANUAL_MERGE_RESOLUTION_KINDS).toEqual(
      expect.arrayContaining([
        "chooseHead",
        "chooseIncoming",
        "chooseExplicitReplacement",
        "remapAnchor",
        "dropIncoming",
        "abortMerge",
      ])
    );
  });

  it("25. Manual resolution carries expected version and head fingerprint", () => {
    const resolution = createManualMergeResolution({
      kind: "chooseHead",
      conflictId: "conflict:1",
      expectedProjectVersion: 12,
      expectedHeadFingerprint: HEAD_FP,
      actorId: ACTOR_A,
      accountId: "account-a",
    });
    expect(resolution.expectedProjectVersion).toBe(12);
    expect(resolution.expectedHeadFingerprint).toBe(HEAD_FP);
    expect(resolution.resolutionFingerprint).toMatch(/^colmr/);
  });

  it("26. Manual resolution validates deterministic fingerprint", () => {
    const resolution = createManualMergeResolution({
      kind: "dropIncoming",
      conflictId: "conflict:drop",
      expectedProjectVersion: 3,
      expectedHeadFingerprint: HEAD_FP,
      actorId: ACTOR_B,
    });
    expect(() => validateManualMergeResolution(resolution)).not.toThrow();
  });

  it("27. Manual resolution revalidates before apply", () => {
    const resolution = createManualMergeResolution({
      kind: "chooseIncoming",
      conflictId: "conflict:apply",
      expectedProjectVersion: 7,
      expectedHeadFingerprint: HEAD_FP,
      actorId: ACTOR_A,
    });
    expect(() =>
      revalidateManualMergeResolutionBeforeApply({
        resolution,
        projectVersion: 7,
        headFingerprint: HEAD_FP,
        conflictId: "conflict:apply",
      })
    ).not.toThrow();
  });

  it("28. Manual resolution rejects stale head fingerprint", () => {
    const resolution = createManualMergeResolution({
      kind: "chooseIncoming",
      conflictId: "conflict:stale",
      expectedProjectVersion: 7,
      expectedHeadFingerprint: HEAD_FP,
      actorId: ACTOR_A,
    });
    expect(() =>
      revalidateManualMergeResolutionBeforeApply({
        resolution,
        projectVersion: 7,
        headFingerprint: "cols_stale000000001",
        conflictId: "conflict:stale",
      })
    ).toThrow(/head fingerprint/i);
  });

  it("29. chooseExplicitReplacement requires explicit replacement fingerprint", () => {
    expect(() =>
      createManualMergeResolution({
        kind: "chooseExplicitReplacement",
        conflictId: "conflict:explicit",
        expectedProjectVersion: 1,
        expectedHeadFingerprint: HEAD_FP,
        actorId: ACTOR_A,
      })
    ).toThrow(/explicitReplacementFingerprint/i);
  });

  it("30. remapAnchor resolution requires remap target anchor id", () => {
    expect(() =>
      createManualMergeResolution({
        kind: "remapAnchor",
        conflictId: "conflict:remap",
        expectedProjectVersion: 1,
        expectedHeadFingerprint: HEAD_FP,
        actorId: ACTOR_A,
      })
    ).toThrow(/remapTargetAnchorId/i);
  });

  it("31. planStructuralTopologyThreeWayMerge produces validated request and plan", () => {
    const incoming = descriptor({
      layer: "structural",
      scope: "measureInsert",
      mutation: "insert",
      stableEntityId: "measure-new",
      anchorId: "anchor-new",
    });
    const result = planStructuralTopologyThreeWayMerge({
      requestId: "st-request-1",
      planId: "st-plan-1",
      base: { revision: 1, fingerprint: BASE_FP, descriptors: [] },
      head: { revision: 2, fingerprint: HEAD_FP, descriptors: [] },
      incoming,
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_A,
      clientSequence: 3,
      lamport: 4,
      createdAtUnixMs: 1_860_000_000_100,
    });
    expect(() => validateStructuralTopologyThreeWayMergeResult(result)).not.toThrow();
    expect(result.plan.requestId).toBe(result.request.id);
  });

  it("32. Structural topology merge result is immutable", () => {
    const incoming = descriptor({
      layer: "topology",
      scope: "percussionMapping",
      mutation: "update",
      stableEntityId: "perc-1",
      anchorId: "anchor-perc",
    });
    const result = planStructuralTopologyThreeWayMerge({
      requestId: "st-request-2",
      planId: "st-plan-2",
      base: { revision: 1, fingerprint: BASE_FP, descriptors: [] },
      head: { revision: 2, fingerprint: HEAD_FP, descriptors: [] },
      incoming,
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_B,
    });
    expect(structuralTopologyMergeResultIsImmutable(result)).toBe(true);
  });

  it("33. Manual resolution apply updates plan dispositions without score mutation", () => {
    const incoming = descriptor({
      layer: "structural",
      scope: "splitMeasure",
      mutation: "structural",
      stableEntityId: "measure-1",
      anchorId: "anchor-1",
    });
    const headDescriptor = descriptor({
      layer: "structural",
      scope: "measureDelete",
      mutation: "delete",
      stableEntityId: "measure-1",
      anchorId: "anchor-1",
    });
    const merge = planStructuralTopologyThreeWayMerge({
      requestId: "st-request-3",
      planId: "st-plan-3",
      base: { revision: 1, fingerprint: BASE_FP, descriptors: [] },
      head: { revision: 4, fingerprint: HEAD_FP, descriptors: [headDescriptor] },
      incoming,
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_A,
    });
    const conflictId = String(merge.plan.resolutions[0]!.conflictId);
    const resolution = createManualMergeResolution({
      kind: "chooseHead",
      conflictId,
      expectedProjectVersion: 4,
      expectedHeadFingerprint: HEAD_FP,
      actorId: ACTOR_A,
    });
    const updated = applyManualResolutionsToPlan({
      plan: merge.plan,
      request: merge.request,
      resolutions: [resolution],
      projectVersion: 4,
      headFingerprint: HEAD_FP,
    });
    expect(updated.resolutions[0]?.disposition).toBe("keepHead");
    expect(updated.planFingerprint).not.toBe(merge.plan.planFingerprint);
  });

  it("34. abortMerge manual resolution maps to reject disposition", () => {
    const incoming = descriptor({
      layer: "topology",
      scope: "cueAnchor",
      mutation: "update",
      stableEntityId: "cue-1",
      anchorId: "anchor-cue",
      overrides: { relationEndpointId: "missing" },
    });
    const merge = planStructuralTopologyThreeWayMerge({
      requestId: "st-request-4",
      planId: "st-plan-4",
      base: { revision: 1, fingerprint: BASE_FP, descriptors: [] },
      head: { revision: 5, fingerprint: HEAD_FP, descriptors: [] },
      incoming,
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_B,
      deletedAnchorIds: new Set(["missing"]),
    });
    const conflictId = String(merge.plan.resolutions[0]!.conflictId);
    const resolution = createManualMergeResolution({
      kind: "abortMerge",
      conflictId,
      expectedProjectVersion: 5,
      expectedHeadFingerprint: HEAD_FP,
      actorId: ACTOR_B,
    });
    const updated = applyManualResolutionsToPlan({
      plan: merge.plan,
      request: merge.request,
      resolutions: [resolution],
      projectVersion: 5,
      headFingerprint: HEAD_FP,
    });
    expect(updated.resolutions[0]?.disposition).toBe("reject");
  });

  it("35. Topology known lineage remap transforms incoming anchor", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "instrumentAdd",
        mutation: "insert",
        stableEntityId: "inst-new",
        anchorId: "anchor-target",
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "instrumentAdd",
        mutation: "insert",
        stableEntityId: "inst-old",
        anchorId: "anchor-source",
      }),
      lineage: lineageWithSuccessor("anchor-source", "anchor-target"),
    });
    expect(result.ruleId).toBe(TOPOLOGY_MERGE_RULE_IDS.KNOWN_LINEAGE_REMAP);
  });

  it("36. Independent topology metadata on same anchor commutes", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "partDefinition",
        mutation: "update",
        stableEntityId: "part-1",
        anchorId: "anchor-shared",
        overrides: { valueFingerprint: "part:name" },
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "cueAnchor",
        mutation: "update",
        stableEntityId: "cue-1",
        anchorId: "anchor-shared",
        overrides: { valueFingerprint: "cue:violin" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(TOPOLOGY_MERGE_RULE_IDS.INDEPENDENT_METADATA);
  });

  it("37. Structural overlap on same entity requires manual review", () => {
    const result = evaluateStructuralMerge({
      head: descriptor({
        layer: "structural",
        scope: "splitMeasure",
        mutation: "structural",
        stableEntityId: "measure-1",
        anchorId: "anchor-1",
        overrides: { valueFingerprint: "split:a" },
      }),
      incoming: descriptor({
        layer: "structural",
        scope: "splitMeasure",
        mutation: "structural",
        stableEntityId: "measure-1",
        anchorId: "anchor-1",
        overrides: { valueFingerprint: "split:b" },
      }),
      lineage: EMPTY_LINEAGE,
    });
    expect(result.ruleId).toBe(STRUCTURAL_MERGE_RULE_IDS.OVERLAP_MANUAL);
    expect(result.requiresManual).toBe(true);
  });

  it("38. Topology missing cue endpoint requires manual review", () => {
    const result = evaluateTopologyMerge({
      head: descriptor({
        layer: "topology",
        scope: "instrumentRemove",
        mutation: "delete",
        stableEntityId: "inst-1",
        anchorId: "anchor-inst",
      }),
      incoming: descriptor({
        layer: "topology",
        scope: "cueAnchor",
        mutation: "update",
        stableEntityId: "cue-1",
        anchorId: "anchor-cue",
        overrides: { relationEndpointId: "anchor-inst" },
      }),
      lineage: EMPTY_LINEAGE,
      deletedAnchorIds: new Set(["anchor-inst"]),
    });
    expect(result.ruleId).toBe(
      TOPOLOGY_MERGE_RULE_IDS.MISSING_CUE_ENDPOINT_MANUAL
    );
  });

  it("39. Phase 12.3 module files exist and avoid direct score mutation imports", () => {
    const dir = path.resolve(process.cwd(), "src/lib/collaboration/semanticMerge");
    for (const file of [
      "structuralMerge.ts",
      "topologyMerge.ts",
      "anchorRemap.ts",
      "manualResolution.ts",
    ]) {
      const source = readFileSync(path.join(dir, file), "utf8");
      expect(source).not.toMatch(/mutateScore|applyScoreCommand|commandBus/);
    }
  });

  it("40. Structural topology descriptors are deep-frozen", () => {
    const frozen = descriptor({
      layer: "structural",
      scope: "tempoAnchor",
      mutation: "update",
      stableEntityId: "tempo-1",
      anchorId: "anchor-tempo",
    });
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.measureIds)).toBe(true);
  });

  it("41. Manual resolution actor attribution is preserved", () => {
    const resolution = createManualMergeResolution({
      kind: "remapAnchor",
      conflictId: "conflict:actor",
      expectedProjectVersion: 2,
      expectedHeadFingerprint: HEAD_FP,
      actorId: ACTOR_B,
      accountId: "acct-99",
      remapTargetAnchorId: "anchor-remapped",
    });
    expect(resolution.actorId).toBe(ACTOR_B);
    expect(resolution.accountId).toBe("acct-99");
  });

  it("42. Conflict ids are branded in structural topology merge plans", () => {
    const incoming = descriptor({
      layer: "structural",
      scope: "measureInsert",
      mutation: "insert",
      stableEntityId: "measure-x",
      anchorId: "anchor-x",
    });
    const result = planStructuralTopologyThreeWayMerge({
      requestId: "st-request-5",
      planId: "st-plan-5",
      base: { revision: 1, fingerprint: BASE_FP, descriptors: [] },
      head: { revision: 2, fingerprint: HEAD_FP, descriptors: [] },
      incoming,
      lineage: EMPTY_LINEAGE,
      actorId: ACTOR_A,
    });
    const conflictId = result.plan.resolutions[0]!.conflictId;
    expect(String(asSemanticMergeConflictId(String(conflictId)))).toBe(
      String(conflictId)
    );
  });
});
