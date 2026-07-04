export type TensionMarkerKind = "build_up" | "climax" | "release" | "cadence";

export interface TensionCurvePoint {
  measure: number;
  /** Căng thẳng âm nhạc tổng hợp 0–100. */
  musicalTension: number;
  harmonicTension: number;
  melodicTension: number;
  tonalGravity: number;
  release: number;
  cadenceStrength: number;
  markers: TensionMarkerKind[];
  isWeak: boolean;
  chord: string | null;
  roman: string | null;
}

export interface TensionCurveAnalysis {
  key: string;
  measureCount: number;
  points: TensionCurvePoint[];
  peakMeasure: number | null;
  peakTension: number;
  weakMeasures: number[];
  labelVi: string;
  labelEn: string;
}
