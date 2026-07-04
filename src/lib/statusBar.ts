import { getOrchestraInstrument } from "@/lib/orchestraInstruments";
import { parseTimeSignature } from "@/lib/notationUtils";
import { SCORE_EDIT_MODE_LABELS, type ScoreEditMode } from "@/types/scoreEditMode";
import type { TrackFamily, Tracks } from "@/types/music";

export interface StatusBarSnapshot {
  cursor: string;
  measure: string;
  beat: string;
  track: string;
  voice: string;
  selection: string;
  editMode: string;
  snap: string;
  zoom: string;
  cpuPercent: number | null;
  memoryGb: number | null;
  memoryAvailable: boolean;
  playback: string;
  aiStatus: string;
}

const SNAP_LABELS: Record<number, string> = {
  0.25: "1/4",
  0.125: "1/8",
  0.0625: "1/16",
};

export function snapGridLabel(grid: number): string {
  return SNAP_LABELS[grid] ?? "1/8";
}

export function formatMeasureBeat(
  activeMeasure: number | null,
  playbackPosition: number,
  measureBeats: number,
  isPlaying: boolean
): { measure: string; beat: string } {
  const measureIndex =
    activeMeasure ?? Math.min(31, Math.floor(playbackPosition / measureBeats));
  const beatRaw = isPlaying ? playbackPosition % measureBeats : 0;
  const beatIndex = Math.max(
    1,
    Math.min(measureBeats, Math.floor(beatRaw) + 1)
  );
  return {
    measure: `m${measureIndex + 1}`,
    beat: `${beatIndex}/${measureBeats}`,
  };
}

export function formatTrackLabel(activeTrack: TrackFamily): string {
  const families: Record<TrackFamily, string> = {
    strings: "Strings",
    woodwinds: "Woodwinds",
    brass: "Brass",
    percussion: "Percussion",
  };
  return families[activeTrack];
}

export function formatVoiceLabel(
  activeInstrument: string,
  activeTrack: TrackFamily
): string {
  const inst = getOrchestraInstrument(activeInstrument);
  if (inst) return inst.label;
  return formatTrackLabel(activeTrack);
}

export function formatEditModeLabel(mode: ScoreEditMode): string {
  return SCORE_EDIT_MODE_LABELS[mode];
}

export function formatPlaybackLabel(
  isPlaying: boolean,
  playbackPosition: number,
  measureBeats: number
): string {
  if (!isPlaying) return "Stopped";
  const beats = playbackPosition.toFixed(1);
  const measure = Math.floor(playbackPosition / measureBeats) + 1;
  return `▶ m${measure} · ${beats}b`;
}

export function formatAiStatusLabel(
  isGenerating: boolean,
  runningStage: string | null
): string {
  if (!isGenerating) return "Ready";
  return runningStage ? `Running ${runningStage}` : "Working…";
}

export function formatZoomLabel(zoom: number): string {
  return `${Math.round(zoom * 100)}%`;
}

export function formatCursorPosition(
  activeMeasure: number | null,
  playbackPosition: number,
  measureBeats: number,
  isPlaying: boolean
): string {
  const { measure, beat } = formatMeasureBeat(
    activeMeasure,
    playbackPosition,
    measureBeats,
    isPlaying
  );
  return `${measure} · ${beat}`;
}

export function formatSelectionLabel(
  activeInstrument: string,
  activeTrack: TrackFamily,
  selectedNoteIds: string[],
  tracks: Tracks
): string {
  if (selectedNoteIds.length === 1) {
    for (const family of Object.keys(tracks) as TrackFamily[]) {
      const note = tracks[family].find((n) => n.id === selectedNoteIds[0]);
      if (note) {
        const inst = getOrchestraInstrument(note.instrument);
        return inst?.label ?? note.instrument;
      }
    }
  }
  if (selectedNoteIds.length > 1) {
    return `${selectedNoteIds.length} notes`;
  }
  const inst = getOrchestraInstrument(activeInstrument);
  return inst?.label ?? activeInstrument;
}

interface PerformanceMemory {
  usedJSHeapSize: number;
}

export interface StatusBarMemoryMetrics {
  value: number | null;
  available: boolean;
}

export const STATUS_BAR_MEMORY_UNAVAILABLE: StatusBarMemoryMetrics = {
  value: null,
  available: false,
};

let cachedMemoryMetrics: StatusBarMemoryMetrics = STATUS_BAR_MEMORY_UNAVAILABLE;

/** Reads JS heap when available (Chrome/Edge). Safe for client-only hooks. */
export function readBrowserMemoryMetrics(): StatusBarMemoryMetrics {
  if (typeof performance === "undefined") {
    return STATUS_BAR_MEMORY_UNAVAILABLE;
  }
  const memory = (performance as Performance & { memory?: PerformanceMemory })
    .memory;
  if (!memory?.usedJSHeapSize) {
    return STATUS_BAR_MEMORY_UNAVAILABLE;
  }
  const gb = Math.round((memory.usedJSHeapSize / 1024 ** 3) * 100) / 100;
  if (
    cachedMemoryMetrics.available &&
    cachedMemoryMetrics.value === gb
  ) {
    return cachedMemoryMetrics;
  }
  cachedMemoryMetrics = { value: gb, available: true };
  return cachedMemoryMetrics;
}

export function buildStatusBarSnapshot(input: {
  activeMeasure: number | null;
  playbackPosition: number;
  timeSignature: string;
  isPlaying: boolean;
  activeInstrument: string;
  activeTrack: TrackFamily;
  selectedNoteIds: string[];
  tracks: Tracks;
  notationSnapGrid: number;
  notationZoom?: number;
  scoreEditMode?: ScoreEditMode;
  isGenerating?: boolean;
  aiPipelineRunningStage?: string | null;
}): StatusBarSnapshot {
  const { measureBeats } = parseTimeSignature(input.timeSignature);

  const mb = formatMeasureBeat(
    input.activeMeasure,
    input.playbackPosition,
    measureBeats,
    input.isPlaying
  );

  return {
    cursor: formatCursorPosition(
      input.activeMeasure,
      input.playbackPosition,
      measureBeats,
      input.isPlaying
    ),
    measure: mb.measure,
    beat: mb.beat,
    track: formatTrackLabel(input.activeTrack),
    voice: formatVoiceLabel(input.activeInstrument, input.activeTrack),
    selection: formatSelectionLabel(
      input.activeInstrument,
      input.activeTrack,
      input.selectedNoteIds,
      input.tracks
    ),
    editMode: formatEditModeLabel(input.scoreEditMode ?? "select"),
    snap: snapGridLabel(input.notationSnapGrid),
    zoom: formatZoomLabel(input.notationZoom ?? 1),
    cpuPercent: null,
    memoryGb: null,
    memoryAvailable: false,
    playback: formatPlaybackLabel(
      input.isPlaying,
      input.playbackPosition,
      measureBeats
    ),
    aiStatus: formatAiStatusLabel(
      input.isGenerating ?? false,
      input.aiPipelineRunningStage ?? null
    ),
  };
}
