import { getOrchestraInstrument } from "@/lib/orchestraInstruments";
import { parseTimeSignature } from "@/lib/notationUtils";
import { SCORE_EDIT_MODE_LABELS, type ScoreEditMode } from "@/types/scoreEditMode";
import type { TrackFamily, Tracks } from "@/types/music";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";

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

export type StatusIdentity = {
  surface: "fullScore" | "currentPart";
  staffId: string | null;
  instrumentId: string | null;
  voice: string;
  measureId: string | null;
  position: string | null;
  selection: string;
};

/** Single ID-based authority for status-bar musical identity. */
export function resolveStatusIdentity(input: {
  layoutMode: "full" | "part";
  fullScore: Pick<FullScoreInteractionSnapshot, "selection" | "caret">;
  activeInstrument: string;
  activeTrack: TrackFamily;
  selectedNoteIds: string[];
  tracks: Tracks;
  inputCaret?: { staffId?: string; measure?: number; beatInMeasure?: number; voice?: number };
}): StatusIdentity {
  if (input.layoutMode === "full") {
    const entities = input.fullScore.selection.selectedEntities;
    const entity = entities.length === 1 ? entities[0] : undefined;
    const anchor = input.fullScore.selection.anchor;
    const point = entity ?? (anchor && "staffId" in anchor ? anchor : undefined);
    const caret = input.fullScore.caret;
    const source = entity ?? (point && "instrumentId" in point ? point : caret);
    const voice = entity?.type === "note" && entity.voiceId ? String(entity.voiceId) : "—";
    return {
      surface: "fullScore",
      staffId: source?.staffId ? String(source.staffId) : null,
      instrumentId: source?.instrumentId ? String(source.instrumentId) : null,
      voice,
      measureId: source?.measureId ? String(source.measureId) : null,
      position: source && "position" in source ? `${source.position.numerator}/${source.position.denominator}` : null,
      selection: entities.length > 1 ? `${entities.length} entities` : entities.length === 1 ? "1 entity" : "Full Score",
    };
  }
  return {
    surface: "currentPart",
    staffId: input.inputCaret?.staffId ?? null,
    instrumentId: input.activeInstrument,
    voice: input.inputCaret?.voice ? `Voice ${input.inputCaret.voice}` : formatVoiceLabel(input.activeInstrument, input.activeTrack),
    measureId: input.inputCaret?.measure != null ? `m${input.inputCaret.measure + 1}` : null,
    position: input.inputCaret?.beatInMeasure != null ? String(input.inputCaret.beatInMeasure) : null,
    selection: formatSelectionLabel(input.activeInstrument, input.activeTrack, input.selectedNoteIds, input.tracks),
  };
}

export function assertStatusIdentityInvariant(identity: StatusIdentity): void {
  if (identity.surface === "fullScore" && identity.instrumentId === null && identity.selection !== "Full Score") {
    throw new Error("Full Score status identity contradiction: selection has no instrument");
  }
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
  identity?: StatusIdentity;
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
    measure: input.identity?.measureId ?? mb.measure,
    beat: input.identity?.position ?? mb.beat,
    track: input.identity?.surface === "fullScore" ? "Full Score" : formatTrackLabel(input.activeTrack),
    voice: input.identity?.voice ?? formatVoiceLabel(input.activeInstrument, input.activeTrack),
    selection: input.identity?.selection ?? formatSelectionLabel(input.activeInstrument, input.activeTrack, input.selectedNoteIds, input.tracks),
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
