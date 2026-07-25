/**
 * Phase 10.3 — PostgreSQL migration runner for collaboration schema.
 */

import {
  COLLABORATION_POSTGRES_DOWN_MIGRATION,
  COLLABORATION_POSTGRES_SCHEMA_VERSION,
  COLLABORATION_POSTGRES_UP_MIGRATION,
  validateCollaborationPostgresMigration,
} from "../postgresSchema";
import type { PostgresPool } from "./client";

export type CollaborationPostgresMigrationResult = Readonly<{
  schemaVersion: typeof COLLABORATION_POSTGRES_SCHEMA_VERSION;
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

  const statements = splitMigrationStatements(COLLABORATION_POSTGRES_UP_MIGRATION);
  for (const statement of statements) {
    await pool.query(`${statement};`);
  }

  return Object.freeze({
    schemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
    appliedStatements: statements,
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
    schemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
    appliedStatements: statements,
  });
}
