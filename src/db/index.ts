import "server-only";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * An online demo without a database: the sample team lives in the server's memory.
 * Server copies share nothing, so what a visitor changes is kept in their browser (lib/demo-changes.ts).
 */
export const temporaryDb =
  process.env.NODE_ENV === "production" &&
  process.env.DEMO_MODE === "true" &&
  !process.env.DATABASE_URL &&
  !process.env.ALLOW_EMBEDDED_DB &&
  !process.env.AUTH_MICROSOFT_ENTRA_ID_ID;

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
  if (temporaryDb) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const client = new PGlite();
    await client.exec(schema.INIT_SQL);
    const db = drizzle(client, { schema }) as unknown as DB;
    // Filled before first use, so a visitor who signed in on another server copy is known here too.
    const { seedDemo } = await import("@/lib/demo");
    await seedDemo(db);
    return db;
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
