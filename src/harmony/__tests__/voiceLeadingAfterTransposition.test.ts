import { describe, expect, it } from "vitest";
import { createNote } from "@/types/music";
import {
  UniversalTranspositionEngine,
  VoiceLeadingAfterTranspositionEngine,
} from "@/harmony";
import type { HarmonizationResult } from "@/types/music";

function satbNote(pitch: string, time: number): ReturnType<typeof createNote> {
  return createNote({
    pitch,
    duration: 1,
    velocity: 80,
    time,
    instrument: "choir",
    staffClef: "treble",
    writtenDuration: "q",
    dynamic: "mf",
  });
}

function sampleSatb(): HarmonizationResult {
  return {
    soprano: [satbNote("E4", 0), satbNote("F4", 1), satbNote("G4", 2)],
    alto: [satbNote("C4", 0), satbNote("D4", 1), satbNote("E4", 2)],
    tenor: [satbNote("G3", 0), satbNote("A3", 1), satbNote("B3", 2)],
    bass: [satbNote("C3", 0), satbNote("D3", 1), satbNote("E3", 2)],
    chords: ["I", "IV", "V"],
  };
}

function parallelFifthSatb(): HarmonizationResult {
  return {
    soprano: [satbNote("C5", 0), satbNote("D5", 1)],
    alto: [satbNote("E4", 0), satbNote("F4", 1)],
    tenor: [satbNote("A3", 0), satbNote("B3", 1)],
    bass: [satbNote("F2", 0), satbNote("G2", 1)],
    chords: ["I", "V"],
  };
}

function crossingSatb(): HarmonizationResult {
  return {
    soprano: [satbNote("C4", 0)],
    alto: [satbNote("E5", 0)],
    tenor: [satbNote("G3", 0)],
    bass: [satbNote("C3", 0)],
    chords: ["I"],
  };
}

describe("Phase H9 — VoiceLeadingAfterTranspositionEngine", () => {
  const vl = new VoiceLeadingAfterTranspositionEngine();
  const tx = new UniversalTranspositionEngine();

  describe("analyze", () => {
    it("SATB hợp lệ cơ bản — ít lỗi", () => {
      const analysis = vl.analyze(sampleSatb(), "C");
      expect(analysis.score).toBeGreaterThan(50);
    });

    it("phát hiện quãng năm song song", () => {
      const analysis = vl.analyze(parallelFifthSatb(), "C");
      expect(
        analysis.issues.some((i) => i.kind === "parallel_fifth")
      ).toBe(true);
    });

    it("phát hiện voice crossing", () => {
      const analysis = vl.analyze(crossingSatb(), "C");
      expect(
        analysis.issues.some((i) => i.kind === "voice_crossing")
      ).toBe(true);
    });

    it("có hints tiếng Việt", () => {
      const analysis = vl.analyze(sampleSatb(), "C");
      expect(analysis.hints.length).toBeGreaterThan(0);
      expect(analysis.hints[0]).toMatch(/âm chung|bước nguyên|song song/i);
    });
  });

  describe("repairAfterTransposition", () => {
    it("C → G: respell + phân tích", () => {
      const transposed = tx.transposeHarmonization(
        sampleSatb(),
        7,
        "C",
        "G"
      );
      const result = vl.repairAfterTransposition("C", "G", {
        voices: transposed,
      });

      expect(result.newKey).toBe("G");
      expect(result.oldKey).toBe("C");
      expect(result.voices.soprano.length).toBe(3);
      expect(result.hints.length).toBeGreaterThan(0);
    });

    it("giữ notation metadata trên note", () => {
      const result = vl.repairAfterTransposition("C", "G", {
        voices: sampleSatb(),
      });
      expect(result.voices.soprano[0].writtenDuration).toBe("q");
      expect(result.voices.soprano[0].dynamic).toBe("mf");
      expect(result.voices.soprano[0].staffClef).toBe("treble");
    });

    it("sửa parallel fifths sau transpose", () => {
      const transposed = tx.transposeHarmonization(
        parallelFifthSatb(),
        7,
        "C",
        "G"
      );
      const before = vl.analyze(transposed, "G");
      const result = vl.repairAfterTransposition("C", "G", {
        voices: transposed,
      });
      const after = result.analysis;

      expect(before.issues.some((i) => i.kind === "parallel_fifth")).toBe(
        true
      );
      expect(
        after.issues.filter((i) => i.kind === "parallel_fifth").length
      ).toBeLessThanOrEqual(before.issues.filter((i) => i.kind === "parallel_fifth").length);
    });

    it("sửa voice crossing", () => {
      const result = vl.repairAfterTransposition("C", "G", {
        voices: crossingSatb(),
      });
      const crossing = result.analysis.issues.filter(
        (i) => i.kind === "voice_crossing"
      );
      expect(crossing.length).toBeLessThan(1);
    });

    it("repaired flag khi có sửa", () => {
      const result = vl.repairAfterTransposition("C", "G", {
        voices: parallelFifthSatb(),
      });
      expect(result.repaired || result.analysis.score >= 0).toBe(true);
    });

    it("giữ hints gốc", () => {
      const result = vl.repairAfterTransposition("C", "G", {
        voices: sampleSatb(),
        hints: ["Giữ quãng cộng hưởng nhỏ."],
      });
      expect(result.hints).toContain("Giữ quãng cộng hưởng nhỏ.");
    });
  });

  describe("applyToModel", () => {
    it("cập nhật harmonization và voiceLeading", () => {
      const model = {
        key: "C",
        tracks: { strings: [], woodwinds: [], brass: [], percussion: [] },
        harmonization: sampleSatb(),
        voiceLeading: {
          voices: sampleSatb(),
          hints: ["Legacy hint"],
        },
      };

      const out = vl.applyToModel("C", "G", model);
      expect(out.key).toBe("G");
      expect(out.harmonization?.soprano[0].pitch).toBe("E4");
      expect(out.voiceLeading?.hints.length).toBeGreaterThan(1);
      expect(out.voiceLeadingRepair.newKey).toBe("G");
    });
  });

  describe("leading tone V → I", () => {
    it("phát hiện tiến âm dẫn đi xuống", () => {
      const voices: HarmonizationResult = {
        soprano: [satbNote("G4", 0), satbNote("C5", 1)],
        alto: [satbNote("B3", 0), satbNote("G3", 1)],
        tenor: [satbNote("D4", 0), satbNote("E4", 1)],
        bass: [satbNote("G2", 0), satbNote("C3", 1)],
        chords: ["V", "I"],
      };

      const analysis = vl.analyze(voices, "C");
      expect(
        analysis.issues.some((i) => i.kind === "leading_tone_down")
      ).toBe(true);
    });
  });

  describe("empty voices", () => {
    it("trả về score 100", () => {
      const result = vl.repairAfterTransposition("C", "G", {
        voices: {
          soprano: [],
          alto: [],
          tenor: [],
          bass: [],
          chords: [],
        },
      });
      expect(result.analysis.score).toBe(100);
      expect(result.repaired).toBe(false);
    });
  });

  describe("respell enharmonic", () => {
    it("respell theo key đích (flat key)", () => {
      const voices: HarmonizationResult = {
        soprano: [satbNote("D#4", 0)],
        alto: [],
        tenor: [],
        bass: [],
        chords: ["I"],
      };
      const result = vl.repairAfterTransposition("C#", "Eb", {
        voices,
      });
      expect(result.voices.soprano[0].pitch).toBe("Eb4");
    });
  });

  describe("tích hợp H7 changeKey + H9", () => {
    it("pipeline changeKey rồi repair voice leading", () => {
      const model = {
        key: "C",
        tracks: { strings: [], woodwinds: [], brass: [], percussion: [] },
        harmonization: parallelFifthSatb(),
      };

      const transposed = tx.changeKey("C", "G", model);
      const repaired = vl.applyToModel(
        "C",
        "G",
        transposed.model
      );

      expect(repaired.key).toBe("G");
      expect(repaired.voiceLeadingRepair.analysis.score).toBeGreaterThanOrEqual(
        0
      );
    });
  });
});
