import { getMeasureCount, parseTimeSignature } from "@/lib/notationUtils";
import type { AiComposerGoal } from "@/types/aiComposer";
import type { Note, Tracks } from "@/types/music";
import type {
  ThemeLibraryEntry,
  ThemeLibraryFilters,
  ThemeVersionKind,
} from "@/types/themeLibrary";
import {
  themeGroupIdOf,
  themeLineNameOf,
  versionOf,
} from "@/lib/themeVersionCompare";

const MOTIF_NOTE_COUNT = 4;
const PHRASE_MAX_NOTES = 12;
const PHRASE_MAX_BEATS = 8;

export const THEME_LIBRARY_STORAGE_KEY = "white-box-theme-library";

function pitchedStrings(tracks: Tracks): Note[] {
  return tracks.strings.filter((n) => n.velocity > 0);
}

function allPitched(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

export function extractMotifNotes(notes: Note[]): Note[] {
  return [...notes]
    .sort((a, b) => a.time - b.time)
    .slice(0, MOTIF_NOTE_COUNT)
    .map(cloneNote);
}

export function extractPhraseNotes(notes: Note[]): Note[] {
  const sorted = [...notes].sort((a, b) => a.time - b.time);
  const picked: Note[] = [];
  let span = 0;

  for (const note of sorted) {
    if (picked.length >= PHRASE_MAX_NOTES) break;
    const end = note.time + note.duration;
    const start = picked.length === 0 ? note.time : picked[0].time;
    span = end - start;
    if (picked.length > 0 && span > PHRASE_MAX_BEATS) break;
    picked.push(note);
  }

  return picked.map(cloneNote);
}

export function computeDurationBeats(tracks: Tracks): number {
  const notes = allPitched(tracks);
  if (notes.length === 0) return 0;
  return Math.max(...notes.map((n) => n.time + n.duration));
}

export function buildPreviewLabel(notes: Note[]): string {
  const sorted = [...notes]
    .sort((a, b) => a.time - b.time)
    .slice(0, 8)
    .map((n) => n.pitch.replace("#", "♯"));
  if (sorted.length === 0) return "—";
  return sorted.join(" → ");
}

function cloneNote(note: Note): Note {
  return { ...note };
}

export function cloneTracks(tracks: Tracks): Tracks {
  const cloneFamily = (notes: Note[]) =>
    notes.map((n) => ({ ...n, id: crypto.randomUUID() }));

  return {
    strings: cloneFamily(tracks.strings),
    woodwinds: cloneFamily(tracks.woodwinds),
    brass: cloneFamily(tracks.brass),
    percussion: cloneFamily(tracks.percussion),
  };
}

export function cloneNotes(notes: Note[]): Note[] {
  return notes.map((n) => ({ ...n, id: crypto.randomUUID() }));
}

export interface CaptureThemeInput {
  tracksAfter: Tracks;
  tracksBefore: Tracks;
  style: string;
  leitmotif: string | null;
  aiGoal: AiComposerGoal | "MAGIC_RUN" | "AI_PIPELINE";
  timeSignature: string;
  name?: string;
}

export function captureThemeEntry(input: CaptureThemeInput): ThemeLibraryEntry {
  const stringsBefore = pitchedStrings(input.tracksBefore);
  const stringsAfter = pitchedStrings(input.tracksAfter);
  const motifSource =
    stringsBefore.length > 0 ? stringsBefore : stringsAfter;
  const phraseSource =
    input.aiGoal === "COMPOSE" || stringsBefore.length < MOTIF_NOTE_COUNT
      ? stringsAfter
      : stringsBefore.length > 0
        ? stringsBefore
        : stringsAfter;

  const sourceMotif = extractMotifNotes(motifSource);
  const sourcePhrase = extractPhraseNotes(phraseSource);
  const durationBeats = computeDurationBeats(input.tracksAfter);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const displayNotes = allPitched(input.tracksAfter);
  const id = crypto.randomUUID();
  const themeLineName =
    input.name?.trim() ||
    `Theme ${new Date().toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })}`;

  const versionKind: ThemeVersionKind =
    input.aiGoal === "COMPOSE" ? "original" : "ai";

  return {
    id,
    name: themeLineName,
    themeGroupId: id,
    version: 1,
    themeLineName,
    versionKind,
    tracks: cloneTracks(input.tracksAfter),
    style: input.style,
    sourceMotif,
    sourcePhrase,
    durationBeats,
    preview: buildPreviewLabel(stringsAfter.length ? stringsAfter : displayNotes),
    noteCount: displayNotes.length,
    measureCount: getMeasureCount(displayNotes, measureBeats, 1),
    favorite: false,
    createdAt: Date.now(),
    aiGoal: input.aiGoal,
    leitmotif: input.leitmotif,
  };
}

export function filterThemeEntries(
  entries: ThemeLibraryEntry[],
  filters: ThemeLibraryFilters
): ThemeLibraryEntry[] {
  const q = filters.search.trim().toLowerCase();

  return entries.filter((entry) => {
    if (filters.favoritesOnly && !entry.favorite) return false;
    if (filters.style !== "all" && entry.style !== filters.style) return false;
    if (
      filters.leitmotif !== "all" &&
      (entry.leitmotif ?? "") !== filters.leitmotif
    ) {
      return false;
    }
    if (!q) return true;

    const haystack = [
      entry.name,
      entry.style,
      entry.preview,
      entry.leitmotif ?? "",
      entry.aiGoal,
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(q);
  });
}

export function renameThemeEntry(
  entries: ThemeLibraryEntry[],
  id: string,
  name: string
): ThemeLibraryEntry[] {
  const trimmed = name.trim();
  if (!trimmed) return entries;
  return entries.map((e) => (e.id === id ? { ...e, name: trimmed } : e));
}

export function duplicateThemeEntry(
  entries: ThemeLibraryEntry[],
  id: string
): { entries: ThemeLibraryEntry[]; newId: string | null } {
  const source = entries.find((e) => e.id === id);
  if (!source) return { entries, newId: null };

  const normalized = entries.map((e) => ({
    ...e,
    themeGroupId: e.themeGroupId ?? e.id,
    version: e.version ?? 1,
    themeLineName: e.themeLineName ?? themeLineNameOf(e),
  }));

  const groupId = themeGroupIdOf(source);
  const lineName = themeLineNameOf(source);
  const versionsInGroup = normalized.filter((e) => themeGroupIdOf(e) === groupId);
  const nextVersion =
    Math.max(...versionsInGroup.map((e) => versionOf(e)), 0) + 1;

  const copy: ThemeLibraryEntry = {
    ...source,
    id: crypto.randomUUID(),
    name: `${lineName} — v${nextVersion}`,
    themeGroupId: groupId,
    version: nextVersion,
    themeLineName: lineName,
    versionKind: "edited",
    approved: false,
    tracks: cloneTracks(source.tracks),
    sourceMotif: cloneNotes(source.sourceMotif),
    sourcePhrase: cloneNotes(source.sourcePhrase),
    favorite: false,
    createdAt: Date.now(),
  };

  const idx = normalized.findIndex((e) => e.id === id);
  const next: ThemeLibraryEntry[] = [...normalized];
  next.splice(idx + 1, 0, copy);
  return { entries: next, newId: copy.id };
}

export function deleteThemeEntry(
  entries: ThemeLibraryEntry[],
  id: string
): ThemeLibraryEntry[] {
  return entries.filter((e) => e.id !== id);
}

export function toggleThemeFavorite(
  entries: ThemeLibraryEntry[],
  id: string
): ThemeLibraryEntry[] {
  return entries.map((e) =>
    e.id === id ? { ...e, favorite: !e.favorite } : e
  );
}

export function loadThemeLibraryFromStorage(): ThemeLibraryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(THEME_LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ThemeLibraryEntry[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((entry) => ({
      ...entry,
      themeGroupId: entry.themeGroupId ?? entry.id,
      version: entry.version ?? 1,
      themeLineName:
        entry.themeLineName ??
        entry.name
          .replace(/\s*\(copy\)\s*$/i, "")
          .replace(/\s*—\s*v\d+\s*$/i, "")
          .trim(),
    }));
  } catch {
    return [];
  }
}

export function persistThemeLibrary(entries: ThemeLibraryEntry[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(THEME_LIBRARY_STORAGE_KEY, JSON.stringify(entries));
}

export function uniqueThemeStyles(entries: ThemeLibraryEntry[]): string[] {
  return [...new Set(entries.map((e) => e.style))].sort();
}

export function formatDuration(beats: number): string {
  if (beats <= 0) return "0 beats";
  if (beats < 16) return `${beats.toFixed(1)} beats`;
  const measures = Math.ceil(beats / 4);
  return `${beats.toFixed(0)} beats · ~${measures} m`;
}

export function pitchToMiniY(pitch: string): number {
  const match = pitch.match(/^([A-G]#?)(\d)$/);
  if (!match) return 12;
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const pc = names.indexOf(match[1]);
  const octave = parseInt(match[2], 10);
  const midi = (octave + 1) * 12 + pc;
  const min = 48;
  const max = 84;
  const norm = (midi - min) / (max - min);
  return 28 - norm * 24;
}
