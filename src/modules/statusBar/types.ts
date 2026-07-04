export type { StatusBarSnapshot } from "@/lib/statusBar";

export interface StatusBarInput {
  activeMeasure: number | null;
  playbackPosition: number;
  timeSignature: string;
  isPlaying: boolean;
  activeInstrument: string;
  activeTrack: import("@/types/music").TrackFamily;
  selectedNoteIds: string[];
  tracks: import("@/types/music").Tracks;
  notationSnapGrid: number;
  notationZoom: number;
  scoreEditMode?: import("@/types/scoreEditMode").ScoreEditMode;
  isGenerating: boolean;
  aiPipelineRunningStage: string | null;
}
