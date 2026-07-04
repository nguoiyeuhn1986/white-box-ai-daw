import { describe, expect, it } from "vitest";
import { CircleOfFifthsEngine } from "@/harmony/circleOfFifths/CircleOfFifthsEngine";

describe("Phase H4 — CircleOfFifthsEngine", () => {
  const engine = new CircleOfFifthsEngine();

  describe("parseKey / formatKey — 24 key", () => {
    it("có đúng 12 key trưởng và 12 key thứ", () => {
      expect(engine.allMajorKeys()).toHaveLength(12);
      expect(engine.allMinorKeys()).toHaveLength(12);
    });

    it.each([
      ["C", 0, "major"],
      ["G", 7, "major"],
      ["F#", 6, "major"],
      ["Db", 1, "major"],
      ["Bb", 10, "major"],
      ["Am", 9, "minor"],
      ["Em", 4, "minor"],
      ["F#m", 6, "minor"],
      ["Bbm", 10, "minor"],
    ] as const)(
      "parse %s → tonic %i %s",
      (key, tonic, mode) => {
        const parsed = engine.parseKey(key);
        expect(parsed.tonic).toBe(tonic);
        expect(parsed.mode).toBe(mode);
        expect(engine.formatKey(parsed)).toBe(key);
      }
    );

    it("round-trip mọi pitch class major/minor", () => {
      for (let pc = 0; pc < 12; pc++) {
        const major = engine.formatKey({ tonic: pc, mode: "major" });
        const minor = engine.formatKey({ tonic: pc, mode: "minor" });
        expect(engine.parseKey(major).tonic).toBe(pc);
        expect(engine.parseKey(minor).tonic).toBe(pc);
        expect(engine.parseKey(major).mode).toBe("major");
        expect(engine.parseKey(minor).mode).toBe("minor");
      }
    });
  });

  describe("dominant / subdominant", () => {
    it("C → G / F", () => {
      expect(engine.dominant("C")).toBe("G");
      expect(engine.subdominant("C")).toBe("F");
    });

    it("Am → Em / Dm", () => {
      expect(engine.dominant("Am")).toBe("Em");
      expect(engine.subdominant("Am")).toBe("Dm");
    });

    it("dominant ∘ subdominant = identity trên vòng (12 key trưởng)", () => {
      for (const key of engine.allMajorKeys()) {
        const back = engine.subdominant(engine.dominant(key));
        expect(back).toBe(key);
      }
    });

    it("subdominant ∘ dominant = identity (12 key thứ)", () => {
      for (const key of engine.allMinorKeys()) {
        const back = engine.dominant(engine.subdominant(key));
        expect(back).toBe(key);
      }
    });
  });

  describe("relativeMajor / relativeMinor", () => {
    it("C ↔ Am", () => {
      expect(engine.relativeMinor("C")).toBe("Am");
      expect(engine.relativeMajor("Am")).toBe("C");
    });

    it("G ↔ Em", () => {
      expect(engine.relativeMinor("G")).toBe("Em");
      expect(engine.relativeMajor("Em")).toBe("G");
    });

    it("relativeMajor trên key trưởng trả về chính nó", () => {
      expect(engine.relativeMajor("D")).toBe("D");
    });

    it("relativeMinor trên key thứ trả về chính nó", () => {
      expect(engine.relativeMinor("Bm")).toBe("Bm");
    });

    it("relative là nghịch đảo", () => {
      for (const major of engine.allMajorKeys()) {
        const rel = engine.relativeMinor(major);
        expect(engine.relativeMajor(rel)).toBe(major);
      }
    });
  });

  describe("circleIndex & distance", () => {
    it("C và G cách nhau 1 bước", () => {
      expect(engine.distance("C", "G")).toBe(1);
      expect(engine.distance("G", "C")).toBe(1);
    });

    it("C và F cách nhau 1 bước", () => {
      expect(engine.distance("C", "F")).toBe(1);
    });

    it("C và E cách nhau 4 bước", () => {
      expect(engine.distance("C", "E")).toBe(4);
    });

    it("khoảng cách tự đối xứng và bằng 0 với chính nó", () => {
      for (const key of [...engine.allMajorKeys(), ...engine.allMinorKeys()]) {
        expect(engine.distance(key, key)).toBe(0);
      }
    });

    it("khoảng cách tối đa trên vòng là 6", () => {
      expect(engine.distance("C", "F#")).toBe(6);
      expect(engine.distance("C", "Gb")).toBe(6);
    });

    it("relative major/minor cùng vị trí vòng", () => {
      expect(engine.distance("C", "Am")).toBe(0);
      expect(engine.distance("G", "Em")).toBe(0);
    });
  });

  describe("modulationPath", () => {
    it("C → G theo chiều kim đồng hồ", () => {
      expect(engine.modulationPath("C", "G")).toEqual(["C", "G"]);
    });

    it("C → F ngược chiều kim đồng hồ", () => {
      expect(engine.modulationPath("C", "F")).toEqual(["C", "F"]);
    });

    it("C → E đi 4 bước lên cung quãng 5", () => {
      expect(engine.modulationPath("C", "E")).toEqual([
        "C",
        "G",
        "D",
        "A",
        "E",
      ]);
    });

    it("C → Am (cùng vị trí vòng, đổi mode)", () => {
      expect(engine.modulationPath("C", "Am")).toEqual(["C", "Am"]);
    });

    it("đường đi ngắn nhất: độ dài = distance + 1", () => {
      const from = "C";
      const to = "B";
      const path = engine.modulationPath(from, to);
      expect(path.length).toBe(engine.distance(from, to) + 1);
      expect(path[0]).toBe(from);
      expect(path[path.length - 1]).toBe(to);
    });

    it("preserveMode giữ thứ khi đi vòng", () => {
      const path = engine.modulationPath("Am", "Em");
      expect(path).toEqual(["Am", "Em"]);
      path.forEach((k) => expect(k.endsWith("m")).toBe(true));
    });
  });

  describe("closestKey", () => {
    it("chọn key gần nhất trên vòng", () => {
      expect(engine.closestKey("C", ["E", "F", "B"])).toBe("F");
      expect(engine.closestKey("C", ["G", "D", "A"])).toBe("G");
    });

    it("ưu tiên khoảng cách nhỏ nhất", () => {
      expect(engine.distance("C", "F")).toBe(1);
      expect(engine.distance("C", "E")).toBe(4);
      expect(engine.closestKey("C", ["E", "F"])).toBe("F");
    });

    it("ném lỗi khi không có ứng viên", () => {
      expect(() => engine.closestKey("C", [])).toThrow();
    });
  });

  describe("borrowedChordSource", () => {
    it("C major — parallel, relative, vùng dom/sub", () => {
      const sources = engine.borrowedChordSource("C");
      const keys = sources.map((s) => s.sourceKey);
      expect(keys).toContain("Cm");
      expect(keys).toContain("Am");
      expect(keys).toContain("Gm");
      expect(keys).toContain("Em");
      expect(keys).toContain("Fm");
      expect(keys).toContain("Dm");
      expect(sources).toHaveLength(6);
    });

    it("mỗi nguồn có relationship và circleDistance", () => {
      const sources = engine.borrowedChordSource("G");
      for (const s of sources) {
        expect(s.relationship).toBeTruthy();
        expect(s.circleDistance).toBeGreaterThanOrEqual(0);
        expect(s.circleDistance).toBeLessThanOrEqual(6);
        expect(engine.parseKey(s.sourceKey)).toBeDefined();
      }
    });

    it("Am — có parallel A và relative C", () => {
      const keys = engine.borrowedChordSource("Am").map((s) => s.sourceKey);
      expect(keys).toContain("A");
      expect(keys).toContain("C");
    });
  });

  describe("toán học nội bộ", () => {
    it("circleIndex: nhân 7 mod 12 là đối xứng", () => {
      for (let pc = 0; pc < 12; pc++) {
        const ci = engine.circleIndex({ tonic: pc, mode: "major" });
        const back = engine.mod12(ci * 7);
        expect(back).toBe(pc);
      }
    });

    it("diatonicPcFromLetterIndex khớp CDEFGAB", () => {
      const expected = [0, 2, 4, 5, 7, 9, 11];
      for (let i = 0; i < 7; i++) {
        expect(engine.diatonicPcFromLetterIndex(i)).toBe(expected[i]);
      }
    });

    it("không dùng bảng tra vòng — keyAtCircleIndex khớp dominant chain", () => {
      let key = "C";
      for (let step = 0; step < 12; step++) {
        const parsed = engine.parseKey(key);
        const ci = engine.circleIndex(parsed);
        const at = engine.keyAtCircleIndex(ci, "major");
        expect(engine.formatKey(at)).toBe(key);
        key = engine.dominant(key);
      }
      expect(key).toBe("C");
    });
  });
});
