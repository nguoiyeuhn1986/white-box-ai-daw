import { describe, expect, it } from "vitest";
import {
  normalizeRational,
  compareRational,
  addRational,
} from "@/lib/orchestralScore/position/rational";
import { measureDurationFromTimeSignature } from "@/lib/orchestralScore/position/measureDuration";
import { normalizeScorePosition } from "@/lib/orchestralScore/position/normalizeScorePosition";
import { rationalOffsetToTicks } from "@/lib/orchestralScore/position/rationalOffsetToTicks";
import { tupletNoteDuration, tupletDurationToTicks } from "@/lib/orchestralScore/position/tupletDuration";
import {
  rationalizeLegacyBeat,
  rationalizeWholeNoteValue,
} from "@/lib/orchestralScore/position/rationalizeLegacyBeat";
import {
  RATIONALIZE_EPSILON_LEGACY_BEATS,
  RATIONALIZE_EPSILON_WHOLE,
} from "@/types/rationalization";
import { asMeasureId } from "@/types/orchestralScore";
import { buildMigrationTimeline } from "@/lib/orchestralScore/timeline/buildTimeline";
import { asProjectId } from "@/types/orchestralScore";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";

const projectId = asProjectId("test-project");

function meterMap44(count: number): EffectiveMeterMap {
  const timeline = buildMigrationTimeline(projectId, count);
  const map: EffectiveMeterMap = new Map();
  for (const m of timeline.measures) {
    map.set(m.id, { numerator: 4, denominator: 4 });
  }
  return map;
}

describe("rational utilities", () => {
  it("normalizes 2/4 to 1/2", () => {
    expect(normalizeRational({ numerator: 2, denominator: 4 })).toEqual({
      numerator: 1,
      denominator: 2,
    });
  });

  it("compares offset fractions", () => {
    expect(
      compareRational({ numerator: 1, denominator: 4 }, { numerator: 3, denominator: 8 })
    ).toBe(-1);
  });

  it("adds rationals", () => {
    expect(addRational({ numerator: 1, denominator: 4 }, { numerator: 1, denominator: 4 })).toEqual({
      numerator: 1,
      denominator: 2,
    });
  });
});

describe("measure duration", () => {
  it("uses time signature directly", () => {
    expect(measureDurationFromTimeSignature({ numerator: 4, denominator: 4 })).toEqual({
      numerator: 1,
      denominator: 1,
    });
    expect(measureDurationFromTimeSignature({ numerator: 6, denominator: 8 })).toEqual({
      numerator: 3,
      denominator: 4,
    });
    expect(measureDurationFromTimeSignature({ numerator: 12, denominator: 8 })).toEqual({
      numerator: 3,
      denominator: 2,
    });
  });
});

describe("position normalization", () => {
  it("carries exact measure end to next measure", () => {
    const timeline = buildMigrationTimeline(projectId, 4);
    const meterMap = meterMap44(4);
    const m0 = timeline.measures[0]!.id;
    const m1 = timeline.measures[1]!.id;
    const result = normalizeScorePosition(
      { measureId: m0, offset: { numerator: 1, denominator: 1 } },
      timeline,
      meterMap
    );
    expect(result).toEqual({ measureId: m1, offset: { numerator: 0, denominator: 1 } });
  });
});

describe("tick conversion", () => {
  it("converts quarter offset without meter denominator multiply", () => {
    expect(rationalOffsetToTicks({ numerator: 1, denominator: 4 })).toEqual({
      exact: true,
      ticks: 480,
    });
  });

  it("converts triplet quarter to 320 ticks", () => {
    const duration = tupletNoteDuration({
      baseDuration: { numerator: 1, denominator: 4 },
      ratio: { actualNotes: 3, normalNotes: 2 },
    });
    expect(duration).toEqual({ numerator: 1, denominator: 6 });
    expect(tupletDurationToTicks({
      baseDuration: { numerator: 1, denominator: 4 },
      ratio: { actualNotes: 3, normalNotes: 2 },
    })).toEqual({ exact: true, ticks: 320 });
  });

  it("flags septuplet as inexact", () => {
    const result = tupletDurationToTicks({
      baseDuration: { numerator: 1, denominator: 4 },
      ratio: { actualNotes: 7, normalNotes: 4 },
    });
    expect(result.exact).toBe(false);
    if (!result.exact) {
      expect(result.warning).toBe("INEXACT_OFFSET");
    }
  });
});

describe("epsilon contract", () => {
  it("defines whole and legacy beat epsilons consistently", () => {
    expect(RATIONALIZE_EPSILON_WHOLE).toBeCloseTo(1 / 7680);
    expect(RATIONALIZE_EPSILON_LEGACY_BEATS).toBeCloseTo(1 / 1920);
    expect(RATIONALIZE_EPSILON_LEGACY_BEATS).toBeCloseTo(
      RATIONALIZE_EPSILON_WHOLE * 4
    );
  });

  it("treats 0.25 beats as exact", () => {
    const result = rationalizeLegacyBeat(0.25);
    expect(result.exact).toBe(true);
    expect(result.value).toEqual({ numerator: 1, denominator: 16 });
  });

  it("quantizes repeating triplet float", () => {
    const result = rationalizeLegacyBeat(0.3333333);
    expect(result.exact).toBe(false);
    if (!result.exact) {
      expect(result.warning).toBe("FLOAT_QUANTIZED");
    }
  });
});

describe("measure id policy", () => {
  it("uses deterministic migration hash", () => {
    const timeline = buildMigrationTimeline(projectId, 3);
    expect(timeline.measures[0]!.legacyOrder).toBe(0);
    expect(timeline.measures[0]!.id).not.toBe(asMeasureId("m0"));
  });
});
