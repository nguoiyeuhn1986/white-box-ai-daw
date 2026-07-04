import { leafTracks } from "@/lib/orchestraTrackCatalog";
import type { TrackChannels } from "@/types/trackChannel";
import type { Note, Tracks } from "@/types/music";
import type { PartId, ScoreModel, ScorePart } from "@/types/scoreModel";

function notesForPart(tracks: Tracks, partId: PartId): Note[] {
  const def = leafTracks().find((t) => t.id === partId);
  const family = def?.storageFamily;
  if (!family) return [];
  return tracks[family].filter(
    (n) => n.instrument === partId || n.instrument === partId.replace(/_/g, " ")
  );
}

export function buildScoreModel(
  tracks: Tracks,
  trackChannels: TrackChannels,
  measureSpanEnd = 128
): ScoreModel {
  const parts: ScorePart[] = leafTracks().map((inst) => {
    const channel = trackChannels[inst.id];
    const noteCount = notesForPart(tracks, inst.id).length;
    return {
      id: inst.id,
      label: inst.label,
      family: inst.storageFamily,
      noteCount,
      muted: channel?.muted ?? false,
      solo: channel?.solo ?? false,
      recordEnabled: channel?.record ?? false,
    };
  });

  const totalNoteCount = parts.reduce((sum, p) => sum + p.noteCount, 0);

  return {
    parts,
    totalNoteCount,
    measureSpan: { start: 0, end: measureSpanEnd },
  };
}

export function filterNotesInMeasureRange(
  notes: Note[],
  measureStart: number,
  measureEnd: number,
  measureBeats: number
): Note[] {
  const startBeat = measureStart * measureBeats;
  const endBeat = (measureEnd + 1) * measureBeats;
  return notes.filter(
    (n) => n.time + n.duration > startBeat && n.time < endBeat
  );
}

export function partsWithNotes(parts: ScorePart[]): ScorePart[] {
  return parts.filter((p) => p.noteCount > 0);
}

export function groupPartsByFamily(
  parts: ScorePart[]
): Record<string, ScorePart[]> {
  const groups: Record<string, ScorePart[]> = {};
  for (const part of parts) {
    if (!groups[part.family]) groups[part.family] = [];
    groups[part.family].push(part);
  }
  return groups;
}
