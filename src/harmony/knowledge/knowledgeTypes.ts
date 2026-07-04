/** Phong cách hòa âm phương Tây */
export type WesternStyleId =
  | "classical"
  | "functional"
  | "romantic"
  | "impressionism"
  | "contemporary"
  | "jazz";

/** Giáo điệu giáo hội (church modes) */
export type ChurchModeId =
  | "ionian"
  | "dorian"
  | "phrygian"
  | "lydian"
  | "mixolydian"
  | "aeolian"
  | "locrian";

/** Thang ngũ cung (phổ quát — không gắn truyền thống châu Á) */
export type PentatonicScaleId = "major" | "minor" | "korean";

/** Truyền thống hòa âm châu Á — Phase H3 */
export type AsianTraditionId =
  | "japanese"
  | "chinese"
  | "vietnamese"
  | "indian"
  | "arabic"
  | "persian";

export type HarmonyKnowledgeCategory =
  | "western"
  | "church_mode"
  | "pentatonic"
  | "asian";

export interface IntervalSpec {
  semitones: number;
  nameVi: string;
  nameEn: string;
}

export interface ChordEntry {
  symbol: string;
  roman?: string;
  functionVi: string;
  pitchClasses: number[];
}

export interface CadenceEntry {
  id: string;
  labelVi: string;
  progression: string[];
  descriptionVi: string;
}

export interface ProgressionEntry {
  id: string;
  labelVi: string;
  chords: string[];
  romans?: string[];
}

export interface ScaleDefinition {
  /** Khoảng cách nửa cung từ chủ âm (tham chiếu C = 0, không chuyển giọng) */
  intervals: number[];
  pitchClasses: number[];
  labelVi: string;
  labelEn: string;
}

/**
 * Hồ sơ tri thức hòa âm đầy đủ cho một hệ thống / thang / phong cách.
 * Phase H2 — dữ liệu tĩnh, không chuyển giọng.
 */
export interface HarmonyProfileDataset {
  id: string;
  category: HarmonyKnowledgeCategory;
  nameVi: string;
  nameEn: string;
  scale: ScaleDefinition;
  chords: ChordEntry[];
  characteristicIntervals: IntervalSpec[];
  colorTones: IntervalSpec[];
  cadences: CadenceEntry[];
  voiceLeadingRules: string[];
  commonProgressions: ProgressionEntry[];
  emotionalProfileVi: string;
}

export type HarmonyProfileId =
  | WesternStyleId
  | ChurchModeId
  | PentatonicScaleId
  | AsianTraditionId;
