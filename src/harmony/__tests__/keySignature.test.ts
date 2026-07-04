import { describe, expect, it } from "vitest";
import { CircleOfFifthsEngine, KeySignatureEngine } from "@/harmony";

describe("Phase H5 — KeySignatureEngine", () => {
  const ks = new KeySignatureEngine();

  describe("signatureCount — major", () => {
    it.each([
      ["C", 0],
      ["G", 1],
      ["D", 2],
      ["A", 3],
      ["E", 4],
      ["B", 5],
      ["F#", 6],
      ["F", -1],
      ["Bb", -2],
      ["Eb", -3],
      ["Ab", -4],
      ["Db", -5],
      ["Gb", -6],
    ] as const)("%s → %i", (key, count) => {
      expect(ks.signatureCount(key)).toBe(count);
    });
  });

  describe("signatureCount — minor (natural / relative)", () => {
    it.each([
      ["Am", 0],
      ["Em", 1],
      ["Bm", 2],
      ["F#m", 3],
      ["C#m", 4],
      ["G#m", 5],
      ["D#m", 6],
      ["Dm", -1],
      ["Gm", -2],
      ["Cm", -3],
      ["Fm", -4],
      ["Bbm", -5],
      ["Ebm", -6],
    ] as const)("%s → %i", (key, count) => {
      expect(ks.signatureCount(key)).toBe(count);
    });
  });

  describe("accidentals — thứ tự chuẩn", () => {
    it("G major — F#", () => {
      expect(ks.accidentals("G")).toEqual(["F#"]);
    });

    it("D major — F#, C#", () => {
      expect(ks.accidentals("D")).toEqual(["F#", "C#"]);
    });

    it("F major — Bb", () => {
      expect(ks.accidentals("F")).toEqual(["Bb"]);
    });

    it("Eb major — Bb, Eb, Ab", () => {
      expect(ks.accidentals("Eb")).toEqual(["Bb", "Eb", "Ab"]);
    });

    it("C major — không accidental", () => {
      expect(ks.accidentals("C")).toEqual([]);
    });
  });

  describe("getSignature — metadata", () => {
    it("C major — kind none, label Vi", () => {
      const sig = ks.getSignature("C");
      expect(sig.kind).toBe("none");
      expect(sig.signatureCount).toBe(0);
      expect(sig.labelVi).toContain("Đô");
      expect(sig.labelVi).toContain("trưởng");
      expect(sig.labelVi).toContain("không dấu");
    });

    it("Am minor — cùng hóa biểu C", () => {
      expect(ks.compare("C", "Am").sameSignature).toBe(true);
    });

    it("vexFlowKey giữ format store", () => {
      expect(ks.toVexFlowKey("Bb")).toBe("Bb");
      expect(ks.toVexFlowKey("F#m")).toBe("F#m");
    });
  });

  describe("keysWithSameSignature", () => {
    it("G major và Em minor", () => {
      const keys = ks.keysWithSameSignature("G");
      expect(keys).toContain("G");
      expect(keys).toContain("Em");
    });

    it("F major và Dm minor", () => {
      const keys = ks.keysWithSameSignature("F");
      expect(keys).toContain("F");
      expect(keys).toContain("Dm");
    });
  });

  describe("relativeWithSameSignature", () => {
    it("C → Am", () => {
      expect(ks.relativeWithSameSignature("C")).toBe("Am");
    });

    it("Em → G", () => {
      expect(ks.relativeWithSameSignature("Em")).toBe("G");
    });
  });

  describe("diatonicStatus", () => {
    it("F# diatonic trong G major", () => {
      const status = ks.diatonicStatus(6, "G");
      expect(status.isDiatonic).toBe(true);
      expect(status.alteration).toBe(1);
      expect(status.spelling).toBe("F#");
    });

    it("F không diatonic trong G major", () => {
      expect(ks.isDiatonic(5, "G")).toBe(false);
    });

    it("Bb diatonic trong F major", () => {
      const status = ks.diatonicStatus(10, "F");
      expect(status.isDiatonic).toBe(true);
      expect(status.alteration).toBe(-1);
    });

    it("C diatonic trong C major", () => {
      expect(ks.isDiatonic(0, "C")).toBe(true);
      expect(ks.alteration(0, "C")).toBe(0);
    });
  });

  describe("compare", () => {
    it("C và G khác hóa biểu", () => {
      expect(ks.compare("C", "G").sameSignature).toBe(false);
    });

    it("D và Bm cùng hóa biểu (2 thăng)", () => {
      expect(ks.compare("D", "Bm").sameSignature).toBe(true);
    });
  });

  describe("allSignatures", () => {
    it("12 hóa biểu major đại diện", () => {
      const all = ks.allSignatures();
      expect(all).toHaveLength(12);
      const counts = new Set(all.map((s) => s.signatureCount));
      expect(counts.size).toBeGreaterThanOrEqual(7);
    });
  });

  describe("toán học — thứ tự thăng/giáng", () => {
    it("6 thăng = F# C# G# D# A# E#", () => {
      expect(ks.accidentals("F#")).toEqual([
        "F#",
        "C#",
        "G#",
        "D#",
        "A#",
        "E#",
      ]);
    });

    it("6 giáng = Bb Eb Ab Db Gb Cb", () => {
      expect(ks.accidentals("Gb")).toEqual([
        "Bb",
        "Eb",
        "Ab",
        "Db",
        "Gb",
        "Cb",
      ]);
    });

    it("mọi key trưởng/thứ có signature hợp lệ −6…+6", () => {
      const cof = new CircleOfFifthsEngine();
      for (const key of [...cof.allMajorKeys(), ...cof.allMinorKeys()]) {
        const count = ks.signatureCount(key);
        expect(count).toBeGreaterThanOrEqual(-6);
        expect(count).toBeLessThanOrEqual(6);
      }
    });
  });
});
