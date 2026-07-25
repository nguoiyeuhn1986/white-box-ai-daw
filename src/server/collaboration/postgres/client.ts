/**
 * Phase 10.3 — Injectable PostgreSQL pool/client boundary.
 *
 * No connections are opened at module import time. Callers supply a pool.
 */

export type PostgresQueryResult<
  TRow extends Record<string, unknown> = Record<string, unknown>,
> = Readonly<{
  rows: readonly TRow[];
  rowCount: number | null;
}>;

export type PostgresQueryable = {
  query<TRow extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<PostgresQueryResult<TRow>>;
};

export type PostgresPoolClient = PostgresQueryable & {
  release(error?: Error | boolean): void;
};

export type PostgresPool = PostgresQueryable & {
  connect(): Promise<PostgresPoolClient>;
};

export async function withPostgresTransaction<T>(
  pool: PostgresPool,
  fn: (client: PostgresPoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Rollback failure must not mask the original transaction error.
    }
    throw error;
  } finally {
    client.release();
  }
}

export function isPostgresUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}
