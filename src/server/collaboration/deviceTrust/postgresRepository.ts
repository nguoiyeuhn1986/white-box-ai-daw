/**
 * Phase 13.3 — PostgreSQL device trust registry repository.
 */

import {
  asCollaborationActorId,
} from "@/lib/collaboration";
import {
  asDeviceEnrollmentId,
  asDeviceKeyId,
  DeviceKeyState,
  type DeviceEnrollmentId,
  type DeviceKeyId,
} from "@/lib/collaboration/deviceTrust";
import {
  asCollaborationAccountId,
} from "../identity";
import {
  isPostgresUniqueViolation,
  withPostgresTransaction,
  type PostgresPool,
  type PostgresQueryable,
} from "../postgres/client";
import {
  assertEd25519PublicKeyJwk,
  copyDevicePublicKeyJwk,
} from "./cryptography";
import type {
  DeviceEnrollmentChallenge,
  DeviceTrustRegistryRepository,
  DurableDeviceKeyRecord,
  FinalizeDeviceEnrollmentInput,
} from "./types";

type DeviceChallengeRow = Record<string, unknown> & {
  enrollment_id: string;
  account_id: string;
  actor_id: string;
  device_key_id: string;
  nonce: string;
  issued_at_ms: string | number | bigint;
  expires_at_ms: string | number | bigint;
  consumed_at_ms: string | number | bigint | null;
};

type DeviceKeyRow = Record<string, unknown> & {
  device_key_id: string;
  enrollment_id: string;
  account_id: string;
  actor_id: string;
  public_key_jwk: unknown;
  public_key_fingerprint: string;
  state: string;
  enrolled_at_ms: string | number | bigint;
  updated_at_ms: string | number | bigint;
  retired_at_ms: string | number | bigint | null;
  revoked_at_ms: string | number | bigint | null;
  lost_at_ms: string | number | bigint | null;
  revocation_cutoff_client_sequence: string | number | bigint | null;
  revocation_reason: string | null;
};

function parseBigint(
  value: string | number | bigint,
  label: string
): number {
  let parsed: bigint;
  try {
    parsed = typeof value === "bigint" ? value : BigInt(value);
  } catch {
    throw new TypeError(`${label} is not a valid bigint`);
  }
  const result = Number(parsed);
  if (!Number.isSafeInteger(result) || BigInt(result) !== parsed) {
    throw new TypeError(`${label} is outside the safe integer range`);
  }
  return result;
}

function parseOptionalBigint(
  value: string | number | bigint | null,
  label: string
): number | undefined {
  return value === null ? undefined : parseBigint(value, label);
}

function parsePublicJwk(value: unknown): Readonly<JsonWebKey> {
  const parsed =
    typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TypeError("public_key_jwk must be a JSON object");
  }
  const jwk = parsed as JsonWebKey;
  assertEd25519PublicKeyJwk(jwk);
  return copyDevicePublicKeyJwk(jwk);
}

function parseDeviceKeyState(value: string): DeviceKeyState {
  if (!Object.values(DeviceKeyState).includes(value as DeviceKeyState)) {
    throw new TypeError(`Unsupported device key state: ${value}`);
  }
  return value as DeviceKeyState;
}

export function mapDeviceEnrollmentChallengeRow(
  row: DeviceChallengeRow
): DeviceEnrollmentChallenge {
  return Object.freeze({
    enrollmentId: asDeviceEnrollmentId(row.enrollment_id),
    accountId: asCollaborationAccountId(row.account_id),
    actorId: asCollaborationActorId(row.actor_id),
    deviceKeyId: asDeviceKeyId(row.device_key_id),
    nonce: row.nonce,
    issuedAtUnixMs: parseBigint(row.issued_at_ms, "issued_at_ms"),
    expiresAtUnixMs: parseBigint(row.expires_at_ms, "expires_at_ms"),
    consumedAtUnixMs: parseOptionalBigint(
      row.consumed_at_ms,
      "consumed_at_ms"
    ),
  });
}

export function mapDurableDeviceKeyRow(
  row: DeviceKeyRow
): DurableDeviceKeyRecord {
  return Object.freeze({
    deviceKeyId: asDeviceKeyId(row.device_key_id),
    enrollmentId: asDeviceEnrollmentId(row.enrollment_id),
    accountId: asCollaborationAccountId(row.account_id),
    actorId: asCollaborationActorId(row.actor_id),
    publicKeyJwk: parsePublicJwk(row.public_key_jwk),
    publicKeyFingerprint: row.public_key_fingerprint,
    state: parseDeviceKeyState(row.state),
    enrolledAtUnixMs: parseBigint(row.enrolled_at_ms, "enrolled_at_ms"),
    updatedAtUnixMs: parseBigint(row.updated_at_ms, "updated_at_ms"),
    retiredAtUnixMs: parseOptionalBigint(row.retired_at_ms, "retired_at_ms"),
    revokedAtUnixMs: parseOptionalBigint(row.revoked_at_ms, "revoked_at_ms"),
    lostAtUnixMs: parseOptionalBigint(row.lost_at_ms, "lost_at_ms"),
    revocationCutoffClientSequence: parseOptionalBigint(
      row.revocation_cutoff_client_sequence,
      "revocation_cutoff_client_sequence"
    ),
    revocationReason: row.revocation_reason ?? undefined,
  });
}

function challengeInsertValues(
  challenge: DeviceEnrollmentChallenge
): readonly unknown[] {
  return [
    challenge.enrollmentId,
    challenge.accountId,
    challenge.actorId,
    challenge.deviceKeyId,
    challenge.nonce,
    challenge.issuedAtUnixMs,
    challenge.expiresAtUnixMs,
  ];
}

function deviceInsertValues(
  record: DurableDeviceKeyRecord
): readonly unknown[] {
  return [
    record.deviceKeyId,
    record.enrollmentId,
    record.accountId,
    record.actorId,
    JSON.stringify(record.publicKeyJwk),
    record.publicKeyFingerprint,
    record.state,
    record.enrolledAtUnixMs,
    record.updatedAtUnixMs,
  ];
}

async function readChallenge(
  queryable: PostgresQueryable,
  enrollmentId: DeviceEnrollmentId,
  forUpdate = false
): Promise<DeviceEnrollmentChallenge | undefined> {
  const result = await queryable.query<DeviceChallengeRow>(
    `SELECT enrollment_id, account_id, actor_id, device_key_id, nonce,
            issued_at_ms, expires_at_ms, consumed_at_ms
       FROM collaboration_device_enrollment_challenges
      WHERE enrollment_id = $1${forUpdate ? " FOR UPDATE" : ""}`,
    [enrollmentId]
  );
  return result.rows[0]
    ? mapDeviceEnrollmentChallengeRow(result.rows[0])
    : undefined;
}

async function readDeviceKey(
  queryable: PostgresQueryable,
  deviceKeyId: DeviceKeyId
): Promise<DurableDeviceKeyRecord | undefined> {
  const result = await queryable.query<DeviceKeyRow>(
    `SELECT device_key_id, enrollment_id, account_id, actor_id,
            public_key_jwk, public_key_fingerprint, state, enrolled_at_ms,
            updated_at_ms, retired_at_ms, revoked_at_ms, lost_at_ms,
            revocation_cutoff_client_sequence, revocation_reason
       FROM collaboration_device_keys
      WHERE device_key_id = $1`,
    [deviceKeyId]
  );
  return result.rows[0] ? mapDurableDeviceKeyRow(result.rows[0]) : undefined;
}

function challengeMatches(
  stored: DeviceEnrollmentChallenge,
  input: FinalizeDeviceEnrollmentInput
): boolean {
  return (
    stored.enrollmentId === input.challenge.enrollmentId &&
    stored.accountId === input.challenge.accountId &&
    stored.actorId === input.challenge.actorId &&
    stored.deviceKeyId === input.challenge.deviceKeyId &&
    stored.nonce === input.challenge.nonce &&
    stored.issuedAtUnixMs === input.challenge.issuedAtUnixMs &&
    stored.expiresAtUnixMs === input.challenge.expiresAtUnixMs &&
    stored.enrollmentId === input.record.enrollmentId &&
    stored.accountId === input.record.accountId &&
    stored.actorId === input.record.actorId &&
    stored.deviceKeyId === input.record.deviceKeyId
  );
}

export function createPostgresDeviceTrustRegistryRepository(
  pool: PostgresPool
): DeviceTrustRegistryRepository {
  return {
    async createChallenge(challenge) {
      await pool.query(
        `INSERT INTO collaboration_device_enrollment_challenges (
           enrollment_id, account_id, actor_id, device_key_id, nonce,
           issued_at_ms, expires_at_ms
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        challengeInsertValues(challenge)
      );
      return Object.freeze({ ...challenge });
    },

    async getChallenge(enrollmentId) {
      return readChallenge(pool, enrollmentId);
    },

    async finalizeEnrollment(input) {
      try {
        return await withPostgresTransaction(pool, async (client) => {
          const stored = await readChallenge(
            client,
            input.challenge.enrollmentId,
            true
          );
          if (!stored) return "challenge-missing";
          if (stored.consumedAtUnixMs !== undefined) {
            return "challenge-consumed";
          }
          if (input.consumedAtUnixMs >= stored.expiresAtUnixMs) {
            return "challenge-expired";
          }
          if (!challengeMatches(stored, input)) return "challenge-mismatch";
          const existing = await readDeviceKey(client, input.record.deviceKeyId);
          if (existing) return "device-key-exists";

          await client.query(
            `INSERT INTO collaboration_device_keys (
               device_key_id, enrollment_id, account_id, actor_id,
               public_key_jwk, public_key_fingerprint, state,
               enrolled_at_ms, updated_at_ms
             ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)`,
            deviceInsertValues(input.record)
          );
          const consumed = await client.query(
            `UPDATE collaboration_device_enrollment_challenges
                SET consumed_at_ms = $2
              WHERE enrollment_id = $1 AND consumed_at_ms IS NULL`,
            [input.challenge.enrollmentId, input.consumedAtUnixMs]
          );
          if (consumed.rowCount !== 1) {
            throw new Error("Enrollment challenge consumption race");
          }
          return "created";
        });
      } catch (error) {
        if (isPostgresUniqueViolation(error)) return "device-key-exists";
        throw error;
      }
    },

    async getDeviceKey(deviceKeyId) {
      return readDeviceKey(pool, deviceKeyId);
    },

    async listDeviceKeys(accountId, actorId) {
      const result = await pool.query<DeviceKeyRow>(
        `SELECT device_key_id, enrollment_id, account_id, actor_id,
                public_key_jwk, public_key_fingerprint, state, enrolled_at_ms,
                updated_at_ms, retired_at_ms, revoked_at_ms, lost_at_ms,
                revocation_cutoff_client_sequence, revocation_reason
           FROM collaboration_device_keys
          WHERE account_id = $1 AND actor_id = $2
          ORDER BY enrolled_at_ms ASC, device_key_id ASC`,
        [accountId, actorId]
      );
      return Object.freeze(result.rows.map(mapDurableDeviceKeyRow));
    },

    async updateDeviceKey(expectedState, record) {
      const result = await pool.query(
        `UPDATE collaboration_device_keys
            SET state = $5,
                updated_at_ms = $6,
                retired_at_ms = $7,
                revoked_at_ms = $8,
                lost_at_ms = $9,
                revocation_cutoff_client_sequence = $10,
                revocation_reason = $11
          WHERE device_key_id = $1
            AND enrollment_id = $2
            AND account_id = $3
            AND actor_id = $4
            AND state = $12`,
        [
          record.deviceKeyId,
          record.enrollmentId,
          record.accountId,
          record.actorId,
          record.state,
          record.updatedAtUnixMs,
          record.retiredAtUnixMs ?? null,
          record.revokedAtUnixMs ?? null,
          record.lostAtUnixMs ?? null,
          record.revocationCutoffClientSequence ?? null,
          record.revocationReason ?? null,
          expectedState,
        ]
      );
      if (result.rowCount === 1) return "updated";
      const current = await readDeviceKey(pool, record.deviceKeyId);
      if (!current) return "device-key-missing";
      if (
        current.enrollmentId !== record.enrollmentId ||
        current.accountId !== record.accountId ||
        current.actorId !== record.actorId
      ) {
        return "binding-mismatch";
      }
      return "state-conflict";
    },
  };
}
