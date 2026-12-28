import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AuthError } from "next-auth";
import { demoMode, devLoginEnabled, entraConfigured, signIn } from "@/auth";
import { Icon, type IconName } from "@/components/ui";
import { getCurrentUser } from "@/lib/access";
import { DEMO_VIEWS, demoEnabled, ensureDemo, localAccounts, removeDemo } from "@/lib/demo";

const ERRORS: Record<string, string> = {
  domain: "Sign in with your company account.",
  CredentialsSignin: demoMode ? "The demo is closed: this database holds real accounts. Use a separate one for the demo." : "Enter a valid email address.",
  AccessDenied: "Your account isn't allowed to use this app.",
};

const STEPS: { icon: IconName; name: string; text: string }[] = [
  { icon: "upload", name: "Upload", text: "Add your Word file, PDF or a photo." },
  { icon: "check", name: "Check", text: "The form fills itself. Correct it and save." },
  { icon: "play", name: "Present", text: "Show the week full screen in your meeting." },
];

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const { error } = await searchParams;
  const { hasDemo, others } = await localAccounts();

  const noDatabase = demoMode && !devLoginEnabled && !process.env.DATABASE_URL;

  async function signInAs(fd: FormData) {
    "use server";
    const email = String(fd.get("email") || "");
    if (DEMO_VIEWS.some((v) => v.email === email)) await ensureDemo();
    try {
      await signIn(demoMode ? "demo" : "dev", { email, name: String(fd.get("name") || ""), redirectTo: "/" });
    } catch (e) {
      if (e instanceof AuthError) redirect("/signin?error=" + e.type);
      throw e;
    }
  }

  return (
    <main className="signin">
      <section className="welcome woven">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mpesa-logo.png" alt="M-PESA" />
        <div>
          <h1>Your team&apos;s week in one place</h1>
          <p>Upload your weekly update once. Your manager sees it straight away.</p>
        </div>
        <ol className="steps">
          {STEPS.map((x) => (
            <li key={x.name}>
              <span className="disc">
                <Icon name={x.icon} />
              </span>
              <span className="sname">
                <b>{x.name}</b>
                {x.text}
              </span>
            </li>
          ))}
        </ol>
      </section>
      <section className="enter">
        <div className="sheet">
          <div>
            <h2>Weekly report tracker</h2>
            <p className="mut">{demoMode ? "Pick a view to look around." : "Sign in to continue."}</p>
          </div>
          {error && <p className="err">{ERRORS[error] || "Sign-in failed. Try again."}</p>}

          {entraConfigured && (
            <form
              action={async () => {
                "use server";
                await signIn("microsoft-entra-id", { redirectTo: "/" });
              }}
            >
              <button className="pri" type="submit">
                Sign in with your company account
              </button>
            </form>
          )}

          {!entraConfigured && !devLoginEnabled && !demoMode && (
            <div className="banner warn" style={{ margin: 0 }}>
              Company sign-in isn&apos;t set up yet. An administrator needs to add the Microsoft Entra ID settings (see the README).
            </div>
          )}

          {noDatabase && (
            <div className="banner warn" style={{ margin: 0 }}>
              The demo needs a database to save to. In Vercel, open the project&apos;s Storage tab, add a Postgres database, then redeploy.
            </div>
          )}

          {demoEnabled && !noDatabase && (
            <div className="demo">
              <h3>Try a demo account</h3>
              <form action={signInAs}>
                {DEMO_VIEWS.map((v) => (
                  <button key={v.email} name="email" value={v.email} type="submit">
                    <span className="disc">
                      <Icon name={v.icon} />
                    </span>
                    <span>
                      <b>{v.name}</b>
                      {v.text}
                    </span>
                  </button>
                ))}
              </form>
            </div>
          )}

          {devLoginEnabled && (
            <details className="alt" open={!demoEnabled}>
              <summary>Use another account</summary>
              {others.length > 0 && (
                <form action={signInAs} className="accounts">
                  {others.map((u) => (
                    <button key={u.email} name="email" value={u.email} type="submit">
                      <span>
                        <b>{u.name || u.email}</b>
                        {u.email}
                      </span>
                      <span className="mut">{u.role[0].toUpperCase() + u.role.slice(1)}</span>
                    </button>
                  ))}
                </form>
              )}
              <form action={signInAs}>
                <label className="f">
                  Email
                  <input type="text" name="email" required placeholder="name@example.com" autoComplete="off" />
                </label>
                <label className="f">
                  Name (optional)
                  <input type="text" name="name" autoComplete="off" />
                </label>
                <button className="pri" type="submit">
                  Sign in
                </button>
              </form>
              {hasDemo && (
                <form
                  action={async () => {
                    "use server";
                    await removeDemo();
                    revalidatePath("/signin");
                  }}
                >
                  <button className="text" type="submit">
                    Remove the demo team and its reports
                  </button>
                </form>
              )}
            </details>
          )}
          {demoMode && (
            <p className="note">Public demo with a made-up team. Anyone with the link can see and change what is saved, so don&apos;t add real reports.</p>
          )}
          {devLoginEnabled && <p className="note">These accounts work on this computer only and need no password.</p>}
        </div>
      </section>
    </main>
  );
}
