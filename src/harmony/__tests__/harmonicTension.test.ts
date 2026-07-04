import { describe, expect, it } from "vitest";
import { HarmonicTensionEngine } from "@/harmony";

describe("HarmonicTensionEngine", () => {
  const engine = new HarmonicTensionEngine();

  it("analyzes I–IV–V–I with rising tension toward V and release at I", () => {
    const result = engine.analyze({
      key: "C",
      measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
    });

    expect(result.points).toHaveLength(4);
    expect(result.points[0]!.roman).toBe("I");
    expect(result.points[2]!.harmonicTension).toBeGreaterThan(
      result.points[0]!.harmonicTension
    );
    expect(result.points[3]!.release).toBeGreaterThan(50);
    expect(result.cadenceStrength).toBeGreaterThanOrEqual(90);
    expect(result.peakMeasure).toBe(2);
  });

  it("dominant has lower tonal gravity than tonic", () => {
    const result = engine.analyze({
      key: "C",
      measureChords: { 0: "C", 1: "G", 2: "C" },
    });

    const tonic = result.points.find((p) => p.roman === "I");
    const dominant = result.points.find((p) => p.roman.match(/^V/i));
    expect(tonic!.tonalGravity).toBeGreaterThan(dominant!.tonalGravity);
  });

  it("chromatic chord increases instability", () => {
    const diatonic = engine.analyze({
      key: "C",
      measureChords: { 0: "C", 1: "F" },
    });
    const chromatic = engine.analyze({
      key: "C",
      measureChords: { 0: "C", 1: "Db" },
    });

    expect(chromatic.points[1]!.instability).toBeGreaterThan(
      diatonic.points[1]!.instability
    );
  });

  it("recommends climax when tension has headroom before cadence", () => {
    const result = engine.analyze({
      key: "C",
      measureChords: { 0: "C", 1: "F", 2: "Am", 3: "Dm" },
    });

    expect(result.climax.shouldBuildClimax).toBe(true);
    expect(result.climax.climaxReadiness).toBeGreaterThan(50);
    expect(result.climax.recommendedMeasure).not.toBeNull();
  });

  it("suggestClimaxChords inserts ii–V7–I pattern", () => {
    const out = engine.suggestClimaxChords(
      { 0: "C", 1: "F", 2: "G", 3: "C" },
      "C",
      2
    );

    expect(out[1]).toMatch(/Dm/i);
    expect(out[2]).toMatch(/G.*7/i);
    expect(out[3]).toMatch(/^C/i);
  });

  it("empty measureChords returns build guidance", () => {
    const result = engine.analyze({ key: "C", measureChords: {} });
    expect(result.climax.shouldBuildClimax).toBe(true);
    expect(result.guidanceEn).toContain("I–IV–V–I");
  });

  it("detects resolved arc after PAC", () => {
    const result = engine.analyze({
      key: "C",
      measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
    });
    expect(["resolved", "climax_near", "plateau"]).toContain(result.arc);
  });
});
