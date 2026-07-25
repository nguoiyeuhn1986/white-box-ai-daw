/**
 * Phase 10.3 — PostgreSQL durable repository exports.
 */

export {
  withPostgresTransaction,
  isPostgresUniqueViolation,
  type PostgresPool,
  type PostgresPoolClient,
  type PostgresQueryable,
  type PostgresQueryResult,
} from "./client";

export {
  applyCollaborationPostgresMigrations,
  rollbackCollaborationPostgresMigrations,
  type CollaborationPostgresMigrationResult,
} from "./migrations";

export {
  PostgresRowMappingError,
  parsePostgresBigint,
  parseStoredCollaborationOperation,
  parseStoredCollaborationCheckpoint,
  mapProjectRow,
  mapMemberRow,
  mapInviteRow,
  mapOperationRow,
  mapCheckpointRow,
  mapAuditRow,
  mapIntegrityReceiptRow,
  mapIntegrityKeyRow,
} from "./rowMappers";

export {
  createPostgresCollaborationDurableRepository,
  POSTGRES_OPERATION_INTEGRITY_RECEIPT_EXTENSION_POINT,
} from "./repository";

export {
  createPostgresCollaborationMaintenanceLeaseStore,
} from "./maintenanceLeases";
