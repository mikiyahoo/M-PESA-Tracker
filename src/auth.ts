import { createHash } from "node:crypto";
import NextAuth, { type NextAuthConfig } from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import Credentials from "next-auth/providers/credentials";
import { notLike } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { upsertUserOnSignIn } from "@/lib/users";

export const entraConfigured = Boolean(process.env.AUTH_MICROSOFT_ENTRA_ID_ID && process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET);
/** Local-only sign-in form for trying roles. Disabled in production builds. */
export const devLoginEnabled = process.env.AUTH_DEV_LOGIN === "true" && process.env.NODE_ENV !== "production";

/**
 * A public demo site: anyone with the link can open the three demo accounts, and nothing else.
 * Turned off as soon as company sign-in is set up, so real reports never sit behind an open door.
 */
export const demoMode = process.env.DEMO_MODE === "true" && !entraConfigured;
export const DEMO_DOMAIN = "@demo.example";
export const DEMO_EMAILS = ["manager", "employee", "admin"].map((n) => n + DEMO_DOMAIN);

const providers: NextAuthConfig["providers"] = [];
if (demoMode) {
  providers.push(
    Credentials({
      id: "demo",
      name: "Demo account",
      credentials: { email: { label: "Email" } },
      authorize: async (c) => {
        const email = String(c?.email || "");
        if (!DEMO_EMAILS.includes(email)) return null;
        // The demo admin sees every report, so the door stays shut if real people are in this database.
        const db = await getDb();
        const real = await db
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(notLike(schema.users.email, "%" + DEMO_DOMAIN))
          .limit(1);
        return real.length ? null : { id: email, email };
      },
    }),
  );
}
if (entraConfigured) {
  providers.push(
    MicrosoftEntraID({
      clientId: process.env.AUTH_MICROSOFT_ENTRA_ID_ID,
      clientSecret: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
      issuer: process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
    }),
  );
}
if (devLoginEnabled) {
  providers.push(
    Credentials({
      id: "dev",
      name: "Development sign-in",
      credentials: { email: { label: "Email" }, name: { label: "Name" } },
      authorize: async (c) => {
        const email = String(c?.email || "")
          .trim()
          .toLowerCase();
        if (!/^[^@\s]+@[^@\s]+$/.test(email)) return null;
        return { id: email, email, name: String(c?.name || "").trim() || email.split("@")[0] };
      },
    }),
  );
}

const allowedDomains = (process.env.ALLOWED_EMAIL_DOMAINS || "")
  .split(",")
  .map((d) => d.trim().toLowerCase())
  .filter(Boolean);

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  // The demo guards nothing private, so its cookie secret can come from the database address when none is set.
  // Without a database it only ever holds the sample team, and every server copy must read the same cookies.
  secret:
    process.env.AUTH_SECRET ||
    (demoMode
      ? createHash("sha256")
          .update("demo:" + (process.env.DATABASE_URL || "sample data only"))
          .digest("hex")
      : undefined),
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: { signIn: "/signin" },
  trustHost: true,
  callbacks: {
    signIn({ user, account }) {
      const email = (user.email || "").toLowerCase();
      if (!email) return false;
      if (!["dev", "demo"].includes(account?.provider ?? "") && allowedDomains.length && !allowedDomains.includes(email.split("@")[1])) {
        return "/signin?error=domain";
      }
      return true;
    },
    async jwt({ token, user }) {
      if (user?.email) {
        const u = await upsertUserOnSignIn(user.email, user.name || "");
        token.uid = u.id;
      }
      return token;
    },
    session({ session, token }) {
      if (token.uid) (session as { uid?: string }).uid = token.uid as string;
      return session;
    },
  },
});
