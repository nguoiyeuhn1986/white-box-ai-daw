export interface StatusBarSnapshot {
  cursor: string;
  measure: string;
  beat: string;
  track: string;
  voice: string;
  selection: string;
  snap: string;
  zoom: string;
  cpuPercent: number;
  memoryGb: number;
  playback: string;
  aiStatus: string;
}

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
  isGenerating: boolean;
  aiPipelineRunningStage: string | null;
}
