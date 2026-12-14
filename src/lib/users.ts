import "server-only";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Role } from "./report";

const adminEmails = () =>
  (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

export async function upsertUserOnSignIn(rawEmail: string, name: string) {
  const db = await getDb();
  const email = rawEmail.toLowerCase();
  const isAdmin = adminEmails().includes(email);
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (existing) {
    const patch: Partial<typeof schema.users.$inferInsert> = { lastSeenAt: new Date() };
    if (!existing.name && name) patch.name = name;
    if (isAdmin && existing.role !== "admin") patch.role = "admin";
    await db.update(schema.users).set(patch).where(eq(schema.users.id, existing.id));
    return { ...existing, ...patch };
  }
  const row = {
    id: randomUUID(),
    email,
    name,
    role: (isAdmin ? "admin" : "employee") as Role,
    lastSeenAt: new Date(),
  };
  await db.insert(schema.users).values(row).onConflictDoNothing();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  return u;
}

export async function audit(actorId: string | null, action: string, target = "") {
  const db = await getDb();
  await db.insert(schema.auditLog).values({ id: randomUUID(), actorId, action, target });
}
