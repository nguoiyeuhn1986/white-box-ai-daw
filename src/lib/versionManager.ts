import { cloneTracks } from "@/lib/themeLibrary";
import {
  getThemeVersions,
  normalizeThemeEntry,
  themeGroupIdOf,
  themeLineNameOf,
  versionOf,
} from "@/lib/themeVersionCompare";
import type { ProjectNode } from "@/types/projectExplorer";
import type { ThemeLibraryEntry, ThemeVersionKind } from "@/types/themeLibrary";
import type { Note, TrackFamily, Tracks } from "@/types/music";

const AI_GOALS = new Set(["MAGIC_RUN", "AI_PIPELINE", "ORCHESTRATE", "HARMONIZE"]);

export type VersionManagerView = "list" | "history" | "diff" | "compare";

export interface VersionLineItem {
  entryId: string;
  version: number;
  kind: ThemeVersionKind;
  label: string;
  approved: boolean;
  createdAt: number;
  noteCount: number;
  preview: string;
  aiGoal: ThemeLibraryEntry["aiGoal"];
}

export interface VersionLine {
  themeGroupId: string;
  themeLineName: string;
  projectNodeId: string | null;
  versions: VersionLineItem[];
  approvedVersionId: string | null;
}

export interface VersionFamilyDiff {
  family: TrackFamily;
  leftCount: number;
  rightCount: number;
  delta: number;
}

export interface VersionDiffSnapshot {
  leftEntryId: string;
  rightEntryId: string;
  leftLabel: string;
  rightLabel: string;
  familyDiffs: VersionFamilyDiff[];
  addedNotes: number;
  removedNotes: number;
  changedNotes: number;
  summary: string;
}

const FAMILIES: TrackFamily[] = ["strings", "woodwinds", "brass", "percussion"];

function pitched(notes: Note[]): Note[] {
  return notes.filter((n) => n.velocity > 0);
}

function noteFingerprint(note: Note, family: TrackFamily): string {
  return `${family}|${note.time.toFixed(3)}|${note.pitch}|${note.instrument ?? ""}`;
}

function collectFingerprints(tracks: Tracks): Map<string, Note> {
  const map = new Map<string, Note>();
  for (const family of FAMILIES) {
    for (const note of pitched(tracks[family])) {
      map.set(noteFingerprint(note, family), note);
    }
  }
  return map;
}

export function isAiCaptureGoal(goal: ThemeLibraryEntry["aiGoal"]): boolean {
  return AI_GOALS.has(goal);
}

export function resolveVersionKind(entry: ThemeLibraryEntry): ThemeVersionKind {
  if (entry.approved || entry.versionKind === "approved") return "approved";
  if (entry.versionKind) return entry.versionKind;
  if (versionOf(entry) === 1 && !isAiCaptureGoal(entry.aiGoal)) return "original";
  if (isAiCaptureGoal(entry.aiGoal)) return "ai";
  return "edited";
}

export function resolveVersionLabel(
  entry: ThemeLibraryEntry,
  group: ThemeLibraryEntry[]
): string {
  const kind = resolveVersionKind(entry);
  if (kind === "approved") return "Approved Version";
  if (kind === "edited") return "Edited Version";
  if (kind === "original") return "Original";

  const aiVersions = group
    .filter((e) => resolveVersionKind(e) === "ai")
    .sort((a, b) => versionOf(a) - versionOf(b) || a.createdAt - b.createdAt);
  const aiIndex = aiVersions.findIndex((e) => e.id === entry.id);
  return `AI Version ${aiIndex >= 0 ? aiIndex + 1 : versionOf(entry)}`;
}

export function findThemeProjectNodeId(
  tree: ProjectNode,
  themeLineName: string
): string | null {
  const target = themeLineName.trim().toLowerCase();
  let found: string | null = null;

  const walk = (node: ProjectNode) => {
    if (node.type === "theme" && node.name.trim().toLowerCase() === target) {
      found = node.id;
    }
    node.children.forEach(walk);
  };
  walk(tree);
  return found;
}

export function buildVersionLine(
  entries: ThemeLibraryEntry[],
  groupId: string,
  projectTree: ProjectNode
): VersionLine {
  const versions = getThemeVersions(entries, groupId);
  const themeLineName = versions[0] ? themeLineNameOf(versions[0]) : "Untitled";
  const projectNodeId =
    versions.find((v) => v.projectNodeId)?.projectNodeId ??
    findThemeProjectNodeId(projectTree, themeLineName);

  const items: VersionLineItem[] = versions.map((entry) => ({
    entryId: entry.id,
    version: versionOf(entry),
    kind: resolveVersionKind(entry),
    label: resolveVersionLabel(entry, versions),
    approved: !!entry.approved || resolveVersionKind(entry) === "approved",
    createdAt: entry.createdAt,
    noteCount: entry.noteCount,
    preview: entry.preview,
    aiGoal: entry.aiGoal,
  }));

  const approvedVersionId =
    versions.find((e) => e.approved || resolveVersionKind(e) === "approved")?.id ??
    null;

  return {
    themeGroupId: groupId,
    themeLineName,
    projectNodeId,
    versions: items,
    approvedVersionId,
  };
}

export function buildVersionLines(
  entries: ThemeLibraryEntry[],
  projectTree: ProjectNode
): VersionLine[] {
  const groupIds = [
    ...new Set(entries.map((e) => themeGroupIdOf(normalizeThemeEntry(e)))),
  ];

  return groupIds
    .map((groupId) => buildVersionLine(entries, groupId, projectTree))
    .sort((a, b) => a.themeLineName.localeCompare(b.themeLineName));
}

export function buildVersionDiff(
  left: ThemeLibraryEntry,
  right: ThemeLibraryEntry,
  group: ThemeLibraryEntry[]
): VersionDiffSnapshot {
  const leftMap = collectFingerprints(left.tracks);
  const rightMap = collectFingerprints(right.tracks);

  let addedNotes = 0;
  let removedNotes = 0;
  let changedNotes = 0;

  for (const [key, note] of rightMap) {
    const other = leftMap.get(key);
    if (!other) {
      addedNotes++;
      continue;
    }
    if (
      other.duration !== note.duration ||
      other.velocity !== note.velocity
    ) {
      changedNotes++;
    }
  }

  for (const key of leftMap.keys()) {
    if (!rightMap.has(key)) removedNotes++;
  }

  const familyDiffs: VersionFamilyDiff[] = FAMILIES.map((family) => {
    const leftCount = pitched(left.tracks[family]).length;
    const rightCount = pitched(right.tracks[family]).length;
    return { family, leftCount, rightCount, delta: rightCount - leftCount };
  });

  const leftLabel = resolveVersionLabel(left, group);
  const rightLabel = resolveVersionLabel(right, group);
  const summary = `${leftLabel} → ${rightLabel}: +${addedNotes} / −${removedNotes} / ~${changedNotes} changed`;

  return {
    leftEntryId: left.id,
    rightEntryId: right.id,
    leftLabel,
    rightLabel,
    familyDiffs,
    addedNotes,
    removedNotes,
    changedNotes,
    summary,
  };
}

/** Fill gaps in base with notes from source (per family, by time window). */
export function mergeVersionTracks(base: Tracks, source: Tracks): Tracks {
  const merged = cloneTracks(base);

  for (const family of FAMILIES) {
    const baseNotes = pitched(merged[family]);
    const sourceNotes = pitched(source[family]);
    if (sourceNotes.length === 0) continue;

    const occupied = baseNotes.map((n) => ({
      start: n.time,
      end: n.time + n.duration,
    }));

    const additions = sourceNotes.filter((note) => {
      const start = note.time;
      const end = note.time + note.duration;
      return !occupied.some(
        (slot) => start < slot.end && end > slot.start
      );
    });

    if (additions.length > 0) {
      merged[family] = [
        ...merged[family],
        ...additions.map((n) => ({ ...n, id: crypto.randomUUID() })),
      ];
    }
  }

  return merged;
}

export function approveThemeEntry(
  entries: ThemeLibraryEntry[],
  entryId: string
): ThemeLibraryEntry[] {
  const target = entries.find((e) => e.id === entryId);
  if (!target) return entries;

  const groupId = themeGroupIdOf(target);
  return entries.map((entry) => {
    const sameGroup = themeGroupIdOf(entry) === groupId;
    if (entry.id === entryId) {
      return {
        ...entry,
        approved: true,
        versionKind: "approved" as const,
        favorite: true,
      };
    }
    if (sameGroup && entry.approved) {
      return {
        ...entry,
        approved: false,
        versionKind:
          entry.versionKind === "approved"
            ? resolveVersionKind({ ...entry, approved: false, versionKind: undefined })
            : entry.versionKind,
      };
    }
    return entry;
  });
}

export function captureVersionFromTracks(
  entries: ThemeLibraryEntry[],
  input: {
    tracks: Tracks;
    themeLineName: string;
    versionKind: ThemeVersionKind;
    projectNodeId?: string;
    style: string;
    leitmotif: string | null;
    aiGoal: ThemeLibraryEntry["aiGoal"];
    timeSignature: string;
    measureChords?: Record<number, string>;
  }
): { entries: ThemeLibraryEntry[]; entryId: string } {
  const existingGroup = entries.find(
    (e) =>
      themeLineNameOf(e).toLowerCase() === input.themeLineName.toLowerCase()
  );
  const groupId = existingGroup ? themeGroupIdOf(existingGroup) : crypto.randomUUID();
  const groupEntries = getThemeVersions(entries, groupId);
  const nextVersion =
    groupEntries.length > 0
      ? Math.max(...groupEntries.map((e) => versionOf(e))) + 1
      : 1;

  const id = crypto.randomUUID();
  const pitched = [
    ...input.tracks.strings,
    ...input.tracks.woodwinds,
    ...input.tracks.brass,
    ...input.tracks.percussion,
  ].filter((n) => n.velocity > 0);

  const stub: ThemeLibraryEntry = {
    id,
    name: input.themeLineName,
    themeGroupId: groupId,
    version: nextVersion,
    themeLineName: input.themeLineName,
    versionKind: input.versionKind,
    tracks: input.tracks,
    style: input.style,
    sourceMotif: [],
    sourcePhrase: [],
    durationBeats: 0,
    preview: "",
    noteCount: pitched.length,
    measureCount: 1,
    favorite: false,
    createdAt: Date.now(),
    aiGoal: input.aiGoal,
    leitmotif: input.leitmotif,
    projectNodeId: input.projectNodeId ?? existingGroup?.projectNodeId,
  };
  const label = resolveVersionLabel(stub, [...groupEntries, stub]);

  const entry: ThemeLibraryEntry = {
    ...stub,
    name: `${input.themeLineName} — ${label}`,
    approved: input.versionKind === "approved",
    favorite: input.versionKind === "approved",
    preview: pitched
      .slice(0, 6)
      .map((n) => n.pitch)
      .join(" → "),
    tracks: cloneTracks(input.tracks),
  };

  const normalized = normalizeThemeEntry(entry);
  let next = [...entries.map(normalizeThemeEntry), normalized];
  if (input.versionKind === "approved") {
    next = approveThemeEntry(next, id);
  }

  return { entries: next, entryId: id };
}
