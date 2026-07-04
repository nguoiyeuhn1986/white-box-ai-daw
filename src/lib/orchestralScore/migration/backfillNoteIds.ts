import type { NoteIdMigrationAuditEntry } from "@/types/legacyTimelineMigration";
import { asNoteId, type NoteId } from "@/types/orchestralScore";
import type { Note, TrackFamily, Tracks } from "@/types/music";
import { backfillNoteId } from "@/lib/orchestralScore/id/hashIds";

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

export type NoteIdMigrationResult = {
  tracks: Tracks;
  audit: NoteIdMigrationAuditEntry[];
};

export function backfillNoteIds(
  tracks: Tracks,
  projectId: string
): NoteIdMigrationResult {
  const seen = new Map<string, NoteId>();
  const audit: NoteIdMigrationAuditEntry[] = [];
  const nextTracks = { ...tracks } as Tracks;

  for (const family of TRACK_FAMILIES) {
    nextTracks[family] = tracks[family].map((note, index) => {
      const currentId = note.id;

      if (currentId === undefined || currentId === null || currentId === "") {
        const assigned = asNoteId(
          backfillNoteId(projectId, family, index, "missing")
        );
        audit.push({ assignedId: assigned, reason: currentId === "" ? "EMPTY_ID" : "MISSING_ID" });
        seen.set(assigned, assigned);
        return { ...note, id: assigned };
      }

      if (seen.has(currentId)) {
        const assigned = asNoteId(
          backfillNoteId(projectId, family, index, `dup-${currentId}`)
        );
        audit.push({
          originalId: currentId,
          assignedId: assigned,
          reason: "DUPLICATE_ID",
        });
        seen.set(assigned, assigned);
        return { ...note, id: assigned };
      }

      seen.set(currentId, currentId as NoteId);
      return note;
    });
  }

  return { tracks: nextTracks, audit };
}

export function collectAllNotes(tracks: Tracks): Note[] {
  return TRACK_FAMILIES.flatMap((f) => tracks[f]);
}

export function maxLegacyBeat(tracks: Tracks): number {
  const notes = collectAllNotes(tracks);
  if (notes.length === 0) return 0;
  return Math.max(...notes.map((n) => n.time + n.duration));
}
