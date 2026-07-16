/**
 * Phase 3F.1 — Canonical structural command model contracts.
 * No measure insert/delete/split/join execution. No UI wiring.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createSequentialEditingIdFactory } from "@/lib/editing/commandBus";
import { asMeasureId } from "@/types/orchestralScore";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  STRUCTURAL_DIAGNOSTIC_CODES,
  createEmptyStructuralEditPlan,
  createStructuralMeasureIdFactory,
  normalizeStructuralEditChangeSet,
  normalizeStructuralEditPlan,
  resolveMeasureDuration,
  snapshotMeasureTopology,
  toEditChangeSet,
  validateMeasureTopology,
  validateStructuralInsertionPoint,
  validateStructuralMeasureTarget,
  validateStructuralTimelineRemap,
  type MeasureTopologySnapshot,
} from "@/lib/structuralEditing";

const MODULE_ROOT = join(process.cwd(), "src/lib/structuralEditing");

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

function sampleTopology(): MeasureTopologySnapshot {
  return snapshotMeasureTopology([
    {
      measureId: asMeasureId("m-a"),
      order: 0,
      implicit: false,
      timeSignature: { numerator: 4, denominator: 4 },
    },
    {
      measureId: asMeasureId("m-b"),
      order: 1,
      implicit: false,
      timeSignature: { numerator: 3, denominator: 4 },
    },
    {
      measureId: asMeasureId("m-c"),
      order: 2,
      implicit: false,
      timeSignature: { numerator: 6, denominator: 8 },
    },
  ]);
}

describe("Phase 3F.1 canonical structural command model", () => {
  it("1. Stable measure identity independent from index", () => {
    const topology = sampleTopology();
    const byId = topology.measures.find((m) => String(m.measureId) === "m-b");
    expect(byId?.order).toBe(1);
    // Reordering order must not change identity.
    const reordered = snapshotMeasureTopology([
      { ...topology.measures[1]!, order: 0 },
      { ...topology.measures[0]!, order: 1 },
      { ...topology.measures[2]!, order: 2 },
    ]);
    expect(reordered.measures[0]?.measureId).toBe(asMeasureId("m-b"));
    expect(String(reordered.measures[0]?.measureId)).not.toBe("0");
  });

  it("2. Measure duration from 4/4", () => {
    const result = resolveMeasureDuration({
      spec: { type: "meter", numerator: 4, denominator: 4 },
    });
    expect(result.ok).toBe(true);
    expect(result.duration).toEqual(normalizeRational({ numerator: 4, denominator: 4 }));
  });

  it("3. Measure duration from 3/4", () => {
    const result = resolveMeasureDuration({
      spec: { type: "meter", numerator: 3, denominator: 4 },
    });
    expect(result.ok).toBe(true);
    expect(result.duration).toEqual(normalizeRational({ numerator: 3, denominator: 4 }));
  });

  it("4. Measure duration from 6/8", () => {
    const result = resolveMeasureDuration({
      spec: { type: "meter", numerator: 6, denominator: 8 },
    });
    expect(result.ok).toBe(true);
    expect(result.duration).toEqual(normalizeRational({ numerator: 6, denominator: 8 }));
  });

  it("5. Explicit pickup duration", () => {
    const result = resolveMeasureDuration({
      spec: {
        type: "explicit",
        duration: { numerator: 1, denominator: 4 },
        pickup: true,
      },
    });
    expect(result.ok).toBe(true);
    expect(result.pickup).toBe(true);
    expect(result.duration).toEqual(
      normalizeRational({ numerator: 1, denominator: 4 })
    );
  });

  it("6. Valid measure topology", () => {
    const result = validateMeasureTopology(sampleTopology());
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
  });

  it("7. Duplicate measure ID rejection", () => {
    const dup = snapshotMeasureTopology([
      {
        measureId: asMeasureId("m-dup"),
        order: 0,
        implicit: false,
      },
      {
        measureId: asMeasureId("m-dup"),
        order: 1,
        implicit: false,
      },
    ]);
    const result = validateMeasureTopology(dup);
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_ID_DUPLICATE
      )
    ).toBe(true);
  });

  it("8. Invalid duration rejection", () => {
    const zero = resolveMeasureDuration({
      spec: {
        type: "explicit",
        duration: { numerator: 0, denominator: 1 },
        pickup: false,
      },
    });
    expect(zero.ok).toBe(false);
    expect(
      zero.diagnostics.some(
        (d) => d.code === STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_DURATION_INVALID
      )
    ).toBe(true);

    const badMeter = resolveMeasureDuration({
      spec: { type: "meter", numerator: 0, denominator: 4 },
    });
    expect(badMeter.ok).toBe(false);
    expect(
      badMeter.diagnostics.some(
        (d) => d.code === STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_METER_INVALID
      )
    ).toBe(true);
  });

  it("9. Valid insertion point", () => {
    const topology = sampleTopology();
    expect(
      validateStructuralInsertionPoint({ position: "start" }, topology).ok
    ).toBe(true);
    expect(
      validateStructuralInsertionPoint({ position: "end" }, topology).ok
    ).toBe(true);
    expect(
      validateStructuralInsertionPoint(
        { position: "before", measureId: asMeasureId("m-b") },
        topology
      ).ok
    ).toBe(true);
    expect(
      validateStructuralInsertionPoint(
        { position: "after", measureId: asMeasureId("m-c") },
        topology
      ).ok
    ).toBe(true);
  });

  it("10. Missing target rejection", () => {
    const topology = sampleTopology();
    const target = validateStructuralMeasureTarget(
      { measureId: asMeasureId("missing") },
      topology
    );
    expect(target.ok).toBe(false);
    expect(
      target.diagnostics.some(
        (d) =>
          d.code === STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_NOT_FOUND
      )
    ).toBe(true);

    const insert = validateStructuralInsertionPoint(
      { position: "before", measureId: asMeasureId("missing") },
      topology
    );
    expect(insert.ok).toBe(false);
    expect(
      insert.diagnostics.some(
        (d) =>
          d.code ===
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_INSERTION_POINT_INVALID
      )
    ).toBe(true);
  });

  it("11. Deterministic empty structural plan", () => {
    const a = createEmptyStructuralEditPlan("insertMeasure");
    const b = createEmptyStructuralEditPlan("insertMeasure");
    expect(a).toEqual(b);
    expect(a.structuralChange).toBe(true);
    expect(a.createdMeasureIds).toEqual([]);
    expect(a.removedMeasureIds).toEqual([]);
    expect(a.timelineRemap).toEqual([]);
  });

  it("12. Structural ChangeSet normalization", () => {
    const cs = normalizeStructuralEditChangeSet({
      createdMeasureIds: [asMeasureId("m-new"), asMeasureId("m-new")],
      removedMeasureIds: [asMeasureId("m-old")],
      meterTopologyChanged: true,
    });
    expect(cs.structuralChange).toBe(true);
    expect(cs.createdMeasureIds).toEqual([asMeasureId("m-new")]);
    expect(cs.timelineTopologyChanged).toBe(true);
    expect(cs.systemTopologyInvalidationRequired).toBe(true);
    const edit = toEditChangeSet(cs);
    expect(edit.structuralChange).toBe(true);
    expect(edit.measureIds).toContain(asMeasureId("m-new"));
    expect(edit.measureIds).toContain(asMeasureId("m-old"));
  });

  it("13. Timeline remap serialization", () => {
    const entry = freezeDeep({
      entityType: "note",
      entityId: "n1",
      sourceMeasureId: asMeasureId("m-a"),
      sourcePosition: { numerator: 0, denominator: 1 },
      destinationMeasureId: asMeasureId("m-b"),
      destinationPosition: { numerator: 1, denominator: 4 },
      action: "move" as const,
    });
    const json = JSON.stringify(entry);
    const parsed = JSON.parse(json);
    expect(validateStructuralTimelineRemap([parsed]).ok).toBe(true);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(parsed);
  });

  it("14. No DOM/store/VexFlow dependencies", () => {
    const files = readdirSync(MODULE_ROOT).filter(
      (f) => f.endsWith(".ts") && !f.startsWith("__")
    );
    for (const file of files) {
      const src = readFileSync(join(MODULE_ROOT, file), "utf8");
      expect(src).not.toMatch(/from ["']react["']/);
      expect(src).not.toMatch(/from ["']zustand["']/);
      expect(src).not.toMatch(/from ["']@?\/?.*vexflow/i);
      expect(src).not.toMatch(/document\.createElement/);
      expect(src).not.toMatch(/getBoundingClientRect/);
      expect(src).not.toMatch(/Date\.now\(/);
      expect(src).not.toMatch(/Math\.random\(/);
      expect(src).not.toMatch(/crypto\.randomUUID/);
    }
  });

  it("15. Input immutability", () => {
    const measures = [
      {
        measureId: asMeasureId("m-x"),
        order: 0,
        implicit: false,
      },
    ];
    freezeDeep(measures);
    const snap = snapshotMeasureTopology(measures);
    expect(() => {
      (snap.measures as unknown as { order: number }[])[0]!.order = 99;
    }).toThrow();
    const planInput = freezeDeep({
      kind: "deleteMeasure" as const,
      affectedMeasureIds: [asMeasureId("m-x")],
      removedMeasureIds: [asMeasureId("m-x")],
      measureIdMap: { "m-x": null },
    });
    const normalized = normalizeStructuralEditPlan(planInput);
    expect(normalized.ok).toBe(true);
    expect(Object.isFrozen(normalized.plan)).toBe(true);
  });

  it("16. Deterministic ID factory usage", () => {
    const factoryA = createStructuralMeasureIdFactory(
      createSequentialEditingIdFactory({ prefix: "struct", start: 1 })
    );
    const factoryB = createStructuralMeasureIdFactory(
      createSequentialEditingIdFactory({ prefix: "struct", start: 1 })
    );
    expect(factoryA.nextMeasureId()).toBe(factoryB.nextMeasureId());
    expect(factoryA.nextMeasureId()).toBe(factoryB.nextMeasureId());
    expect(String(factoryA.nextMeasureId())).toMatch(/^m-struct-/);
  });
});
