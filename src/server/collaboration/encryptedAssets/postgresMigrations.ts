export const ENCRYPTED_ASSET_POSTGRES_SCHEMA_VERSION = 1 as const;

export const ENCRYPTED_ASSET_POSTGRES_UP_MIGRATION = `
CREATE TABLE IF NOT EXISTS collaboration_encrypted_asset_upload_sessions (
  upload_session_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  device_key_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  collaboration_session_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  asset_revision BIGINT NOT NULL,
  protocol_version INTEGER NOT NULL,
  algorithm_version INTEGER NOT NULL,
  state TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  descriptor_fingerprint TEXT NOT NULL,
  total_ciphertext_bytes BIGINT NOT NULL,
  created_at_unix_ms BIGINT NOT NULL,
  lease_expires_at_unix_ms BIGINT NOT NULL,
  UNIQUE (account_id, device_key_id, project_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS collaboration_encrypted_asset_expected_content (
  upload_session_id TEXT NOT NULL,
  content_kind TEXT NOT NULL,
  content_index BIGINT NOT NULL,
  opaque_id TEXT NOT NULL,
  ciphertext_sha256 TEXT NOT NULL,
  ciphertext_bytes BIGINT NOT NULL,
  content_key TEXT,
  received_at_unix_ms BIGINT,
  PRIMARY KEY (upload_session_id, content_kind, content_index)
);

CREATE TABLE IF NOT EXISTS collaboration_encrypted_asset_publications (
  publication_id TEXT PRIMARY KEY,
  upload_session_id TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  asset_revision BIGINT NOT NULL,
  finalized_at_unix_ms BIGINT NOT NULL,
  tombstoned_at_unix_ms BIGINT,
  UNIQUE (project_id, asset_id, asset_revision)
);

CREATE TABLE IF NOT EXISTS collaboration_encrypted_asset_content_references (
  publication_id TEXT NOT NULL,
  content_kind TEXT NOT NULL,
  content_index BIGINT NOT NULL,
  opaque_id TEXT NOT NULL,
  ciphertext_sha256 TEXT NOT NULL,
  ciphertext_bytes BIGINT NOT NULL,
  content_key TEXT NOT NULL,
  PRIMARY KEY (publication_id, content_kind, content_index)
);

CREATE TABLE IF NOT EXISTS collaboration_encrypted_asset_content_objects (
  content_key TEXT PRIMARY KEY,
  ciphertext_sha256 TEXT NOT NULL UNIQUE,
  ciphertext_bytes BIGINT NOT NULL,
  reference_count BIGINT NOT NULL DEFAULT 0,
  gc_version BIGINT NOT NULL DEFAULT 1,
  unreferenced_at_unix_ms BIGINT,
  gc_lease_expires_at_unix_ms BIGINT,
  collected_at_unix_ms BIGINT
);

CREATE INDEX IF NOT EXISTS collaboration_encrypted_asset_sessions_device_state_idx
  ON collaboration_encrypted_asset_upload_sessions (device_key_id, state, lease_expires_at_unix_ms);

CREATE INDEX IF NOT EXISTS collaboration_encrypted_asset_references_content_idx
  ON collaboration_encrypted_asset_content_references (content_key);
`.trim();

export function validateEncryptedAssetPostgresMigration(): readonly string[] {
  const diagnostics: string[] = [];
  const required = [
    "collaboration_encrypted_asset_upload_sessions",
    "collaboration_encrypted_asset_expected_content",
    "collaboration_encrypted_asset_publications",
    "collaboration_encrypted_asset_content_references",
    "collaboration_encrypted_asset_content_objects",
    "CREATE TABLE IF NOT EXISTS",
  ];
  for (const value of required) {
    if (!ENCRYPTED_ASSET_POSTGRES_UP_MIGRATION.includes(value)) {
      diagnostics.push(`Missing ${value}`);
    }
  }
  const forbidden = ["filename", "codec", "duration", "waveform", "plaintext", "raw_key", "asset_key", " iv "];
  for (const value of forbidden) {
    if (ENCRYPTED_ASSET_POSTGRES_UP_MIGRATION.toLowerCase().includes(value)) {
      diagnostics.push(`Forbidden metadata ${value.trim()}`);
    }
  }
  return Object.freeze(diagnostics);
}
