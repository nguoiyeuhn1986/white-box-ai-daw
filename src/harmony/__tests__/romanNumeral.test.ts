import { describe, expect, it } from "vitest";
import { CircleOfFifthsEngine, RomanNumeralEngine } from "@/harmony";

describe("Phase H6 — RomanNumeralEngine", () => {
  const rn = new RomanNumeralEngine();

  describe("diatonicTable — C major", () => {
    it("7 bậc với số La Mã chuẩn", () => {
      const romans = rn.diatonicRomans("C", "major");
      expect(romans).toEqual(["I", "ii", "iii", "IV", "V", "vi", "vii°"]);
    });

    it("hợp âm I = C, V = G", () => {
      const table = rn.diatonicTable("C", "major");
      expect(table[0].chordSymbol).toBe("C");
      expect(table[4].chordSymbol).toBe("G");
      expect(table[4].function).toBe("D");
    });
  });

  describe("diatonicTable — G major", () => {
    it("I = G (không phụ thuộc bảng tra C)", () => {
      const table = rn.diatonicTable("G", "major");
      expect(table[0].roman).toBe("I");
      expect(table[0].chordSymbol).toBe("G");
      expect(table[4].roman).toBe("V");
      expect(table[4].chordSymbol).toBe("D");
    });
  });

  describe("diatonicTable — Am natural minor", () => {
    it("i, ii°, III, iv, v, VI, VII", () => {
      expect(rn.diatonicRomans("Am", "natural_minor")).toEqual([
        "i",
        "ii°",
        "III",
        "iv",
        "v",
        "VI",
        "VII",
      ]);
    });
  });

  describe("analyzeChordSymbol", () => {
    it("G trong C → V", () => {
      const a = rn.analyzeChordSymbol("G", "C");
      expect(a.roman).toBe("V");
      expect(a.function).toBe("D");
      expect(a.isDiatonic).toBe(true);
    });

    it("Am trong C → vi", () => {
      expect(rn.analyzeChordSymbol("Am", "C").roman).toBe("vi");
    });

    it("F trong C → IV", () => {
      expect(rn.analyzeChordSymbol("F", "C").roman).toBe("IV");
      expect(rn.analyzeChordSymbol("F", "C").function).toBe("S");
    });

    it("Ab trong C → bVI (chromatic)", () => {
      const a = rn.analyzeChordSymbol("Ab", "C");
      expect(a.roman).toBe("bVI");
      expect(a.isDiatonic).toBe(false);
      expect(a.function).toBe("other");
    });
  });

  describe("roman ↔ chord", () => {
    it("V → G trong C", () => {
      expect(rn.chordSymbol("V", "C")).toBe("G");
      expect(rn.rootPitchClass("V", "C")).toBe(7);
    });

    it("ii → Dm trong C", () => {
      expect(rn.chordSymbol("ii", "C")).toBe("Dm");
    });

    it("bVI → Ab trong C", () => {
      expect(rn.chordSymbol("bVI", "C")).toBe("Ab");
    });

    it("V7 → G7 trong C", () => {
      expect(rn.chordSymbol("V7", "C")).toBe("G7");
    });
  });

  describe("parseRoman", () => {
    it("parse V7", () => {
      const p = rn.parseRoman("V7");
      expect(p.degree).toBe(5);
      expect(p.quality).toBe("major");
      expect(p.extension).toBe("7");
    });

    it("parse bII", () => {
      const p = rn.parseRoman("bII");
      expect(p.degree).toBe(2);
      expect(p.alteration).toBe(-1);
    });

    it("parse vii°", () => {
      const p = rn.parseRoman("vii°");
      expect(p.degree).toBe(7);
      expect(p.quality).toBe("diminished");
    });
  });

  describe("harmonicFunction", () => {
    it("I = T, IV = S, V = D", () => {
      expect(rn.harmonicFunction("I", "C")).toBe("T");
      expect(rn.harmonicFunction("IV", "C")).toBe("S");
      expect(rn.harmonicFunction("V", "C")).toBe("D");
      expect(rn.functionLabelVi("V", "C")).toContain("Dominant");
    });
  });

  describe("progression", () => {
    it("parse và phân tích chuỗi", () => {
      const romans = rn.parseProgression("I – IV – V – I");
      expect(romans).toEqual(["I", "IV", "V", "I"]);
      const analysis = rn.analyzeProgression(romans, "C");
      expect(analysis.map((a) => a.roman)).toEqual(["I", "IV", "V", "I"]);
      expect(analysis[2].chordSymbol).toBe("G");
    });
  });

  describe("legacy harmonization — C major arpeggio", () => {
    it("C E G C → I iii V I", () => {
      expect(rn.romanForMelodyPitch("C4", "C")).toBe("I");
      expect(rn.romanForMelodyPitch("E4", "C")).toBe("iii");
      expect(rn.romanForMelodyPitch("G4", "C")).toBe("V");
      expect(rn.romanForMelodyPitch("C5", "C")).toBe("I");
    });
  });

  describe("romanNumeralToInt / intToRomanNumeral", () => {
    it.each([
      ["I", 1],
      ["IV", 4],
      ["V", 5],
      ["VII", 7],
    ] as const)(" %s → %i", (roman, n) => {
      expect(rn.romanNumeralToInt(roman)).toBe(n);
      expect(rn.intToRomanNumeral(n)).toBe(roman);
    });
  });

  describe("triadQualityAtDegree — tính từ thang", () => {
    it("C major: bậc 2 = minor, bậc 7 = diminished", () => {
      const scale = rn.scalePitchClasses("C", "major");
      expect(rn.triadQualityAtDegree(scale, 1)).toBe("minor");
      expect(rn.triadQualityAtDegree(scale, 6)).toBe("diminished");
    });
  });

  describe("isDiatonic", () => {
    it("V diatonic, bVI không", () => {
      expect(rn.isDiatonic("V", "C")).toBe(true);
      expect(rn.isDiatonic("bVI", "C")).toBe(false);
    });
  });

  describe("24 key — scale luôn 7 nốt", () => {
    it("mọi key major/minor có 7 pitch classes", () => {
      const cof = new CircleOfFifthsEngine();
      for (const key of [...cof.allMajorKeys(), ...cof.allMinorKeys()]) {
        expect(rn.scalePitchClasses(key).length).toBe(7);
        expect(rn.diatonicRomans(key).length).toBe(7);
      }
    });
  });
});
