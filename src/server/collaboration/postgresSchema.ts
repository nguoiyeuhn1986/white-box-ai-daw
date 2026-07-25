/**
 * Phase 9.4 — PostgreSQL reference schema.
 *
 * The repository remains provider-neutral. This migration is the production
 * reference for transaction, uniqueness, replay, and retention semantics.
 * Authentication credentials and ephemeral presence are intentionally absent.
 */

export const COLLABORATION_POSTGRES_SCHEMA_VERSION = 4 as const;

export const COLLABORATION_POSTGRES_BASE_SCHEMA_VERSION = 1 as const;

export const COLLABORATION_POSTGRES_UP_MIGRATION = `
CREATE TABLE collaboration_projects (
  project_id text PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  owner_account_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'archived')),
  head_revision bigint NOT NULL CHECK (head_revision >= 0),
  head_fingerprint text NOT NULL,
  last_server_sequence bigint NOT NULL CHECK (last_server_sequence >= 0),
  checkpoint_server_sequence bigint NOT NULL CHECK (
    checkpoint_server_sequence >= 0
    AND checkpoint_server_sequence <= last_server_sequence
  ),
  created_at_ms bigint NOT NULL CHECK (created_at_ms >= 0),
  updated_at_ms bigint NOT NULL CHECK (updated_at_ms >= created_at_ms),
  archived_at_ms bigint,
  version bigint NOT NULL CHECK (version >= 1)
);

CREATE TABLE collaboration_members (
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  account_id text NOT NULL,
  actor_id text NOT NULL,
  display_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'editor', 'commenter', 'viewer')),
  joined_at_ms bigint NOT NULL CHECK (joined_at_ms >= 0),
  updated_at_ms bigint NOT NULL CHECK (updated_at_ms >= joined_at_ms),
  PRIMARY KEY (project_id, account_id),
  UNIQUE (project_id, actor_id)
);

CREATE TABLE collaboration_invites (
  invite_id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  invited_by_account_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('editor', 'commenter', 'viewer')),
  token_digest text NOT NULL UNIQUE,
  email_hint text,
  status text NOT NULL CHECK (
    status IN ('pending', 'accepted', 'revoked', 'expired')
  ),
  created_at_ms bigint NOT NULL CHECK (created_at_ms >= 0),
  expires_at_ms bigint NOT NULL CHECK (expires_at_ms > created_at_ms),
  accepted_by_account_id text,
  accepted_at_ms bigint,
  revoked_at_ms bigint
);

CREATE TABLE collaboration_operations (
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  server_sequence bigint NOT NULL CHECK (server_sequence >= 1),
  operation_id text NOT NULL,
  actor_id text NOT NULL,
  client_sequence bigint NOT NULL CHECK (client_sequence >= 1),
  content_fingerprint text NOT NULL,
  operation_json jsonb NOT NULL,
  disposition text NOT NULL CHECK (
    disposition IN ('applied', 'noop', 'superseded')
  ),
  resulting_revision bigint NOT NULL CHECK (resulting_revision >= 0),
  resulting_fingerprint text NOT NULL,
  committed_at_ms bigint NOT NULL CHECK (committed_at_ms >= 0),
  PRIMARY KEY (project_id, server_sequence),
  UNIQUE (project_id, operation_id),
  UNIQUE (project_id, actor_id, client_sequence)
);

CREATE TABLE collaboration_checkpoints (
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  checkpoint_id text NOT NULL,
  server_sequence bigint NOT NULL CHECK (server_sequence >= 0),
  content_fingerprint text NOT NULL,
  checkpoint_json jsonb NOT NULL,
  committed_at_ms bigint NOT NULL CHECK (committed_at_ms >= 0),
  PRIMARY KEY (project_id, checkpoint_id),
  UNIQUE (project_id, server_sequence)
);

CREATE TABLE collaboration_comment_threads (
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  thread_id text NOT NULL,
  thread_json jsonb NOT NULL,
  updated_server_sequence bigint NOT NULL CHECK (updated_server_sequence >= 0),
  updated_at_ms bigint NOT NULL CHECK (updated_at_ms >= 0),
  PRIMARY KEY (project_id, thread_id)
);

CREATE TABLE collaboration_audit_events (
  audit_event_id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  actor_account_id text NOT NULL,
  action text NOT NULL,
  occurred_at_ms bigint NOT NULL CHECK (occurred_at_ms >= 0),
  target_id text,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX collaboration_operations_replay_idx
  ON collaboration_operations(project_id, server_sequence);
CREATE INDEX collaboration_invites_project_status_idx
  ON collaboration_invites(project_id, status);
CREATE INDEX collaboration_audit_project_time_idx
  ON collaboration_audit_events(project_id, occurred_at_ms);
`.trim();

export const COLLABORATION_POSTGRES_INTEGRITY_UP_MIGRATION = `
CREATE TABLE collaboration_operation_integrity_keys (
  signing_key_id text PRIMARY KEY,
  state text NOT NULL CHECK (state IN ('active', 'retiring', 'revoked')),
  public_key_jwk jsonb NOT NULL,
  created_at_ms bigint NOT NULL CHECK (created_at_ms >= 0)
);

CREATE TABLE collaboration_operation_integrity_receipts (
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  server_sequence bigint NOT NULL CHECK (server_sequence >= 1),
  operation_id text NOT NULL,
  operation_fingerprint text NOT NULL,
  disposition text NOT NULL CHECK (
    disposition IN ('applied', 'noop', 'superseded')
  ),
  resulting_revision bigint NOT NULL CHECK (resulting_revision >= 0),
  resulting_fingerprint text NOT NULL,
  committed_at_ms bigint NOT NULL CHECK (committed_at_ms >= 0),
  previous_receipt_digest text NOT NULL,
  payload_digest text NOT NULL,
  signing_key_id text NOT NULL REFERENCES collaboration_operation_integrity_keys(signing_key_id),
  signature text NOT NULL,
  purpose text NOT NULL DEFAULT 'server-integrity' CHECK (purpose = 'server-integrity'),
  PRIMARY KEY (project_id, server_sequence),
  UNIQUE (project_id, operation_id),
  UNIQUE (project_id, payload_digest)
);

CREATE INDEX collaboration_integrity_receipts_replay_idx
  ON collaboration_operation_integrity_receipts(project_id, server_sequence);
`.trim();

export const COLLABORATION_POSTGRES_INTEGRITY_DOWN_MIGRATION = `
DROP TABLE IF EXISTS collaboration_operation_integrity_receipts;
DROP TABLE IF EXISTS collaboration_operation_integrity_keys;
`.trim();

export const COLLABORATION_POSTGRES_MAINTENANCE_UP_MIGRATION = `
CREATE TABLE collaboration_maintenance_leases (
  project_id text PRIMARY KEY REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  holder_node_id text NOT NULL,
  purpose text NOT NULL CHECK (purpose = 'compaction'),
  acquired_at_ms bigint NOT NULL CHECK (acquired_at_ms >= 0),
  expires_at_ms bigint NOT NULL CHECK (expires_at_ms > acquired_at_ms)
);
`.trim();

export const COLLABORATION_POSTGRES_MAINTENANCE_DOWN_MIGRATION = `
DROP TABLE IF EXISTS collaboration_maintenance_leases;
`.trim();

export const COLLABORATION_POSTGRES_MERGE_UP_MIGRATION = `
CREATE TABLE collaboration_merge_sessions (
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  session_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('open', 'resolved', 'aborted')),
  incoming_operation_id text NOT NULL,
  incoming_operation_fingerprint text NOT NULL,
  base_revision bigint NOT NULL CHECK (base_revision >= 0),
  base_fingerprint text NOT NULL,
  head_revision bigint NOT NULL CHECK (head_revision >= 0),
  head_fingerprint text NOT NULL,
  plan_fingerprint text NOT NULL,
  request_fingerprint text NOT NULL,
  submitter_account_id text NOT NULL,
  submitter_actor_id text NOT NULL,
  classification text NOT NULL CHECK (
    classification IN ('auto', 'manual', 'topology', 'structural')
  ),
  created_at_ms bigint NOT NULL CHECK (created_at_ms >= 0),
  updated_at_ms bigint NOT NULL CHECK (updated_at_ms >= created_at_ms),
  resolved_at_ms bigint,
  version bigint NOT NULL CHECK (version >= 1),
  PRIMARY KEY (project_id, session_id),
  UNIQUE (project_id, incoming_operation_id)
);

CREATE TABLE collaboration_merge_conflicts (
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  session_id text NOT NULL,
  conflict_id text NOT NULL,
  relation text NOT NULL,
  disposition text NOT NULL,
  scope_label text NOT NULL,
  entity_label text NOT NULL,
  classification text NOT NULL,
  candidate_dispositions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  head_operation_fingerprint text NOT NULL,
  incoming_operation_fingerprint text NOT NULL,
  resolution_state text NOT NULL CHECK (
    resolution_state IN ('pending', 'resolved', 'aborted')
  ),
  PRIMARY KEY (project_id, session_id, conflict_id),
  FOREIGN KEY (project_id, session_id)
    REFERENCES collaboration_merge_sessions(project_id, session_id)
    ON DELETE CASCADE
);

CREATE TABLE collaboration_merge_resolutions (
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  session_id text NOT NULL,
  conflict_id text NOT NULL,
  resolution_kind text NOT NULL,
  resolution_fingerprint text NOT NULL,
  resolved_by_account_id text NOT NULL,
  resolved_by_actor_id text NOT NULL,
  expected_project_version bigint NOT NULL CHECK (expected_project_version >= 0),
  expected_head_fingerprint text NOT NULL,
  resolved_at_ms bigint NOT NULL CHECK (resolved_at_ms >= 0),
  PRIMARY KEY (project_id, session_id, conflict_id),
  FOREIGN KEY (project_id, session_id, conflict_id)
    REFERENCES collaboration_merge_conflicts(project_id, session_id, conflict_id)
    ON DELETE CASCADE
);

CREATE TABLE collaboration_operation_lineage (
  project_id text NOT NULL REFERENCES collaboration_projects(project_id)
    ON DELETE CASCADE,
  operation_id text NOT NULL,
  merge_session_id text,
  plan_fingerprint text,
  PRIMARY KEY (project_id, operation_id)
);

CREATE INDEX collaboration_merge_sessions_status_idx
  ON collaboration_merge_sessions(project_id, status);
`.trim();

export const COLLABORATION_POSTGRES_MERGE_DOWN_MIGRATION = `
DROP TABLE IF EXISTS collaboration_operation_lineage;
DROP TABLE IF EXISTS collaboration_merge_resolutions;
DROP TABLE IF EXISTS collaboration_merge_conflicts;
DROP TABLE IF EXISTS collaboration_merge_sessions;
`.trim();

export const COLLABORATION_POSTGRES_DOWN_MIGRATION = `
${COLLABORATION_POSTGRES_MERGE_DOWN_MIGRATION};
${COLLABORATION_POSTGRES_MAINTENANCE_DOWN_MIGRATION};
${COLLABORATION_POSTGRES_INTEGRITY_DOWN_MIGRATION};
DROP TABLE IF EXISTS collaboration_audit_events;
DROP TABLE IF EXISTS collaboration_comment_threads;
DROP TABLE IF EXISTS collaboration_checkpoints;
DROP TABLE IF EXISTS collaboration_operations;
DROP TABLE IF EXISTS collaboration_invites;
DROP TABLE IF EXISTS collaboration_members;
DROP TABLE IF EXISTS collaboration_projects;
`.trim();

export function validateCollaborationPostgresMergeMigration(): readonly string[] {
  const diagnostics: string[] = [];
  const lower = COLLABORATION_POSTGRES_MERGE_UP_MIGRATION.toLowerCase();
  const required = [
    "collaboration_merge_sessions",
    "collaboration_merge_conflicts",
    "collaboration_merge_resolutions",
    "collaboration_operation_lineage",
    "unique (project_id, incoming_operation_id)",
  ];
  for (const token of required) {
    if (!lower.includes(token)) {
      diagnostics.push(`Missing merge schema contract: ${token}`);
    }
  }
  for (const forbidden of ["password", "secret", "private_key", "auth_token"]) {
    if (lower.includes(forbidden)) {
      diagnostics.push(`Forbidden merge durable field: ${forbidden}`);
    }
  }
  return diagnostics;
}

export function validateCollaborationPostgresMigration(): readonly string[] {
  const diagnostics: string[] = [];
  const lower = COLLABORATION_POSTGRES_UP_MIGRATION.toLowerCase();
  const required = [
    "collaboration_projects",
    "collaboration_members",
    "collaboration_invites",
    "collaboration_operations",
    "collaboration_checkpoints",
    "collaboration_comment_threads",
    "collaboration_audit_events",
    "unique (project_id, operation_id)",
    "unique (project_id, actor_id, client_sequence)",
  ];
  for (const token of required) {
    if (!lower.includes(token)) {
      diagnostics.push(`Missing schema contract: ${token}`);
    }
  }
  for (const forbidden of [
    "auth_token",
    "access_token",
    "refresh_token",
    "presence_json",
    "password",
  ]) {
    if (lower.includes(forbidden)) {
      diagnostics.push(`Forbidden durable field: ${forbidden}`);
    }
  }
  return diagnostics;
}

export function validateCollaborationPostgresIntegrityMigration(): readonly string[] {
  const diagnostics: string[] = [];
  const lower = COLLABORATION_POSTGRES_INTEGRITY_UP_MIGRATION.toLowerCase();
  const required = [
    "collaboration_operation_integrity_receipts",
    "collaboration_operation_integrity_keys",
    "unique (project_id, operation_id)",
    "unique (project_id, payload_digest)",
    "purpose = 'server-integrity'",
  ];
  for (const token of required) {
    if (!lower.includes(token)) {
      diagnostics.push(`Missing integrity schema contract: ${token}`);
    }
  }
  for (const forbidden of ["private_key", "secret", "password"]) {
    if (lower.includes(forbidden)) {
      diagnostics.push(`Forbidden integrity durable field: ${forbidden}`);
    }
  }
  return diagnostics;
}

export function validateCollaborationPostgresMaintenanceMigration(): readonly string[] {
  const diagnostics: string[] = [];
  const lower = COLLABORATION_POSTGRES_MAINTENANCE_UP_MIGRATION.toLowerCase();
  const required = [
    "collaboration_maintenance_leases",
    "holder_node_id",
    "purpose = 'compaction'",
    "expires_at_ms",
  ];
  for (const token of required) {
    if (!lower.includes(token)) {
      diagnostics.push(`Missing maintenance schema contract: ${token}`);
    }
  }
  for (const forbidden of ["auth_token", "password", "private_key", "secret"]) {
    if (lower.includes(forbidden)) {
      diagnostics.push(`Forbidden maintenance durable field: ${forbidden}`);
    }
  }
  return diagnostics;
}
