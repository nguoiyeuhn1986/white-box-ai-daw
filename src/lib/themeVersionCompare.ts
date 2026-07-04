import { parsePitch } from "@/lib/pitchUtils";
import type { ThemeVersionCompareSnapshot, ThemeVersionScores } from "@/types/themeVersionCompare";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";
import type { Tracks } from "@/types/music";

function clamp(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)));
}

function allPitched(tracks: Tracks) {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function uniqueInstruments(tracks: Tracks): number {
  const ids = new Set<string>();
  for (const note of allPitched(tracks)) {
    if (note.instrument) ids.add(note.instrument.toLowerCase());
  }
  return ids.size;
}

export function themeGroupIdOf(entry: ThemeLibraryEntry): string {
  return entry.themeGroupId ?? entry.id;
}

export function themeLineNameOf(entry: ThemeLibraryEntry): string {
  if (entry.themeLineName) return entry.themeLineName;
  return entry.name
    .replace(/\s*\(copy\)\s*$/i, "")
    .replace(/\s*—\s*v\d+\s*$/i, "")
    .trim();
}

export function versionOf(entry: ThemeLibraryEntry): number {
  return entry.version ?? 1;
}

export function normalizeThemeEntry(entry: ThemeLibraryEntry): ThemeLibraryEntry {
  const themeLineName = themeLineNameOf(entry);
  return {
    ...entry,
    themeGroupId: themeGroupIdOf(entry),
    version: versionOf(entry),
    themeLineName,
  };
}

export function getThemeVersions(
  entries: ThemeLibraryEntry[],
  groupId: string
): ThemeLibraryEntry[] {
  return entries
    .map(normalizeThemeEntry)
    .filter((e) => themeGroupIdOf(e) === groupId)
    .sort((a, b) => versionOf(a) - versionOf(b));
}

export function scoreThemeVersion(entry: ThemeLibraryEntry): ThemeVersionScores {
  const tracks = entry.tracks;
  const pitched = allPitched(tracks);
  const strings = tracks.strings.filter((n) => n.velocity > 0);
  const familyCounts = [
    tracks.strings,
    tracks.woodwinds,
    tracks.brass,
    tracks.percussion,
  ].map((f) => f.filter((n) => n.velocity > 0).length);
  const activeFamilies = familyCounts.filter((c) => c > 0).length;
  const instruments = uniqueInstruments(tracks);

  const phrase = entry.sourcePhrase.length > 0 ? entry.sourcePhrase : strings;
  const motif = entry.sourceMotif.length > 0 ? entry.sourceMotif : strings.slice(0, 4);
  const phraseMidis = phrase.map((n) => parsePitch(n.pitch));
  const intervalVariety =
    phraseMidis.length > 1
      ? new Set(
          phraseMidis.slice(1).map((p, i) => Math.abs(p - phraseMidis[i]!))
        ).size
      : 0;
  const melodicSpan =
    phraseMidis.length > 0
      ? Math.max(...phraseMidis) - Math.min(...phraseMidis)
      : 0;

  const melody = clamp(
    Math.min(100, phrase.length * 7 + motif.length * 6 + melodicSpan * 1.2)
  );

  const harmony = clamp(
    35 +
      intervalVariety * 10 +
      activeFamilies * 12 +
      Math.min(25, entry.measureCount * 3)
  );

  const orchestration = clamp(
    activeFamilies * 20 + instruments * 9 + Math.min(30, pitched.length * 1.5)
  );

  const aiScore = clamp((melody + harmony + orchestration) / 3);

  return { harmony, melody, orchestration, aiScore };
}

export function buildThemeVersionCompare(
  entries: ThemeLibraryEntry[],
  groupId: string
): ThemeVersionCompareSnapshot | null {
  const versions = getThemeVersions(entries, groupId);
  if (versions.length === 0) return null;

  const themeLineName = themeLineNameOf(versions[0]!);
  const rows = versions.map((entry) => ({
    version: versionOf(entry),
    entryId: entry.id,
    label: `Version ${versionOf(entry)}`,
    scores: scoreThemeVersion(entry),
  }));

  const bestByMetric: ThemeVersionCompareSnapshot["bestByMetric"] = {
    harmony: Math.max(...rows.map((r) => r.scores.harmony)),
    melody: Math.max(...rows.map((r) => r.scores.melody)),
    orchestration: Math.max(...rows.map((r) => r.scores.orchestration)),
    aiScore: Math.max(...rows.map((r) => r.scores.aiScore)),
  };

  return {
    themeLineName,
    themeGroupId: groupId,
    versions: rows,
    bestByMetric,
  };
}
