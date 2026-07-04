import type { NoteId, ScoreEventId } from "@/types/orchestralScore";
import type { CanonicalScorePosition } from "@/types/canonicalPosition";
import type { ScorePosition } from "@/types/scorePosition";
import type { RationalizationResult } from "@/types/rationalization";

export type LegacyGlobalGrid = {
  timeSignature: string;
  measureBeats: number;
};

export type DerivedScorePosition = {
  position: ScorePosition;
  source: "legacyGrid" | "meterAwareRepair";
  confidence: "high" | "warning" | "low";
};

export type LegacyTimelineConflict = {
  noteId: NoteId;
  legacyPosition: ScorePosition;
  meterAwarePosition: CanonicalScorePosition;
  reason:
    | "METER_CHANGE_GRID_DIVERGENCE"
    | "POSITION_OUTSIDE_EFFECTIVE_MEASURE"
    | "AMBIGUOUS_LEGACY_POSITION";
  severity: "warning" | "error";
};

export type NoteIdMigrationAuditEntry = {
  originalId?: string;
  assignedId: NoteId;
  reason: "MISSING_ID" | "EMPTY_ID" | "DUPLICATE_ID";
};

export type NoteTimelineMigrationAuditEntry = {
  noteId: NoteId;
  legacyTime: number;
  legacyDuration: number;
  derived: DerivedScorePosition;
  rhythmRationalization?: RationalizationResult[];
  conflict?: LegacyTimelineConflict;
};

export type ScoreEventMigrationAuditEntry = {
  eventId: ScoreEventId;
  legacyPosition: { measureId: string; beat: number };
  migratedPosition: ScorePosition;
  rhythmRationalization?: RationalizationResult;
};

export type TimelineMigrationAudit = {
  migrationVersion: 1;
  migratedAt: string;
  legacyGrid: LegacyGlobalGrid;
  noteEntries: NoteTimelineMigrationAuditEntry[];
  eventEntries: ScoreEventMigrationAuditEntry[];
  noteIdEntries: NoteIdMigrationAuditEntry[];
  contentHash: string;
};

export type IntegrityFlags = {
  scoreEventsRevisionMismatch: boolean;
  noteRoutingStale: boolean;
  orphanNotes: string[];
  orphanStaffMappings: string[];
  timelineConflictNoteIds: NoteId[];
  timelineErrorNoteIds: NoteId[];
  approximateRhythmNoteIds: NoteId[];
  meterGridDivergenceDetected: boolean;
};

export function emptyIntegrityFlags(): IntegrityFlags {
  return {
    scoreEventsRevisionMismatch: false,
    noteRoutingStale: false,
    orphanNotes: [],
    orphanStaffMappings: [],
    timelineConflictNoteIds: [],
    timelineErrorNoteIds: [],
    approximateRhythmNoteIds: [],
    meterGridDivergenceDetected: false,
  };
}
