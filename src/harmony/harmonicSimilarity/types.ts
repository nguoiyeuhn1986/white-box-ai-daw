import type { Note } from "@/types/music";

export type RepetitionRisk = "low" | "moderate" | "high";

export type SimilarityKind = "progression" | "theme" | "segment";

export interface SimilarityBreakdown {
  /** Tương đồng hòa âm (romans / chords) — null nếu không có dữ liệu. */
  harmonic: number | null;
  /** Tương đồng giai điệu (pitch + contour). */
  melodic: number | null;
  /** Tương đồng nhịp điệu (duration pattern). */
  rhythmic: number | null;
  /** Trung bình có trọng số. */
  overall: number;
}

export interface HarmonicSimilarityResult {
  kind: SimilarityKind;
  /** Điểm tương đồng 0–100. */
  score: number;
  /** Mức biến đổi = 100 − score. */
  variation: number;
  repetitionRisk: RepetitionRisk;
  breakdown: SimilarityBreakdown;
  labelVi: string;
  labelEn: string;
  guidanceVi: string;
  guidanceEn: string;
}

export interface ProgressionInput {
  key: string;
  measureChords?: Record<number, string>;
  romans?: string[];
}

export interface ThemeInput {
  notes: Note[];
}

export interface SegmentInput {
  key?: string;
  notes: Note[];
  measureChords?: Record<number, string>;
}

export interface LibrarySimilarityMatch {
  id: string;
  name: string;
  result: HarmonicSimilarityResult;
}
