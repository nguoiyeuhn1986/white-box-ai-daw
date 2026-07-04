import type { ProjectNode } from "@/types/projectExplorer";

export type CompositionTimelineLaneId =
  | "movement"
  | "section"
  | "theme"
  | "phrase"
  | "motif"
  | "harmony"
  | "tempo"
  | "key"
  | "cadence"
  | "markers"
  | "progress";

export const COMPOSITION_TIMELINE_LANE_ORDER: CompositionTimelineLaneId[] = [
  "movement",
  "section",
  "theme",
  "phrase",
  "motif",
  "harmony",
  "tempo",
  "key",
  "cadence",
  "markers",
  "progress",
];

export const COMPOSITION_TIMELINE_LANE_LABELS: Record<
  CompositionTimelineLaneId,
  string
> = {
  movement: "Movement",
  section: "Section",
  theme: "Theme",
  phrase: "Phrase",
  motif: "Motif",
  harmony: "Harmony",
  tempo: "Tempo",
  key: "Key",
  cadence: "Cadence",
  markers: "Markers",
  progress: "Progress",
};

export type TimelineBlockKind =
  | "default"
  | "bookmark"
  | "ai"
  | "cadence"
  | "harmony"
  | "progress";

export interface TimelineBlock {
  id: string;
  label: string;
  shortLabel?: string;
  startMeasure: number;
  endMeasure: number;
  color?: string;
  kind?: TimelineBlockKind;
  tooltip?: string;
  /** Structural explorer nodes can be dragged/resized on the timeline */
  editable?: boolean;
}

export interface TimelineLane {
  id: CompositionTimelineLaneId;
  label: string;
  blocks: TimelineBlock[];
  compact?: boolean;
}

export interface CompositionTimelineViewport {
  zoom: number;
  scrollMeasure: number;
  overview: boolean;
  minimapVisible: boolean;
  loopRegion: { start: number; end: number } | null;
  selectionRange: { start: number; end: number } | null;
}

export interface CompositionTimelineModel {
  totalMeasures: number;
  lanes: TimelineLane[];
  progressPercent: number;
  playheadMeasure: number;
  highlightedBlockIds: Set<string>;
}

export type CompositionTimelineLevelId =
  | "motif"
  | "phrase"
  | "theme"
  | "section"
  | "movement"
  | "symphony";

export const COMPOSITION_TIMELINE_LEVELS: CompositionTimelineLevelId[] = [
  "motif",
  "phrase",
  "theme",
  "section",
  "movement",
  "symphony",
];

export const COMPOSITION_LEVEL_LABELS: Record<CompositionTimelineLevelId, string> =
  {
    motif: "Motif",
    phrase: "Phrase",
    theme: "Theme",
    section: "Section",
    movement: "Movement",
    symphony: "Symphony",
  };

export interface CompositionTimelineLevelView {
  id: CompositionTimelineLevelId;
  label: string;
  workflowStep: import("@/types/music").WorkflowStep;
  startMeasure: number;
  endMeasure: number;
  progress: number;
  isComplete: boolean;
  isActive: boolean;
  summary: string;
  projectNodeId: string | null;
}

export interface CompositionTimelineSnapshot {
  levels: CompositionTimelineLevelView[];
  totalMeasures: number;
  activeLevelId: CompositionTimelineLevelId;
}

export interface CompositionTimelineBuildInput {
  projectTree: ProjectNode;
  totalMeasures: number;
  measureChords: Record<number, string>;
  globalKey: string;
  tempo: number;
  tempoWord: string;
  selectedProjectNodeId: string | null;
  activeMeasure: number | null;
  playheadMeasure: number;
  step: import("@/types/music").WorkflowStep;
  tracks: import("@/types/music").Tracks;
  aiPrompt: string;
  leitmotif: string | null;
  timeSignature: string;
  overview: boolean;
  scoreEvents?: import("@/types/scoreEvents").ScoreEventsState;
}
