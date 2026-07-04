import { describe, expect, it } from "vitest";
import { HarmonyKnowledgeBase } from "@/harmony/knowledge/HarmonyKnowledgeBase";
import type {
  ChurchModeId,
  PentatonicScaleId,
  WesternStyleId,
} from "@/harmony/knowledge/knowledgeTypes";

const WESTERN: WesternStyleId[] = [
  "classical",
  "functional",
  "romantic",
  "impressionism",
  "contemporary",
  "jazz",
];

const CHURCH: ChurchModeId[] = [
  "ionian",
  "dorian",
  "phrygian",
  "lydian",
  "mixolydian",
  "aeolian",
  "locrian",
];

const PENTATONIC: PentatonicScaleId[] = ["major", "minor", "korean"];

describe("Phase H2 — Global Harmony Knowledge Base", () => {
  const kb = new HarmonyKnowledgeBase();

  it("có đủ 16 hồ sơ (phương Tây + giáo điệu + ngũ cung phổ quát)", () => {
    const stats = kb.getKnowledgeStats();
    expect(stats.western).toBe(6);
    expect(stats.churchModes).toBe(7);
    expect(stats.pentatonic).toBe(3);
    expect(stats.asian).toBe(6);
    expect(stats.total).toBe(22);
  });

  it("mọi hồ sơ đều hợp lệ (đủ trường bắt buộc)", () => {
    const { valid, errors } = kb.validateAllProfiles();
    expect(valid, JSON.stringify(errors)).toBe(true);
  });

  it.each(WESTERN)("phương Tây — %s có dữ liệu tiếng Việt", (id) => {
    const p = kb.getWesternProfile(id);
    expect(p.nameVi.length).toBeGreaterThan(0);
    expect(p.emotionalProfileVi.length).toBeGreaterThan(10);
    expect(p.scale.labelVi).toBeTruthy();
    expect(p.cadences[0].labelVi).toBeTruthy();
    expect(p.voiceLeadingRules.length).toBeGreaterThanOrEqual(2);
  });

  it.each(CHURCH)("giáo điệu — %s có thang và cadence", (id) => {
    const p = kb.getChurchModeProfile(id);
    expect(p.scale.intervals).toHaveLength(7);
    expect(p.chords.length).toBeGreaterThanOrEqual(7);
    expect(p.commonProgressions.length).toBeGreaterThan(0);
  });

  it.each(PENTATONIC)("ngũ cung phổ quát — %s có 5 nốt thang", (id) => {
    const p = kb.getPentatonicProfile(id);
    expect(p.scale.intervals).toHaveLength(5);
    expect(p.category).toBe("pentatonic");
  });

  it("liên kết hệ thống Phase H1 tới hồ sơ phương Tây", () => {
    const classical = kb.getProfileForSystem("classical_common_practice");
    expect(classical.id).toBe("classical");
    const jazz = kb.getProfileForSystem("jazz");
    expect(jazz.id).toBe("jazz");
  });

  it("getProfile tra cứu chéo danh mục", () => {
    expect(kb.getProfile("dorian").category).toBe("church_mode");
    expect(kb.getProfile("korean").category).toBe("pentatonic");
    expect(kb.getProfile("romantic").category).toBe("western");
    expect(kb.getProfile("vietnamese").category).toBe("asian");
  });

  it("giữ tương thích API Phase H1", () => {
    expect(kb.scalePitchClasses("C")).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(kb.romanForPitchClass(7, false)).toBe("V");
    expect(kb.getRegisteredSystems()).toHaveLength(4);
  });
});
