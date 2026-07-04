import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { ModulationEngine, type MusicalModel } from "@/harmony";

function sampleModel(key = "C"): MusicalModel {
  return {
    key,
    tracks: {
      strings: [
        createNote({
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "violin",
          staffClef: "treble",
          writtenDuration: "q",
        }),
        createNote({
          pitch: "E4",
          duration: 1,
          velocity: 80,
          time: 4,
          instrument: "violin",
        }),
        createNote({
          pitch: "G4",
          duration: 1,
          velocity: 80,
          time: 8,
          instrument: "violin",
        }),
      ],
      woodwinds: [],
      brass: [],
      percussion: [],
    },
    measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
    progression: {
      romans: ["I", "IV", "V", "I"],
      chords: ["C", "F", "G", "C"],
      length: 4,
    },
    cadence: {
      type: "authentic",
      label: "V → I",
      degrees: ["V", "I"],
      chords: ["V", "I"],
    },
  };
}

describe("Phase H8 — ModulationEngine", () => {
  const mod = new ModulationEngine();

  describe("classifyRelationship", () => {
    it("same key", () => {
      expect(mod.classifyRelationship("C", "C")).toBe("same");
    });

    it("relative C ↔ Am", () => {
      expect(mod.classifyRelationship("C", "Am")).toBe("relative");
      expect(mod.classifyRelationship("Am", "C")).toBe("relative");
    });

    it("parallel C ↔ Cm", () => {
      expect(mod.classifyRelationship("C", "Cm")).toBe("parallel");
    });

    it("dominant C → G", () => {
      expect(mod.classifyRelationship("C", "G")).toBe("dominant");
    });

    it("subdominant C → F", () => {
      expect(mod.classifyRelationship("C", "F")).toBe("subdominant");
    });

    it("chromatic C → E", () => {
      expect(mod.classifyRelationship("C", "E")).toBe("chromatic");
    });
  });

  describe("planModulation", () => {
    it("C → G: dominant, pivot_chord", () => {
      const plan = mod.planModulation("C", "G");
      expect(plan.fromKey).toBe("C");
      expect(plan.toKey).toBe("G");
      expect(plan.relationship).toBe("dominant");
      expect(plan.recommendedTechnique).toBe("pivot_chord");
      expect(plan.path).toEqual(["C", "G"]);
      expect(plan.distance).toBe(1);
      expect(plan.bestPivot).not.toBeNull();
    });

    it("C → Am: relative", () => {
      const plan = mod.planModulation("C", "Am");
      expect(plan.relationship).toBe("relative");
      expect(plan.recommendedTechnique).toBe("relative");
      expect(plan.path).toEqual(["C", "Am"]);
    });

    it("C → E: sequential", () => {
      const plan = mod.planModulation("C", "E");
      expect(plan.relationship).toBe("chromatic");
      expect(plan.recommendedTechnique).toBe("sequential");
      expect(plan.path).toEqual(["C", "G", "D", "A", "E"]);
      expect(plan.steps.length).toBe(4);
    });

    it("C → Cm: parallel", () => {
      const plan = mod.planModulation("C", "Cm");
      expect(plan.relationship).toBe("parallel");
      expect(plan.recommendedTechnique).toBe("parallel");
    });

    it("có pivot chords xếp hạng", () => {
      const pivots = mod.findPivotChords("C", "G");
      expect(pivots.length).toBeGreaterThan(0);
      const symbols = pivots.map((p) => p.symbol);
      expect(symbols).toContain("G");
      expect(symbols).toContain("Em");
      expect(pivots[0].score).toBeGreaterThanOrEqual(pivots[pivots.length - 1].score);
    });
  });

  describe("findPivotChords", () => {
    it("G trong C→G: V → I", () => {
      const best = mod.findPivotChords("C", "G")[0];
      expect(best.symbol).toBe("G");
      expect(best.romanFrom).toBe("V");
      expect(best.romanTo).toBe("I");
    });

    it("Am trong C→G: vi → ii", () => {
      const am = mod.findPivotChords("C", "G").find((p) => p.symbol === "Am");
      expect(am?.romanFrom).toBe("vi");
      expect(am?.romanTo).toBe("ii");
    });
  });

  describe("modulate — auto C → G (pivot_chord)", () => {
    const result = mod.modulate("C", "G", sampleModel("C"));

    it("cập nhật key", () => {
      expect(result.model.key).toBe("G");
      expect(result.plan.recommendedTechnique).toBe("pivot_chord");
    });

    it("pitch trước pivot giữ, sau pivot transpose", () => {
      expect(result.model.tracks.strings[0].pitch).toBe("C4");
      expect(result.model.tracks.strings[1].pitch).toBe("E4");
      expect(result.model.tracks.strings[2].pitch).toBe("D5");
    });

    it("giữ notation metadata", () => {
      expect(result.model.tracks.strings[0].writtenDuration).toBe("q");
      expect(result.model.tracks.strings[0].staffClef).toBe("treble");
    });

    it("measureChords: trước pivot giữ, sau pivot đổi", () => {
      expect(result.model.measureChords?.[0]).toBe("C");
      expect(result.model.measureChords?.[1]).toBe("F");
      expect(result.model.measureChords?.[2]).toBe("D");
    });

    it("events modulation với pivot", () => {
      expect(result.events[0].type).toBe("modulation");
      expect(result.sections.length).toBe(2);
    });
  });

  describe("modulate — direct C → G", () => {
    const result = mod.modulate("C", "G", sampleModel("C"), {
      technique: "direct",
    });

    it("transpose toàn bộ như H7", () => {
      expect(result.model.tracks.strings[0].pitch).toBe("G4");
      expect(result.model.measureChords?.[0]).toBe("G");
    });

    it("progression romans giữ, chords mới", () => {
      expect(result.model.progression?.romans).toEqual(["I", "IV", "V", "I"]);
      expect(result.model.progression?.chords).toEqual(["G", "C", "D", "G"]);
    });
  });

  describe("modulate — relative (C → Am)", () => {
    it("pitch không đổi, key và scale đổi", () => {
      const result = mod.modulate("C", "Am", sampleModel("C"));
      expect(result.model.key).toBe("Am");
      expect(result.model.tracks.strings[0].pitch).toBe("C4");
      expect(result.model.romans?.[0]).toBe("i");
      expect(result.plan.recommendedTechnique).toBe("relative");
    });
  });

  describe("modulate — parallel (C → Cm)", () => {
    it("cùng tonic, đổi mode", () => {
      const result = mod.modulate("C", "Cm", sampleModel("C"));
      expect(result.model.key).toBe("Cm");
      expect(result.plan.relationship).toBe("parallel");
    });
  });

  describe("modulate — pivot_chord", () => {
    it("transpose từ pivot measure", () => {
      const result = mod.modulate("C", "G", sampleModel("C"), {
        technique: "pivot_chord",
        pivotMeasure: 2,
        pivotChord: "G",
      });

      expect(result.model.key).toBe("G");
      expect(result.model.tracks.strings[0].pitch).toBe("C4");
      expect(result.model.tracks.strings[1].pitch).toBe("E4");
      expect(result.events[0].type).toBe("modulation");
      expect(result.events[0].pivotChord).toBe("G");
      expect(result.sections.length).toBe(2);
    });
  });

  describe("modulate — sequential (C → E)", () => {
    it("chia sections theo path", () => {
      const model = {
        ...sampleModel("C"),
        tracks: {
          ...sampleModel("C").tracks,
          strings: [
            createNote({
              pitch: "C4",
              duration: 1,
              velocity: 80,
              time: 0,
              instrument: "v",
            }),
            createNote({
              pitch: "D4",
              duration: 1,
              velocity: 80,
              time: 4,
              instrument: "v",
            }),
            createNote({
              pitch: "E4",
              duration: 1,
              velocity: 80,
              time: 8,
              instrument: "v",
            }),
            createNote({
              pitch: "F4",
              duration: 1,
              velocity: 80,
              time: 12,
              instrument: "v",
            }),
          ],
        },
      };

      const result = mod.modulate("C", "E", model, {
        technique: "sequential",
      });

      expect(result.model.key).toBe("E");
      expect(result.plan.path).toEqual(["C", "G", "D", "A", "E"]);
      expect(result.sections.length).toBeGreaterThan(1);
      expect(result.events.some((e) => e.type === "modulation")).toBe(true);
    });
  });

  describe("modulate — same key", () => {
    it("không tạo events", () => {
      const result = mod.modulate("C", "C", sampleModel("C"));
      expect(result.model.key).toBe("C");
      expect(result.events).toEqual([]);
    });
  });

  describe("analyzeModulations", () => {
    it("phát hiện modulation chromatic", () => {
      const analyses = mod.analyzeModulations({
        key: "C",
        tracks: emptyTracks(),
        measureChords: { 0: "C", 1: "F", 2: "Bb", 3: "G" },
      });

      expect(analyses.length).toBeGreaterThan(0);
      expect(analyses[0].fromKey).toBe("C");
      expect(analyses[0].chord).toBe("Bb");
    });

    it("không báo khi toàn diatonic", () => {
      const analyses = mod.analyzeModulations({
        key: "C",
        tracks: emptyTracks(),
        measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
      });
      expect(analyses).toEqual([]);
    });

    it("trả về rỗng khi không có measureChords", () => {
      expect(
        mod.analyzeModulations({ key: "C", tracks: emptyTracks() })
      ).toEqual([]);
    });
  });

  describe("modulationPath & distance", () => {
    it("delegate CircleOfFifths", () => {
      expect(mod.distance("C", "G")).toBe(1);
      expect(mod.modulationPath("C", "F")).toEqual(["C", "F"]);
    });
  });

  describe("merge harmonic timeline", () => {
    it("thêm events vào timeline có sẵn", () => {
      const model: MusicalModel = {
        ...sampleModel("C"),
        harmonicTimeline: {
          homeKey: "C",
          measureCount: 4,
          cells: [],
          events: [
            { measure: 0, type: "cadence", label: "Auth", detail: "V–I" },
          ],
        },
      };

      const result = mod.modulate("C", "G", model);
      expect(result.model.harmonicTimeline?.homeKey).toBe("G");
      expect(result.model.harmonicTimeline?.events.length).toBeGreaterThan(1);
    });
  });

  describe("technique override", () => {
    it("direct thay vì pivot", () => {
      const result = mod.modulate("C", "G", sampleModel("C"), {
        technique: "direct",
      });
      expect(result.model.key).toBe("G");
      expect(result.events[0].technique).toBe("direct");
    });
  });

  describe("model tối giản", () => {
    it("chỉ tracks + key", () => {
      const result = mod.modulate("C", "D", {
        key: "C",
        tracks: {
          ...emptyTracks(),
          strings: [
            createNote({
              pitch: "C4",
              duration: 1,
              velocity: 80,
              time: 0,
              instrument: "v",
            }),
          ],
        },
      }, { technique: "direct" });
      expect(result.model.key).toBe("D");
      expect(result.model.tracks.strings[0].pitch).toBe("D4");
    });
  });
});
