import { describe, expect, it } from "vitest";
import {
  createHarmonyContainer,
  HarmonyKnowledgeBase,
  HarmonySystemFactory,
  ASIAN_TRADITION_IDS,
  ASIAN_SYSTEM_IDS,
  asianSystemIdFromTradition,
} from "@/harmony";
import type { AsianTraditionId } from "@/harmony/knowledge/knowledgeTypes";

describe("Phase H3 — Asian Harmony Framework", () => {
  const kb = new HarmonyKnowledgeBase();
  const factory = new HarmonySystemFactory(kb);

  it("đăng ký 6 hệ thống châu Á trong factory", () => {
    for (const id of ASIAN_SYSTEM_IDS) {
      expect(factory.has(id)).toBe(true);
    }
    expect(factory.list()).toHaveLength(10);
  });

  it.each(ASIAN_TRADITION_IDS)(
    "truyền thống %s có hồ sơ tri thức đầy đủ",
    (id: AsianTraditionId) => {
      const profile = kb.getAsianProfile(id);
      expect(profile.category).toBe("asian");
      expect(profile.nameVi.length).toBeGreaterThan(5);
      expect(profile.emotionalProfileVi.length).toBeGreaterThan(20);
      expect(profile.chords.length).toBeGreaterThanOrEqual(4);
      expect(profile.cadences.length).toBeGreaterThanOrEqual(1);
      expect(profile.voiceLeadingRules.length).toBeGreaterThanOrEqual(4);
      expect(profile.commonProgressions.length).toBeGreaterThanOrEqual(2);
    }
  );

  it.each(ASIAN_TRADITION_IDS)(
    "hệ thống runtime asian_%s triển khai IHarmonySystem",
    (traditionId: AsianTraditionId) => {
      const systemId = asianSystemIdFromTradition(traditionId);
      const system = factory.create(systemId);
      expect(system.id).toBe(systemId);

      const scale = system.generateScale({ key: "C" });
      expect(scale.pitchClasses.length).toBeGreaterThanOrEqual(5);

      const chords = system.generateChords({ key: "C" });
      expect(chords.length).toBeGreaterThan(0);

      const cadence = system.generateCadence({ key: "C" });
      expect(cadence.type).toBe("asian");

      const progression = system.generateProgression({ key: "C" });
      expect(progression.chords.length).toBeGreaterThan(0);

      const analysis = system.analyze({ key: "C" });
      expect(analysis.voiceLeadingHints.length).toBeGreaterThan(0);
    }
  );

  it("getProfileForSystem liên kết hệ châu Á", () => {
    expect(kb.getProfileForSystem("asian_vietnamese").id).toBe("vietnamese");
    expect(kb.getProfileForSystem("asian_indian").id).toBe("indian");
    expect(kb.getProfileForSystem("asian_arabic").id).toBe("arabic");
  });

  it("Japanese — thang In-sen có b2", () => {
    const jp = kb.getAsianProfile("japanese");
    expect(jp.scale.intervals).toContain(1);
    expect(jp.characteristicIntervals.some((i) => i.semitones === 1)).toBe(true);
  });

  it("Arabic — maqam có quãng 3/4 (sikah)", () => {
    const ar = kb.getAsianProfile("arabic");
    expect(ar.characteristicIntervals.some((i) => i.semitones === 3)).toBe(true);
    expect(ar.colorTones.some((c) => c.nameVi.includes("3/4"))).toBe(true);
  });

  it("engine liệt kê 10 hệ thống (4 phương Tây + 6 châu Á)", () => {
    const container = createHarmonyContainer();
    expect(container.engine.listSystems()).toHaveLength(10);
  });

  it("không còn japanese/chinese/vietnamese trong ngũ cung phổ quát", () => {
    const pentIds = kb.listPentatonicScales();
    expect(pentIds).not.toContain("japanese");
    expect(pentIds).not.toContain("chinese");
    expect(pentIds).not.toContain("vietnamese");
    expect(pentIds).toEqual(["major", "minor", "korean"]);
  });
});
