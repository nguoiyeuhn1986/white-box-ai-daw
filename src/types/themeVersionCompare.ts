import type { ThemeLibraryEntry } from "@/types/themeLibrary";

export interface ThemeVersionScores {
  harmony: number;
  melody: number;
  orchestration: number;
  aiScore: number;
}

export interface ThemeVersionCompareRow {
  version: number;
  entryId: string;
  label: string;
  scores: ThemeVersionScores;
}

export interface ThemeVersionCompareSnapshot {
  themeLineName: string;
  themeGroupId: string;
  versions: ThemeVersionCompareRow[];
  bestByMetric: Record<keyof ThemeVersionScores, number>;
}
