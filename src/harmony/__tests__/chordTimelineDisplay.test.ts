import { describe, expect, it } from "vitest";
import { formatChordSubLabel, buildChordTimelineCardMeta, detectMeasureCadence } from "@/lib/chordTimelineDisplay";

describe("chordTimelineDisplay", () => {
  it("formats roman numerals in C major", () => {
    expect(formatChordSubLabel("C", "C", "roman")).toBe("I");
    expect(formatChordSubLabel("F", "C", "roman")).toBe("IV");
    expect(formatChordSubLabel("G", "C", "roman")).toBe("V");
  });

  it("formats functional harmony as T / PD / D", () => {
    expect(formatChordSubLabel("C", "C", "functional")).toBe("T");
    expect(formatChordSubLabel("G", "C", "functional")).toBe("D");
    expect(formatChordSubLabel("F", "C", "functional")).toBe("PD");
  });

  it("keeps jazz symbols as chord names", () => {
    expect(formatChordSubLabel("Cmaj7", "C", "jazz")).toBe("Cmaj7");
  });

  it("detects PAC cadence between V and I", () => {
    expect(detectMeasureCadence(1, "G", "C", "C")).toBe("PAC");
  });

  it("builds card meta with measure, function, and cadence", () => {
    const meta = buildChordTimelineCardMeta(1, "C", "G", "C", "roman");
    expect(meta.measureLabel).toBe("m2");
    expect(meta.subLabel).toBe("I");
    expect(meta.functionCode).toBe("T");
    expect(meta.cadence).toBe("PAC");
    expect(meta.tooltip).toContain("m2");
    expect(meta.tooltip).toContain("PAC");
  });
});
