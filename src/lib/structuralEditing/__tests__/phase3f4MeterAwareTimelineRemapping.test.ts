/**
 * Phase 3F.4 — Time-signature-aware timeline remapping (pure).
 * No split/join. No state mutation. No React UI.
 */
import { describe, expect, it } from "vitest";
import { asMeasureId } from "@/types/orchestralScore";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { TimeSignature } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import {
  TIMELINE_DIAGNOSTIC_CODES,
  addDurationAcrossMeasures,
  buildTimelineDurationTopology,
  convertAbsoluteRationalToGlobalPosition,
  convertGlobalPositionToAbsoluteRational,
  isCanonicalExactRational,
  measureDistance,
  resolveDestinationFromRelativeOffset,
  shiftAnchorAcrossTopology,
  subtractDurationAcrossMeasures,
  validateEntityFitsMeasure,
  type GlobalRationalPosition,
  type TimelineDurationTopology,
} from "@/lib/structuralEditing";

const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const M2 = asMeasureId("m-2");

function r(numerator: number, denominator: number) {
  return normalizeRational({ numerator, denominator });
}

function pos(measureId: typeof M0 | typeof M1 | typeof M2, numerator: number, denominator: number): GlobalRationalPosition {
  return {
    measureId,
    position: r(numerator, denominator),
  };
}

function meterMap(
  entries: Array<[typeof M0 | typeof M1 | typeof M2, TimeSignature]>
): Map<typeof M0, TimeSignature> {
  const map = new Map<typeof M0, TimeSignature>();
  for (const [id, ts] of entries) map.set(id, ts);
  return map;
}

function topologyFrom(
  meters: Array<{ id: typeof M0 | typeof M1 | typeof M2; order: number; ts: TimeSignature; pickup?: ReturnType<typeof r> }>
): TimelineDurationTopology {
  const timeline: ScoreTimeline = {
    measures: meters.map((m) => ({
      id: m.id,
      order: m.order,
      implicit: m.pickup !== undefined,
      timeSignature: m.ts,
    })),
  };
  const map = meterMap(meters.map((m) => [m.id, m.ts]));
  const pickups = new Map(
    meters
      .filter((m) => m.pickup)
      .map((m) => [m.id, m.pickup!] as const)
  );
  const built = buildTimelineDurationTopology({
    timeline,
    meterMap: map,
    pickupDurations: pickups.size > 0 ? pickups : undefined,
  });
  expect(built.ok).toBe(true);
  return built.topology!;
}

function expectExact(rational: { numerator: number; denominator: number }) {
  expect(Number.isInteger(rational.numerator)).toBe(true);
  expect(Number.isInteger(rational.denominator)).toBe(true);
  expect(isCanonicalExactRational(rational)).toBe(true);
}

describe("Phase 3F.4 meter-aware rational remapping", () => {
  it("1. Add within 4/4", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    const result = addDurationAcrossMeasures(
      pos(M0, 1, 4),
      r(1, 4),
      topology,
      "reject"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M0,
      position: r(1, 2),
    });
    expectExact(result.position!.position);
  });

  it("2. Cross 4/4 boundary", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    const result = addDurationAcrossMeasures(
      pos(M0, 3, 4),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M1,
      position: r(1, 4),
    });
  });

  it("3. Cross 3/4 → 4/4", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 3, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    // Start at beat 2 of 3/4 (offset 2/4), add 1/2 → spill 1/4 into 4/4.
    const result = addDurationAcrossMeasures(
      pos(M0, 1, 2),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M1,
      position: r(1, 4),
    });
  });

  it("4. Cross 4/4 → 6/8", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 6, denominator: 8 } },
    ]);
    const result = addDurationAcrossMeasures(
      pos(M0, 3, 4),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M1,
      position: r(1, 4),
    });
    // 6/8 measure duration is exactly 3/4.
    expect(topology.measures[1]!.duration).toEqual(r(3, 4));
  });

  it("5. Cross 6/8 → 3/4", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 6, denominator: 8 } },
      { id: M1, order: 1, ts: { numerator: 3, denominator: 4 } },
    ]);
    // 6/8 duration 3/4; start at 1/2, add 1/2 → spill 1/4 into 3/4.
    const result = addDurationAcrossMeasures(
      pos(M0, 1, 2),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M1,
      position: r(1, 4),
    });
  });

  it("6. 5/4 measure", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 5, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    expect(topology.measures[0]!.duration).toEqual(r(5, 4));
    const result = addDurationAcrossMeasures(
      pos(M0, 1, 1),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M1,
      position: r(1, 4),
    });
  });

  it("7. 9/8 measure", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 9, denominator: 8 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    expect(topology.measures[0]!.duration).toEqual(r(9, 8));
    const result = addDurationAcrossMeasures(
      pos(M0, 1, 1),
      r(1, 4),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position!.measureId).toBe(M1);
    expect(result.position!.position).toEqual(r(1, 8));
  });

  it("8. 12/8 measure", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 12, denominator: 8 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    expect(topology.measures[0]!.duration).toEqual(r(3, 2));
    const result = addDurationAcrossMeasures(
      pos(M0, 5, 4),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M1,
      position: r(1, 4),
    });
  });

  it("9. 2/2 measure", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 2, denominator: 2 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    expect(topology.measures[0]!.duration).toEqual(r(1, 1));
    const result = addDurationAcrossMeasures(
      pos(M0, 3, 4),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M1,
      position: r(1, 4),
    });
  });

  it("10. Pickup measure", () => {
    const topology = topologyFrom([
      {
        id: M0,
        order: 0,
        ts: { numerator: 4, denominator: 4 },
        pickup: r(1, 4),
      },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    expect(topology.measures[0]!.duration).toEqual(r(1, 4));
    expect(topology.measures[0]!.pickup).toBe(true);
    const result = addDurationAcrossMeasures(
      pos(M0, 0, 1),
      r(1, 4),
      topology,
      "continueAcrossMeasures"
    );
    // Exactly at pickup end → downbeat of next.
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M1,
      position: r(0, 1),
    });
  });

  it("11. Negative subtraction", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    const result = subtractDurationAcrossMeasures(
      pos(M1, 1, 4),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M0,
      position: r(3, 4),
    });
  });

  it("12. Beginning-of-score rejection", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
    ]);
    const result = subtractDurationAcrossMeasures(
      pos(M0, 1, 4),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === TIMELINE_DIAGNOSTIC_CODES.TIMELINE_DESTINATION_OUT_OF_RANGE
      )
    ).toBe(true);
  });

  it("13. End-of-score rejection", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
    ]);
    const result = addDurationAcrossMeasures(
      pos(M0, 3, 4),
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === TIMELINE_DIAGNOSTIC_CODES.TIMELINE_DESTINATION_OUT_OF_RANGE
      )
    ).toBe(true);
  });

  it("14. Exact Rational preservation", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 6, denominator: 8 } },
      { id: M1, order: 1, ts: { numerator: 3, denominator: 4 } },
    ]);
    const result = addDurationAcrossMeasures(
      pos(M0, 1, 8),
      r(5, 8),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    // 1/8 + 5/8 = 6/8 = 3/4 = exact bar length → next downbeat.
    expect(result.position).toEqual({
      measureId: M1,
      position: r(0, 1),
    });
    expectExact(result.position!.position);
  });

  it("15. Round-trip global ↔ absolute conversion", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 3, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 6, denominator: 8 } },
      { id: M2, order: 2, ts: { numerator: 4, denominator: 4 } },
    ]);
    const original = pos(M1, 1, 8);
    const abs = convertGlobalPositionToAbsoluteRational(original, topology);
    expect(abs.ok).toBe(true);
    // 3/4 + 1/8 = 7/8
    expect(abs.absolute!.absolute).toEqual(r(7, 8));
    const back = convertAbsoluteRationalToGlobalPosition(
      abs.absolute!,
      topology
    );
    expect(back.ok).toBe(true);
    expect(back.position).toEqual(original);
  });

  it("16. Note duration fit validation", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
    ]);
    const fits = validateEntityFitsMeasure(pos(M0, 1, 2), r(1, 2), topology);
    expect(fits.ok).toBe(true);
    expect(fits.fitsInMeasure).toBe(true);

    const overflow = validateEntityFitsMeasure(
      pos(M0, 3, 4),
      r(1, 2),
      topology
    );
    expect(overflow.ok).toBe(false);
    expect(overflow.fitsInMeasure).toBe(false);
    expect(overflow.overflow).toEqual(r(1, 4));
    expect(
      overflow.diagnostics.some(
        (d) =>
          d.code === TIMELINE_DIAGNOSTIC_CODES.TIMELINE_ENTITY_DOES_NOT_FIT
      )
    ).toBe(true);
  });

  it("17. Staff anchor shifting", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 3, denominator: 4 } },
    ]);
    const result = shiftAnchorAcrossTopology(
      { measureId: M0, position: r(3, 4) },
      r(1, 4),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({
      measureId: M1,
      position: r(0, 1),
    });
  });

  it("18. Span endpoint shifting", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
      { id: M2, order: 2, ts: { numerator: 4, denominator: 4 } },
    ]);
    const start = shiftAnchorAcrossTopology(
      pos(M0, 0, 1),
      r(1, 1),
      topology,
      "continueAcrossMeasures"
    );
    const end = shiftAnchorAcrossTopology(
      pos(M1, 0, 1),
      r(1, 1),
      topology,
      "continueAcrossMeasures"
    );
    expect(start.ok).toBe(true);
    expect(end.ok).toBe(true);
    expect(start.position!.measureId).toBe(M1);
    expect(end.position!.measureId).toBe(M2);
    const distance = measureDistance(start.position!, end.position!, topology);
    expect(distance.ok).toBe(true);
    expect(distance.distance).toEqual(r(1, 1));
  });

  it("19. No float usage in canonical result", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 9, denominator: 8 } },
      { id: M1, order: 1, ts: { numerator: 12, denominator: 8 } },
    ]);
    const result = resolveDestinationFromRelativeOffset(
      pos(M0, 3, 8),
      r(7, 8),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expectExact(result.position!.position);
    const abs = convertGlobalPositionToAbsoluteRational(
      result.position!,
      topology
    );
    expectExact(abs.absolute!.absolute);
    // Reject float-like rationals.
    const bad = addDurationAcrossMeasures(
      pos(M0, 0, 1),
      { numerator: 0.5 as unknown as number, denominator: 1 },
      topology,
      "reject"
    );
    expect(bad.ok).toBe(false);
    expect(
      bad.diagnostics.some(
        (d) => d.code === TIMELINE_DIAGNOSTIC_CODES.TIMELINE_ROUNDING_FORBIDDEN
      )
    ).toBe(true);
  });

  it("20. Input immutability", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    const start = Object.freeze({
      measureId: M0,
      position: Object.freeze(r(1, 4)),
    });
    const delta = Object.freeze(r(1, 2));
    const beforeTopo = JSON.stringify(topology);
    const beforeStart = JSON.stringify(start);
    const beforeDelta = JSON.stringify(delta);
    const result = addDurationAcrossMeasures(
      start,
      delta,
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(JSON.stringify(topology)).toBe(beforeTopo);
    expect(JSON.stringify(start)).toBe(beforeStart);
    expect(JSON.stringify(delta)).toBe(beforeDelta);
  });
});
