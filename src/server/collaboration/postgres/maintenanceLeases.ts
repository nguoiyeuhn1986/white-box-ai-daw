/**
 * Phase 10.7 — PostgreSQL maintenance lease store.
 */

import type { CollaborationProjectId } from "@/lib/collaboration";
import type {
  CollaborationMaintenanceLease,
  CollaborationMaintenanceLeasePurpose,
  CollaborationMaintenanceLeaseStore,
} from "../maintenance";
import type { PostgresPool } from "./client";

function mapLeaseRow(row: Record<string, unknown>): CollaborationMaintenanceLease {
  return Object.freeze({
    projectId: row.project_id as CollaborationProjectId,
    holderNodeId: String(row.holder_node_id),
    purpose: row.purpose as CollaborationMaintenanceLeasePurpose,
    acquiredAtUnixMs: Number(row.acquired_at_ms),
    expiresAtUnixMs: Number(row.expires_at_ms),
  });
}

export function createPostgresCollaborationMaintenanceLeaseStore(
  pool: PostgresPool
): CollaborationMaintenanceLeaseStore {
  const store: CollaborationMaintenanceLeaseStore = {
    async acquire(input) {
      const result = await pool.query<Record<string, unknown>>(
        `
          INSERT INTO collaboration_maintenance_leases (
            project_id,
            holder_node_id,
            purpose,
            acquired_at_ms,
            expires_at_ms
          )
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (project_id) DO UPDATE SET
            holder_node_id = EXCLUDED.holder_node_id,
            acquired_at_ms = EXCLUDED.acquired_at_ms,
            expires_at_ms = EXCLUDED.expires_at_ms
          WHERE collaboration_maintenance_leases.expires_at_ms < $4
             OR collaboration_maintenance_leases.holder_node_id = $2
          RETURNING *
        `,
        [
          String(input.projectId),
          input.holderNodeId,
          input.purpose,
          input.nowUnixMs,
          input.nowUnixMs + input.ttlMs,
        ]
      );
      if (!result.rows[0]) {
        return {
          ok: false,
          error: {
            code: "LEASE_HELD",
            retryable: true,
            message:
              "Collaboration maintenance lease is held by another node",
          },
        };
      }
      return { ok: true, value: mapLeaseRow(result.rows[0]) };
    },

    async renew(input) {
      const result = await pool.query<Record<string, unknown>>(
        `
          UPDATE collaboration_maintenance_leases
          SET expires_at_ms = $4
          WHERE project_id = $1
            AND holder_node_id = $2
            AND expires_at_ms > $3
          RETURNING *
        `,
        [
          String(input.projectId),
          input.holderNodeId,
          input.nowUnixMs,
          input.nowUnixMs + input.ttlMs,
        ]
      );
      if (!result.rows[0]) {
        return {
          ok: false,
          error: {
            code: "LEASE_HELD",
            retryable: true,
            message:
              "Collaboration maintenance lease is held by another node",
          },
        };
      }
      return { ok: true, value: mapLeaseRow(result.rows[0]) };
    },

    async release(input) {
      const result = await pool.query(
        `
          DELETE FROM collaboration_maintenance_leases
          WHERE project_id = $1 AND holder_node_id = $2
        `,
        [String(input.projectId), input.holderNodeId]
      );
      return (result.rowCount ?? 0) > 0;
    },

    async get(projectId) {
      const result = await pool.query<Record<string, unknown>>(
        `
          SELECT *
          FROM collaboration_maintenance_leases
          WHERE project_id = $1
        `,
        [String(projectId)]
      );
      const row = result.rows[0];
      return row ? mapLeaseRow(row) : undefined;
    },
  };

  return store;
}
