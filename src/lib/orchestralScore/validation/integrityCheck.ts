import type {
  DerivedScorePosition,
  IntegrityFlags,
  NoteTimelineMigrationAuditEntry,
  TimelineMigrationAudit,
} from "@/types/legacyTimelineMigration";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import type { NoteId, OrchestralScoreDocument } from "@/types/orchestralScore";
import type { Tracks } from "@/types/music";
import { collectAllNotes } from "@/lib/orchestralScore/migration/backfillNoteIds";

export function buildIntegrityFlags(input: {
  noteEntries: NoteTimelineMigrationAuditEntry[];
  document: OrchestralScoreDocument;
  tracks: Tracks;
  scoreEventsRevisionMismatch?: boolean;
  noteRoutingStale?: boolean;
}): IntegrityFlags {
  const flags = emptyIntegrityFlags();
  flags.scoreEventsRevisionMismatch = input.scoreEventsRevisionMismatch ?? false;
  flags.noteRoutingStale = input.noteRoutingStale ?? false;

  for (const entry of input.noteEntries) {
    if (!entry.conflict) continue;
    if (entry.conflict.reason === "METER_CHANGE_GRID_DIVERGENCE") {
      flags.meterGridDivergenceDetected = true;
      flags.timelineConflictNoteIds.push(entry.noteId);
    }
    if (entry.conflict.severity === "error") {
      flags.timelineErrorNoteIds.push(entry.noteId);
    } else if (entry.conflict.reason !== "METER_CHANGE_GRID_DIVERGENCE") {
      flags.timelineConflictNoteIds.push(entry.noteId);
    }

    if (
      entry.rhythmRationalization?.some(
        (r) => !r.exact && r.warning !== undefined
      )
    ) {
      flags.approximateRhythmNoteIds.push(entry.noteId);
    }
  }

  const mappedInstruments = new Set(
    input.document.staffTrackMappings
      .map((m) => m.legacyInstrumentId)
      .filter(Boolean)
  );

  for (const note of collectAllNotes(input.tracks)) {
    if (
      note.instrument &&
      mappedInstruments.size > 0 &&
      !input.document.instruments.some(
        (i) =>
          i.legacyTrackId === note.instrument ||
          i.templateKey === note.instrument
      )
    ) {
      flags.orphanNotes.push(note.id);
    }
  }

  const referencedStaff = new Set(
    Object.values(input.document.noteRouting.assignments).map((a) => a.staffId)
  );
  for (const staffId of referencedStaff) {
    if (!input.document.staves.some((s) => s.id === staffId)) {
      flags.orphanStaffMappings.push(staffId);
    }
  }

  return flags;
}

export function noteUnsafeForReflow(noteId: NoteId, flags: IntegrityFlags): boolean {
  return (
    flags.timelineConflictNoteIds.includes(noteId) ||
    flags.timelineErrorNoteIds.includes(noteId)
  );
}

export function derivedPositionsFromAudit(
  audit: TimelineMigrationAudit
): Record<string, DerivedScorePosition> {
  const map: Record<string, DerivedScorePosition> = {};
  for (const entry of audit.noteEntries) {
    map[entry.noteId] = entry.derived;
  }
  return map;
}
