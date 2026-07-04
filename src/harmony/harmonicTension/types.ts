import type { HarmonySystemId } from "../types";

/** Điểm đo tension theo từng ô nhịp. */
export interface HarmonicTensionPoint {
  measure: number;
  chord: string;
  roman: string;
  /** Căng thẳng hòa âm tổng thể (0–100). */
  harmonicTension: number;
  /** Hấp dẫn về chủ âm — cao = ổn định (0–100). */
  tonalGravity: number;
  /** Sức mạnh cadence tại chuyển động vào ô này (0–100). */
  cadenceStrength: number;
  /** Bất ổn — chromatic, xa tonic, modulation (0–100). */
  instability: number;
  /** Mức giải quyết / thả lỏng so với ô trước (0–100). */
  release: number;
}

export type TensionArc =
  | "rising"
  | "falling"
  | "plateau"
  | "climax_near"
  | "resolved";

export type TensionPhase =
  | "exposition"
  | "development"
  | "climax"
  | "resolution";

export interface ClimaxTiming {
  /** AI nên tạo / tăng cao trào tại thời điểm này. */
  shouldBuildClimax: boolean;
  /** 0–100 — mức sẵn sàng cho cao trào. */
  climaxReadiness: number;
  recommendedMeasure: number | null;
  phase: TensionPhase;
  reasonVi: string;
  reasonEn: string;
}

export interface HarmonicTensionAnalysis {
  key: string;
  points: HarmonicTensionPoint[];
  /** Trung bình tension trên toàn progression. */
  avgTension: number;
  peakTension: number;
  peakMeasure: number | null;
  avgInstability: number;
  avgRelease: number;
  /** Tổng hợp cuối progression. */
  cadenceStrength: number;
  tonalGravity: number;
  harmonicTension: number;
  instability: number;
  release: number;
  arc: TensionArc;
  climax: ClimaxTiming;
  labelVi: string;
  labelEn: string;
  guidanceVi: string;
  guidanceEn: string;
}

export interface HarmonicTensionInput {
  key: string;
  measureChords: Record<number, string>;
  harmonySystemId?: HarmonySystemId;
}
