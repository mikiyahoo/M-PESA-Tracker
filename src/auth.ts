import NextAuth, { type NextAuthConfig } from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import Credentials from "next-auth/providers/credentials";
import { upsertUserOnSignIn } from "@/lib/users";

export const entraConfigured = Boolean(
  process.env.AUTH_MICROSOFT_ENTRA_ID_ID && process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
);
/** Local-only sign-in form for trying roles. Disabled in production builds. */
export const devLoginEnabled = process.env.AUTH_DEV_LOGIN === "true" && process.env.NODE_ENV !== "production";

const providers: NextAuthConfig["providers"] = [];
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
        const email = String(c?.email || "").trim().toLowerCase();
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
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: { signIn: "/signin" },
  trustHost: true,
  callbacks: {
    signIn({ user, account }) {
      const email = (user.email || "").toLowerCase();
      if (!email) return false;
      if (account?.provider !== "dev" && allowedDomains.length && !allowedDomains.includes(email.split("@")[1])) {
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
