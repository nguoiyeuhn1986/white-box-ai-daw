import type { Note, Tracks } from "@/types/music";
import type { OrchestralScoreDocument, StaffId } from "@/types/orchestralScore";
import { asNoteId } from "@/types/orchestralScore";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";

function collectAllNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

export type NoteRenderResolution = {
  notesByStaff: Map<StaffId, Note[]>;
  orphanNoteIds: string[];
  heuristicNoteIds: string[];
};

export function resolveNotesForRender(
  project: {
    orchestralDocument: OrchestralScoreDocument;
    tracks: Tracks;
  },
  visibleStaves: RenderStaff[]
): Map<StaffId, Note[]> {
  return resolveNoteRenderResolution(project, visibleStaves).notesByStaff;
}

export function resolveNoteRenderResolution(
  project: {
    orchestralDocument: OrchestralScoreDocument;
    tracks: Tracks;
  },
  visibleStaves: RenderStaff[]
): NoteRenderResolution {
  const visibleStaffIds = new Set(visibleStaves.map((s) => s.staffId));
  const notesByStaff = new Map<StaffId, Note[]>();
  const orphanNoteIds: string[] = [];
  const heuristicNoteIds: string[] = [];

  for (const staff of visibleStaves) {
    notesByStaff.set(staff.staffId, []);
  }

  for (const note of collectAllNotes(project.tracks)) {
    const staffId = resolveStaffForNote(
      note,
      project.orchestralDocument,
      project.orchestralDocument.noteRouting
    );

    if (!staffId) {
      orphanNoteIds.push(note.id);
      continue;
    }

    if (!visibleStaffIds.has(staffId)) {
      continue;
    }

    const assignment = project.orchestralDocument.noteRouting.assignments[asNoteId(note.id)];
    if (assignment?.origin === "heuristic") {
      heuristicNoteIds.push(note.id);
    }

    const bucket = notesByStaff.get(staffId) ?? [];
    bucket.push(note);
    notesByStaff.set(staffId, bucket);
  }

  return { notesByStaff, orphanNoteIds, heuristicNoteIds };
}
