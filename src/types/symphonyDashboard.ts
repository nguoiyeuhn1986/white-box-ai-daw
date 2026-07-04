export type CompositionStageStatus =
  | "complete"
  | "in_progress"
  | "pending";

export type QualityMetricId =
  | "composition"
  | "harmony"
  | "counterpoint"
  | "orchestration"
  | "voice_leading"
  | "originality"
  | "balance"
  | "form";

export const QUALITY_METRIC_IDS: QualityMetricId[] = [
  "composition",
  "harmony",
  "counterpoint",
  "orchestration",
  "voice_leading",
  "originality",
  "balance",
  "form",
];

export const QUALITY_METRIC_LABELS: Record<QualityMetricId, string> = {
  composition: "Composition",
  harmony: "Harmony",
  counterpoint: "Counterpoint",
  orchestration: "Orchestration",
  voice_leading: "Voice Leading",
  originality: "Originality",
  balance: "Balance",
  form: "Form",
};

export interface QualityMetricView {
  id: QualityMetricId;
  label: string;
  score: number;
  hint: string;
}

export interface QualityMetricsSnapshot {
  metrics: QualityMetricView[];
  overallScore: number;
}

export interface SymphonyDashboardSnapshot {
  projectName: string;
  movementCount: number;
  motifCount: number;
  phraseCount: number;
  themeCount: number;
  instrumentCount: number;
  durationLabel: string;
  durationBeats: number;
  currentKey: string;
  currentTempo: number;
  tempoLabel: string;
  harmonyStatus: CompositionStageStatus;
  harmonyProgress: number;
  harmonyLabel: string;
  counterpointStatus: CompositionStageStatus;
  counterpointProgress: number;
  counterpointLabel: string;
  orchestrationStatus: CompositionStageStatus;
  orchestrationProgress: number;
  orchestrationLabel: string;
  qualityMetrics: QualityMetricsSnapshot;
  /** @deprecated Use qualityMetrics.overallScore */
  aiQualityScore: number;
  overallProgress: number;
}
