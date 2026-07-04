import type { MigrationOutput } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import type { PersistedScoreProject } from "@/types/persistedScoreProject";
import { hashLegacyScoreEvents } from "@/lib/orchestralScore/adapters/scoreEventsMaterialize";
import {
  validateOrchestralDocument,
  type DocumentValidationResult,
} from "@/lib/orchestralScore/validation/validateDocument";

export class MigrationValidationError extends Error {
  readonly errors: string[];

  constructor(errors: string[]) {
    super(`Migration validation failed: ${errors.join("; ")}`);
    this.name = "MigrationValidationError";
    this.errors = errors;
  }
}

export function validateMigrationOutput(
  output: MigrationOutput
): DocumentValidationResult {
  const errors: string[] = [];

  if (!output.project.orchestralDocument) {
    errors.push("Missing orchestralDocument");
    return { valid: false, errors };
  }

  const documentValidation = validateOrchestralDocument(
    output.project.orchestralDocument
  );
  if (!documentValidation.valid) {
    errors.push(...documentValidation.errors);
  }

  if (output.project.schemaVersion !== 1) {
    errors.push(`Invalid schemaVersion: ${output.project.schemaVersion}`);
  }

  const revision = hashLegacyScoreEvents(output.project.scoreEvents);
  if (output.project.orchestralDocument.scoreEventsRevision !== revision) {
    errors.push("Derived scoreEventsRevision does not match legacy scoreEvents");
  }

  if (output.project.orchestralDocument.staves.length === 0) {
    errors.push("Document must contain at least one staff");
  }

  if (output.project.orchestralDocument.staffTrackMappings.length === 0) {
    errors.push("Document must contain staff track mappings");
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

export function assertValidMigrationOutput(output: MigrationOutput): MigrationOutput {
  const validation = validateMigrationOutput(output);
  if (!validation.valid) {
    throw new MigrationValidationError(validation.errors);
  }
  return output;
}

export function validatePersistedProject(
  project: PersistedScoreProject
): DocumentValidationResult {
  return validateMigrationOutput({
    project,
    tracks: project.tracks,
    derivedScorePositions: project.derivedScorePositions ?? {},
    integrityFlags: project.integrityFlags ?? {
      scoreEventsRevisionMismatch: false,
      noteRoutingStale: false,
      orphanNotes: [],
      orphanStaffMappings: [],
      timelineConflictNoteIds: [],
      timelineErrorNoteIds: [],
      approximateRhythmNoteIds: [],
      meterGridDivergenceDetected: false,
    },
  });
}
