import "server-only";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { cookies } from "next/headers";
import { z } from "zod";
import { getDb, schema, temporaryDb } from "@/db";
import { DailySchema, type Daily } from "./daily";
import { cleanWeek, normalizeWeek } from "./report";
import { demoReportId } from "./demo";
import { HttpError } from "./http-error";

/**
 * The online demo without a database (see `temporaryDb`). Pages and saving can run in separate server copies
 * that share nothing, so each visitor's changes travel in their own cookie and are laid over the sample team.
 */
type Row = typeof schema.reports.$inferSelect;

const NAME = "demo_changes_";
const PARTS = 2; // a browser keeps about 4 KB a cookie, and servers accept about 16 KB of headers
const SIZE = 3800;
const OPTIONS = { httpOnly: true, sameSite: "lax", secure: process.env.VERCEL === "1", path: "/", maxAge: 60 * 60 * 24 } as const;

// c is null for a deleted week
const Changes = z.array(
  z.object({ u: z.string(), w: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), s: z.string(), t: z.number(), c: z.record(z.string(), z.unknown()).nullable() }),
);
type Change = z.infer<typeof Changes>[number];

const pack = (v: unknown) => deflateRawSync(JSON.stringify(v), { level: 9 }).toString("base64url");
/** The fallback is for text damaged or edited by hand: the sample team is shown then. */
function unpack<T>(text: string, shape: z.ZodType<T>, or: T): T {
  if (!text) return or;
  try {
    return shape.parse(JSON.parse(inflateRawSync(Buffer.from(text, "base64url"), { maxOutputLength: 200_000 }).toString()));
  } catch {
    return or;
  }
}
const full = () =>
  new HttpError(413, "This demo has no database and can't remember more changes. Sign in as Admin and reset the demo, or save a shorter report.");

async function read(): Promise<Change[]> {
  const jar = await cookies();
  return unpack(Array.from({ length: PARTS }, (_, i) => jar.get(NAME + i)?.value ?? "").join(""), Changes, []);
}

// Daily team reports: the newest one of each team
const DAILY = "demo_daily";
const DailyChanges = z.array(z.object({ team: z.string(), day: z.string(), by: z.string(), content: DailySchema }));

export async function readDemoDaily() {
  return unpack((await cookies()).get(DAILY)?.value ?? "", DailyChanges, []);
}
export async function saveDemoDaily(r: { team: string; day: string; by: string; content: Daily }) {
  const text = pack([...(await readDemoDaily()).filter((x) => x.team !== r.team), r]);
  if (text.length > SIZE) throw full();
  (await cookies()).set(DAILY, text, OPTIONS);
}

/** The sample reports as this visitor left them. Outside this kind of demo the rows come back untouched. */
export async function withDemoChanges(rows: Row[], userIds: string[], since = ""): Promise<Row[]> {
  if (!temporaryDb) return rows;
  const changes = await read();
  const changed = new Set(changes.map((x) => x.u + x.w));
  return [
    ...rows.filter((r) => !changed.has(r.userId + r.week)),
    ...changes
      .filter((x) => x.c && userIds.includes(x.u) && x.w >= since)
      .map((x) => ({
        id: demoReportId(x.u, x.w),
        userId: x.u,
        week: x.w,
        content: normalizeWeek(x.c!),
        source: x.s,
        uploadId: null,
        submittedAt: new Date(x.t),
      })),
  ];
}

export async function findDemoReport(id: string) {
  const db = await getDb();
  const people = await db.select({ id: schema.users.id }).from(schema.users);
  const rows = await withDemoChanges(
    await db.select().from(schema.reports),
    people.map((p) => p.id),
  );
  return rows.find((r) => r.id === id);
}

/** Remembers new versions of whole weeks; `content: null` means the week was deleted. */
export async function saveDemoChanges(list: { userId: string; week: string; source: string; submittedAt: Date; content: Row["content"] | null }[]) {
  const next = new Map((await read()).map((x) => [x.u + x.w, x]));
  for (const r of list)
    next.set(r.userId + r.week, { u: r.userId, w: r.week, s: r.source.slice(0, 80), t: r.submittedAt.getTime(), c: r.content && cleanWeek(r.content) });
  const text = pack([...next.values()]);
  if (text.length > PARTS * SIZE) throw full();
  const jar = await cookies();
  for (let i = 0; i < PARTS; i++) {
    const part = text.slice(i * SIZE, (i + 1) * SIZE);
    if (part) jar.set(NAME + i, part, OPTIONS);
    else jar.delete(NAME + i);
  }
}

export async function clearDemoChanges() {
  const jar = await cookies();
  for (let i = 0; i < PARTS; i++) jar.delete(NAME + i);
  jar.delete(DAILY);
}

/** People and departments are the same for every visitor here. */
export function keepDemoTeam() {
  if (temporaryDb) throw new HttpError(403, "This demo has no database, so people and departments can't be changed.");
}
