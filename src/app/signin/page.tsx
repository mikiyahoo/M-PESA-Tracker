import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { devLoginEnabled, entraConfigured, signIn } from "@/auth";
import { getCurrentUser } from "@/lib/access";

const ERRORS: Record<string, string> = {
  domain: "Sign in with your company account.",
  CredentialsSignin: "Enter a valid email address.",
  AccessDenied: "Your account isn't allowed to use this app.",
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const { error } = await searchParams;
  return (
    <main className="wrap">
      <div className="signin">
        <div style={{ background: "var(--r)", borderRadius: 14, padding: "18px 20px", display: "flex", alignItems: "center", gap: 16 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mpesa-logo.png" alt="M-PESA" style={{ height: 32 }} />
          <span style={{ color: "#fff", fontWeight: 600 }}>Weekly report tracker</span>
        </div>
        <div>
          <h1>Sign in</h1>
          <p className="sub">Upload your weekly status update, or see your team&apos;s week.</p>
        </div>
        {error && <p className="err">{ERRORS[error] || "Sign-in failed. Try again."}</p>}

        {entraConfigured && (
          <form
            action={async () => {
              "use server";
              await signIn("microsoft-entra-id", { redirectTo: "/" });
            }}
          >
            <button className="pri ms" type="submit">
              Sign in with your company account
            </button>
          </form>
        )}

        {!entraConfigured && !devLoginEnabled && (
          <div className="banner warn">
            Company sign-in isn&apos;t set up yet. An administrator needs to add the Microsoft Entra ID settings (see the README).
          </div>
        )}

        {devLoginEnabled && (
          <form
            className="panel tint"
            action={async (fd: FormData) => {
              "use server";
              try {
                await signIn("dev", { email: fd.get("email"), name: fd.get("name"), redirectTo: "/" });
              } catch (e) {
                if (e instanceof AuthError) redirect("/signin?error=" + e.type);
                throw e;
              }
            }}
          >
            <h2 style={{ margin: 0 }}>Development sign-in</h2>
            <p className="note" style={{ margin: 0 }}>
              Only on a developer&apos;s computer. Emails listed in ADMIN_EMAILS become admins; an admin sets other people&apos;s roles.
            </p>
            <label className="f">
              Email
              <input type="text" name="email" required placeholder="name@example.com" autoComplete="off" />
            </label>
            <label className="f">
              Name
              <input type="text" name="name" placeholder="Optional" autoComplete="off" />
            </label>
            <button className="pri" type="submit">
              Sign in
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
