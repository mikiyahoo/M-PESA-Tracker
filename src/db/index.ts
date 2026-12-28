import "server-only";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

type Holder = { db?: Promise<DB> };
const g = globalThis as unknown as { __wrtDb?: Holder };
const holder: Holder = (g.__wrtDb ??= {});

async function connect(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const client = postgres(url, { max: 5, prepare: false });
    // One server at a time: two starting together would both try to create the tables.
    await client.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(727001)`;
      await tx.unsafe(schema.INIT_SQL);
    });
    return drizzle(client, { schema }) as unknown as DB;
  }
  if (process.env.NODE_ENV === "production" && !process.env.ALLOW_EMBEDDED_DB) {
    throw new Error("DATABASE_URL is not set. Set it to your Postgres connection string.");
  }
  // Local development: embedded Postgres stored on disk.
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(".data", { recursive: true });
  const client = new PGlite(".data/pglite");
  await client.exec(schema.INIT_SQL);
  return drizzle(client, { schema }) as unknown as DB;
}

export function getDb(): Promise<DB> {
  holder.db ??= connect().catch((e) => {
    holder.db = undefined;
    throw e;
  });
  return holder.db;
}

export { schema };
