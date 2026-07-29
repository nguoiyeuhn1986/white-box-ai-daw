/**
 * Phase 13.3 — PostgreSQL schema for public device keys and one-time
 * enrollment challenges.
 */

import type { PostgresPool } from "../postgres/client";

export const DEVICE_TRUST_POSTGRES_SCHEMA_VERSION = 1 as const;

export const DEVICE_TRUST_POSTGRES_UP_MIGRATION = `
CREATE TABLE collaboration_device_enrollment_challenges (
  enrollment_id text PRIMARY KEY,
  account_id text NOT NULL,
  actor_id text NOT NULL,
  device_key_id text NOT NULL,
  nonce text NOT NULL,
  issued_at_ms bigint NOT NULL CHECK (issued_at_ms >= 0),
  expires_at_ms bigint NOT NULL CHECK (expires_at_ms > issued_at_ms),
  consumed_at_ms bigint,
  CHECK (consumed_at_ms IS NULL OR consumed_at_ms >= issued_at_ms)
);

CREATE TABLE collaboration_device_keys (
  device_key_id text PRIMARY KEY,
  enrollment_id text NOT NULL UNIQUE
    REFERENCES collaboration_device_enrollment_challenges(enrollment_id),
  account_id text NOT NULL,
  actor_id text NOT NULL,
  public_key_jwk jsonb NOT NULL,
  public_key_fingerprint text NOT NULL UNIQUE,
  state text NOT NULL CHECK (
    state IN ('active', 'retiring', 'revoked', 'lost')
  ),
  enrolled_at_ms bigint NOT NULL CHECK (enrolled_at_ms >= 0),
  updated_at_ms bigint NOT NULL CHECK (updated_at_ms >= enrolled_at_ms),
  retired_at_ms bigint,
  revoked_at_ms bigint,
  lost_at_ms bigint,
  revocation_cutoff_client_sequence bigint CHECK (
    revocation_cutoff_client_sequence IS NULL
    OR revocation_cutoff_client_sequence >= 0
  ),
  revocation_reason text,
  UNIQUE (account_id, actor_id, device_key_id)
);

CREATE INDEX collaboration_device_challenges_expiry_idx
  ON collaboration_device_enrollment_challenges(expires_at_ms)
  WHERE consumed_at_ms IS NULL;

CREATE INDEX collaboration_device_keys_principal_state_idx
  ON collaboration_device_keys(account_id, actor_id, state);
`.trim();

export const DEVICE_TRUST_POSTGRES_DOWN_MIGRATION = `
DROP TABLE IF EXISTS collaboration_device_keys;
DROP TABLE IF EXISTS collaboration_device_enrollment_challenges;
`.trim();

export function validateDeviceTrustPostgresMigration(): readonly string[] {
  const diagnostics: string[] = [];
  const lower = DEVICE_TRUST_POSTGRES_UP_MIGRATION.toLowerCase();
  const required = [
    "collaboration_device_enrollment_challenges",
    "collaboration_device_keys",
    "public_key_jwk jsonb",
    "public_key_fingerprint",
    "revocation_cutoff_client_sequence",
    "where consumed_at_ms is null",
    "unique (account_id, actor_id, device_key_id)",
  ];
  for (const token of required) {
    if (!lower.includes(token)) {
      diagnostics.push(`Missing device trust schema contract: ${token}`);
    }
  }
  for (const forbidden of [
    "private_key",
    "privatekey",
    "seed_phrase",
    "password",
    "auth_token",
  ]) {
    if (lower.includes(forbidden)) {
      diagnostics.push(`Forbidden device trust durable field: ${forbidden}`);
    }
  }
  return Object.freeze(diagnostics);
}

function splitStatements(sql: string): readonly string[] {
  return Object.freeze(
    sql
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean)
  );
}

export type DeviceTrustPostgresMigrationResult = Readonly<{
  schemaVersion: number;
  appliedStatements: readonly string[];
}>;

export async function applyDeviceTrustPostgresMigration(
  pool: PostgresPool
): Promise<DeviceTrustPostgresMigrationResult> {
  const diagnostics = validateDeviceTrustPostgresMigration();
  if (diagnostics.length > 0) throw new Error(diagnostics.join("; "));
  const statements = splitStatements(DEVICE_TRUST_POSTGRES_UP_MIGRATION);
  for (const statement of statements) {
    await pool.query(`${statement};`);
  }
  return Object.freeze({
    schemaVersion: DEVICE_TRUST_POSTGRES_SCHEMA_VERSION,
    appliedStatements: statements,
  });
}

export async function rollbackDeviceTrustPostgresMigration(
  pool: PostgresPool
): Promise<DeviceTrustPostgresMigrationResult> {
  const statements = splitStatements(DEVICE_TRUST_POSTGRES_DOWN_MIGRATION);
  for (const statement of statements) {
    await pool.query(`${statement};`);
  }
  return Object.freeze({
    schemaVersion: 0,
    appliedStatements: statements,
  });
}
