import type { TrackFamily } from "@/types/music";

export type OrchestrationSection = TrackFamily | "all";

export type RegisterBand = "low" | "mid" | "high" | "—";

export interface InstrumentHeatmapCell {
  instrumentId: string;
  label: string;
  family: TrackFamily;
  icon?: string;
  noteCount: number;
  /** % thời gian có nốt (0–100). */
  activity: number;
  /** Mật độ / polyphony (0–100). */
  density: number;
  /** Quãng âm trung bình. */
  register: RegisterBand;
  registerScore: number;
  /** Dynamics trung bình (0–100). */
  dynamics: number;
  sharePercent: number;
  isOverused: boolean;
  warningVi: string | null;
  warningEn: string | null;
}

export interface OrchestrationHeatmapAnalysis {
  instruments: InstrumentHeatmapCell[];
  overused: InstrumentHeatmapCell[];
  totalNotes: number;
  scoreSpanBeats: number;
  summaryEn: string;
  summaryVi: string;
}
