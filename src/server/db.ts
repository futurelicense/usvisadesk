import "./network";
import postgres, { type Sql } from "postgres";

/**
 * One shared connection pool. Uses DATABASE_URL when set, otherwise the standard PG*
 * environment variables (PGHOST, PGDATABASE, ...), which suits a local Unix-socket database.
 * Kept on globalThis so Next's dev reloads don't open a new pool every time.
 */
const shared = globalThis as typeof globalThis & { __usvisaSql?: Sql };

function connect(): Sql {
  const options = { max: Number(process.env.DATABASE_POOL_MAX) || 10, connect_timeout: 30, onnotice: () => {} };
  return process.env.DATABASE_URL ? postgres(process.env.DATABASE_URL, options) : postgres(options);
}

export const sql: Sql = (shared.__usvisaSql ??= connect());

/** Rows come back typed loosely; this keeps call sites honest about the shape they expect. */
export type Row<T> = T & Record<string, unknown>;

/**
 * A JSON value as a query parameter. Postgres.js serializes json and jsonb parameters itself,
 * so passing JSON.stringify(...) with a ::jsonb cast would store a JSON string, not an object.
 */
export const jsonb = (value: unknown) => sql.json(value as Parameters<Sql["json"]>[0]);
