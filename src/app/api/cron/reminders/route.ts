import { and, eq, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { audit } from "@/lib/users";
import { lastWeek, weekLabel } from "@/lib/weeks";

export const runtime = "nodejs";

/**
 * Monday reminder (see vercel.json). Finds everyone with a department who hasn't
 * submitted last week's update and, if Resend is configured, emails them.
 * Vercel Cron calls this with "Authorization: Bearer $CRON_SECRET".
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const week = lastWeek();
  const db = await getDb();
  const people = await db
    .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name })
    .from(schema.users)
    .where(and(isNotNull(schema.users.departmentId), eq(schema.users.remind, "yes")));
  const done = new Set(
    (await db.select({ userId: schema.reports.userId }).from(schema.reports).where(eq(schema.reports.week, week))).map((r) => r.userId),
  );
  const missing = people.filter((p) => !done.has(p.id));

  const key = process.env.RESEND_API_KEY;
  const from = process.env.REMINDER_FROM;
  const appUrl = process.env.APP_URL || "";
  let sent = 0;
  const failed: string[] = [];
  if (key && from) {
    for (const p of missing) {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          from,
          to: [p.email],
          subject: `Reminder: weekly status update for ${weekLabel(week)}`,
          text: `Hi ${p.name || "there"},\n\nYour weekly status update for ${weekLabel(week)} hasn't been submitted yet. Upload your usual Weekly Status Update here:\n${appUrl}/submit\n\nThank you.`,
        }),
      });
      if (r.ok) sent++;
      else failed.push(p.email);
    }
  }
  await audit(null, "reminders", `${week}: ${missing.length} missing, ${sent} emailed`);
  return Response.json({ week, missing: missing.map((p) => p.email), emailed: sent, failed, emailConfigured: !!(key && from) });
}
