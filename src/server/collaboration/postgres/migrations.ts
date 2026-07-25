/**
 * Phase 10.3 / 10.4 — PostgreSQL migration runner for collaboration schema.
 */

import {
  COLLABORATION_POSTGRES_BASE_SCHEMA_VERSION,
  COLLABORATION_POSTGRES_DOWN_MIGRATION,
  COLLABORATION_POSTGRES_INTEGRITY_UP_MIGRATION,
  COLLABORATION_POSTGRES_MAINTENANCE_UP_MIGRATION,
  COLLABORATION_POSTGRES_MERGE_UP_MIGRATION,
  COLLABORATION_POSTGRES_MERGE_DOWN_MIGRATION,
  COLLABORATION_POSTGRES_SCHEMA_VERSION,
  COLLABORATION_POSTGRES_UP_MIGRATION,
  validateCollaborationPostgresIntegrityMigration,
  validateCollaborationPostgresMaintenanceMigration,
  validateCollaborationPostgresMergeMigration,
  validateCollaborationPostgresMigration,
} from "../postgresSchema";
import type { PostgresPool } from "./client";

export type CollaborationPostgresMigrationResult = Readonly<{
  schemaVersion: number;
  appliedStatements: readonly string[];
}>;

function splitMigrationStatements(sql: string): readonly string[] {
  return Object.freeze(
    sql
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean)
  );
}

export async function applyCollaborationPostgresMigrations(
  pool: PostgresPool
): Promise<CollaborationPostgresMigrationResult> {
  const diagnostics = validateCollaborationPostgresMigration();
  if (diagnostics.length > 0) {
    throw new Error(diagnostics.join("; "));
  }
  const integrityDiagnostics = validateCollaborationPostgresIntegrityMigration();
  if (integrityDiagnostics.length > 0) {
    throw new Error(integrityDiagnostics.join("; "));
  }
  const maintenanceDiagnostics =
    validateCollaborationPostgresMaintenanceMigration();
  if (maintenanceDiagnostics.length > 0) {
    throw new Error(maintenanceDiagnostics.join("; "));
  }
  const mergeDiagnostics = validateCollaborationPostgresMergeMigration();
  if (mergeDiagnostics.length > 0) {
    throw new Error(mergeDiagnostics.join("; "));
  }

  const baseStatements = splitMigrationStatements(
    COLLABORATION_POSTGRES_UP_MIGRATION
  );
  for (const statement of baseStatements) {
    await pool.query(`${statement};`);
  }

  const integrityStatements = splitMigrationStatements(
    COLLABORATION_POSTGRES_INTEGRITY_UP_MIGRATION
  );
  for (const statement of integrityStatements) {
    await pool.query(`${statement};`);
  }

  const maintenanceStatements = splitMigrationStatements(
    COLLABORATION_POSTGRES_MAINTENANCE_UP_MIGRATION
  );
  for (const statement of maintenanceStatements) {
    await pool.query(`${statement};`);
  }

  const mergeStatements = splitMigrationStatements(
    COLLABORATION_POSTGRES_MERGE_UP_MIGRATION
  );
  for (const statement of mergeStatements) {
    await pool.query(`${statement};`);
  }

  return Object.freeze({
    schemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
    appliedStatements: Object.freeze([
      ...baseStatements,
      ...integrityStatements,
      ...maintenanceStatements,
      ...mergeStatements,
    ]),
  });
}

export async function rollbackCollaborationPostgresMigrations(
  pool: PostgresPool
): Promise<CollaborationPostgresMigrationResult> {
  const statements = splitMigrationStatements(
    COLLABORATION_POSTGRES_DOWN_MIGRATION
  );
  for (const statement of statements) {
    await pool.query(`${statement};`);
  }

  return Object.freeze({
    schemaVersion: COLLABORATION_POSTGRES_BASE_SCHEMA_VERSION,
    appliedStatements: statements,
  });
}
