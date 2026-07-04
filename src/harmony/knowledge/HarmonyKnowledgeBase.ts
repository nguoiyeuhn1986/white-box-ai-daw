import { getScaleNotes } from "@/lib/pitchUtils";
import type { HarmonySystemId } from "../types";
import { CHURCH_MODE_PROFILES } from "./datasets/churchModes";
import { PENTATONIC_PROFILES } from "./datasets/pentatonic";
import { WESTERN_PROFILES } from "./datasets/western";
import { ASIAN_PROFILES } from "./datasets/asian";
import type {
  AsianTraditionId,
  ChurchModeId,
  HarmonyProfileDataset,
  HarmonyProfileId,
  PentatonicScaleId,
  WesternStyleId,
} from "./knowledgeTypes";
import {
  asianTraditionFromSystemId,
} from "../systems/AsianHarmonySystem";

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

/** Pitch-class → Roman numeral in major (legacy harmonization engine mapping). */
export const MAJOR_PC_ROMAN: Readonly<Record<number, string>> = {
  0: "I",
  2: "ii",
  4: "iii",
  5: "IV",
  7: "V",
  9: "vi",
  11: "vii°",
};

export const MAJOR_DIATONIC_SYMBOLS = [
  "I",
  "ii",
  "iii",
  "IV",
  "V",
  "vi",
  "vii°",
] as const;

export const JAZZ_TURNAROUND = ["ii7", "V7", "Imaj7"] as const;
export const FUNCTIONAL_PROGRESSION = ["I", "IV", "V", "I"] as const;
export const MODAL_PROGRESSION_DORIAN = ["i", "IV", "i", "V"] as const;

export interface SystemMeta {
  id: HarmonySystemId;
  name: string;
  description: string;
  /** Liên kết tới hồ sơ tri thức Phase H2 */
  knowledgeProfileId?: WesternStyleId;
}

const SYSTEM_TO_WESTERN: Partial<Record<HarmonySystemId, WesternStyleId>> = {
  classical_common_practice: "classical",
  functional: "functional",
  modal: "classical",
  jazz: "jazz",
};

/**
 * Kho tri thức hòa âm toàn cục — Phase H2.
 * Tập trung dữ liệu tĩnh (không chuyển giọng / không modulation).
 */
export class HarmonyKnowledgeBase {
  private readonly systemRegistry: SystemMeta[] = [
    {
      id: "classical_common_practice",
      name: "Classical Common Practice",
      description:
        "Giáo điệu trưởng/thứ tự nhiên với mục tiêu cadence xác lập (CPP 1700–1900).",
      knowledgeProfileId: "classical",
    },
    {
      id: "functional",
      name: "Functional Harmony",
      description: "Nhóm chức năng T–S–D–T và chuyển động vòng cung quãng 5.",
      knowledgeProfileId: "functional",
    },
    {
      id: "modal",
      name: "Modal Harmony",
      description: "Giáo điệu giáo hội — màu sắc modal, không cadence leading-tone cổ điển.",
      knowledgeProfileId: "classical",
    },
    {
      id: "jazz",
      name: "Jazz Harmony",
      description: "Hòa âm bậc 7, ii–V–I và extension.",
      knowledgeProfileId: "jazz",
    },
  ];

  // ─── Phase H1 API (giữ nguyên) ─────────────────────────────────────────

  getRegisteredSystems(): readonly SystemMeta[] {
    return this.systemRegistry;
  }

  parseTonic(key: string): { tonic: number; isMinor: boolean; label: string } {
    const isMinor = key.endsWith("m");
    const name = key.replace("m", "");
    const idx = NOTE_NAMES.indexOf(name as (typeof NOTE_NAMES)[number]);
    const tonic = idx >= 0 ? idx : 0;
    return { tonic, isMinor, label: key };
  }

  scalePitchClasses(key: string): number[] {
    return getScaleNotes(key);
  }

  romanForPitchClass(pitchClass: number, isMinor: boolean): string {
    if (isMinor) {
      const minorMap: Record<number, string> = {
        0: "i",
        2: "ii°",
        3: "III",
        5: "iv",
        7: "v",
        8: "VI",
        10: "VII",
      };
      return minorMap[pitchClass % 12] ?? "i";
    }
    return MAJOR_PC_ROMAN[pitchClass % 12] ?? "I";
  }

  chordSymbolForRoman(roman: string, key: string): string {
    const { isMinor } = this.parseTonic(key);
    const degreeIndex = MAJOR_DIATONIC_SYMBOLS.indexOf(
      roman as (typeof MAJOR_DIATONIC_SYMBOLS)[number]
    );
    if (degreeIndex >= 0 && !isMinor) {
      const pc = getScaleNotes(key)[degreeIndex];
      const root = NOTE_NAMES[pc % 12];
      if (roman === "vii°") return `${root}dim`;
      if (roman.startsWith("ii") || roman.startsWith("iii") || roman === "vi") {
        return `${root}m`;
      }
      return root;
    }
    return roman.replace(/°|7|maj/g, "") || key.replace("m", "");
  }

  nearestScaleDegree(pitchClass: number, scale: number[]): number {
    let best = scale[0];
    let bestDist = 12;
    for (const degree of scale) {
      const dist = Math.min(
        Math.abs(pitchClass - degree),
        12 - Math.abs(pitchClass - degree)
      );
      if (dist < bestDist) {
        bestDist = dist;
        best = degree;
      }
    }
    return best;
  }

  buildTriadPitchClasses(root: number, scale: number[]): number[] {
    const rootIdx = scale.indexOf(root);
    if (rootIdx < 0) {
      return [root, (root + 4) % 12, (root + 7) % 12];
    }
    return [
      scale[rootIdx],
      scale[(rootIdx + 2) % scale.length],
      scale[(rootIdx + 4) % scale.length],
    ];
  }

  // ─── Phase H2: Global Knowledge Base ───────────────────────────────────

  /** Tất cả phong cách phương Tây */
  getWesternProfile(id: WesternStyleId): HarmonyProfileDataset {
    const profile = WESTERN_PROFILES[id];
    if (!profile) throw new Error(`Western profile not found: ${id}`);
    return profile;
  }

  listWesternStyles(): WesternStyleId[] {
    return Object.keys(WESTERN_PROFILES) as WesternStyleId[];
  }

  /** Giáo điệu giáo hội */
  getChurchModeProfile(id: ChurchModeId): HarmonyProfileDataset {
    const profile = CHURCH_MODE_PROFILES[id];
    if (!profile) throw new Error(`Church mode not found: ${id}`);
    return profile;
  }

  listChurchModes(): ChurchModeId[] {
    return Object.keys(CHURCH_MODE_PROFILES) as ChurchModeId[];
  }

  /** Thang ngũ cung */
  getPentatonicProfile(id: PentatonicScaleId): HarmonyProfileDataset {
    const profile = PENTATONIC_PROFILES[id];
    if (!profile) throw new Error(`Pentatonic scale not found: ${id}`);
    return profile;
  }

  listPentatonicScales(): PentatonicScaleId[] {
    return Object.keys(PENTATONIC_PROFILES) as PentatonicScaleId[];
  }

  /** Truyền thống hòa âm châu Á — Phase H3 */
  getAsianProfile(id: AsianTraditionId): HarmonyProfileDataset {
    const profile = ASIAN_PROFILES[id];
    if (!profile) throw new Error(`Asian tradition not found: ${id}`);
    return profile;
  }

  listAsianTraditions(): AsianTraditionId[] {
    return Object.keys(ASIAN_PROFILES) as AsianTraditionId[];
  }

  /** Tra cứu hồ sơ theo id bất kỳ */
  getProfile(id: HarmonyProfileId): HarmonyProfileDataset {
    if (id in WESTERN_PROFILES) return this.getWesternProfile(id as WesternStyleId);
    if (id in CHURCH_MODE_PROFILES) return this.getChurchModeProfile(id as ChurchModeId);
    if (id in PENTATONIC_PROFILES) return this.getPentatonicProfile(id as PentatonicScaleId);
    if (id in ASIAN_PROFILES) return this.getAsianProfile(id as AsianTraditionId);
    throw new Error(`Harmony profile not found: ${id}`);
  }

  /** Hồ sơ tri thức gắn với hệ thống runtime */
  getProfileForSystem(systemId: HarmonySystemId): HarmonyProfileDataset {
    const asianTradition = asianTraditionFromSystemId(systemId);
    if (asianTradition) {
      return this.getAsianProfile(asianTradition);
    }
    const westernId = SYSTEM_TO_WESTERN[systemId];
    if (!westernId) {
      throw new Error(`No western profile for system: ${systemId}`);
    }
    return this.getWesternProfile(westernId);
  }

  /** Liệt kê toàn bộ hồ sơ tri thức */
  listAllProfiles(): HarmonyProfileDataset[] {
    return [
      ...this.listWesternStyles().map((id) => this.getWesternProfile(id)),
      ...this.listChurchModes().map((id) => this.getChurchModeProfile(id)),
      ...this.listPentatonicScales().map((id) => this.getPentatonicProfile(id)),
      ...this.listAsianTraditions().map((id) => this.getAsianProfile(id)),
    ];
  }

  /** Thống kê kho tri thức */
  getKnowledgeStats(): {
    western: number;
    churchModes: number;
    pentatonic: number;
    asian: number;
    total: number;
  } {
    const western = this.listWesternStyles().length;
    const churchModes = this.listChurchModes().length;
    const pentatonic = this.listPentatonicScales().length;
    const asian = this.listAsianTraditions().length;
    return {
      western,
      churchModes,
      pentatonic,
      asian,
      total: western + churchModes + pentatonic + asian,
    };
  }

  /**
   * Kiểm tra hồ sơ có đủ trường bắt buộc Phase H2.
   * Dùng trong unit test và CI.
   */
  validateProfile(profile: HarmonyProfileDataset): string[] {
    const errors: string[] = [];
    if (!profile.scale.intervals.length) errors.push("scale.intervals trống");
    if (!profile.chords.length) errors.push("chords trống");
    if (!profile.characteristicIntervals.length) {
      errors.push("characteristicIntervals trống");
    }
    if (!profile.colorTones.length) errors.push("colorTones trống");
    if (!profile.cadences.length) errors.push("cadences trống");
    if (!profile.voiceLeadingRules.length) errors.push("voiceLeadingRules trống");
    if (!profile.commonProgressions.length) errors.push("commonProgressions trống");
    if (!profile.emotionalProfileVi.trim()) errors.push("emotionalProfileVi trống");
    return errors;
  }

  validateAllProfiles(): { valid: boolean; errors: Record<string, string[]> } {
    const errors: Record<string, string[]> = {};
    for (const profile of this.listAllProfiles()) {
      const profileErrors = this.validateProfile(profile);
      if (profileErrors.length) errors[profile.id] = profileErrors;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }
}
